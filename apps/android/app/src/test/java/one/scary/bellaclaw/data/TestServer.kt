package one.scary.bellaclaw.data

import java.io.File
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.nio.file.Files
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.QueueDispatcher
import mockwebserver3.RecordedRequest
import one.scary.bellaclaw.data.local.ChatStore
import one.scary.bellaclaw.data.local.ImageCache
import one.scary.bellaclaw.data.local.PickedFile
import one.scary.bellaclaw.data.local.PickedImages
import one.scary.bellaclaw.data.local.SessionStore
import one.scary.bellaclaw.data.local.ThemeStore
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.model.Session
import org.junit.rules.ExternalResource

private const val LOOPBACK = "127.0.0.1"

/** 2026-11-25T12:00:00Z, the time lists are shown at in tests. */
val LISTS_NOW: Instant = Instant.ofEpochMilli(FakeGateway.CREATED_AT)

/** A mock gateway on 127.0.0.1, and the real store, client and repository on it with a session file in a fresh folder. */
class TestServer : ExternalResource() {
    val server = MockWebServer()
    private lateinit var folder: File

    /** Answers by `METHOD path`, every time, ahead of the queue of [answer]. */
    private val routes = ConcurrentHashMap<String, MockResponse>()

    /** What routed answers wait for, by `METHOD path`, from [route]. */
    private val routeHolds = ConcurrentHashMap<String, CompletableDeferred<Unit>>()

    /** What the queued answers wait for, from [hold]. */
    @Volatile
    private var held: CompletableDeferred<Unit>? = null

    /**
     * The server's address, as checkServerUrl leaves it. By IP, not `localhost`: OkHttp tries `::1` first, where
     * another process (the emulator) may listen on the same port and never answer.
     */
    val url: String
        get() = "http://$LOOPBACK:${server.port}"

    val sessionFile: File
        get() = File(folder, "session.json")

    /** The images the photo picker gives, by content URI: type and bytes. */
    val pickedImages = FakePickedImages()

    /** Where chat repositories keep downloaded images. */
    val imageCacheDir: File
        get() = File(folder, "images")

    override fun before() {
        server.dispatcher = object : QueueDispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                routed(request)?.let { return it }
                held?.let { runBlocking { it.await() } }
                return super.dispatch(request)
            }
        }
        server.start(InetAddress.getByName(LOOPBACK), 0)
        folder = Files.createTempDirectory("bellaclaw-test").toFile()
    }

    override fun after() {
        held?.complete(Unit)
        routeHolds.values.forEach { it.complete(Unit) }
        server.close()
        folder.deleteRecursively()
    }

    fun store() = SessionStore(sessionFile)

    fun repository(store: SessionStore = store(), allowCleartext: Boolean = true) =
        AccountRepository(ApiClient(store), store, allowCleartext, Mutex())

    /** A store signed in to this server as `ada` with token `t0`. */
    suspend fun signedInStore(serverUrl: String = url): SessionStore = store().also { it.save(Session(serverUrl, "ada", "t0")) }

    /** Answers with a [FakeGateway] from now on, instead of what [answer] queues; [route] still answers first. */
    fun gateway(): FakeGateway = FakeGateway().also { gateway ->
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                routed(request) ?: gateway.dispatch(request)

            override fun close() {
                gateway.close()
            }
        }
    }

    /**
     * The real chat repository on [store]'s session, its local file in this folder; in the foreground unless
     * [foreground] says otherwise; the account's models from [settings]; tries again after [retryMillis].
     */
    fun chatRepository(
        store: SessionStore,
        scope: CoroutineScope,
        foreground: Flow<Boolean> = MutableStateFlow(true),
        settings: SettingsRepository = settingsRepository(store, scope),
        retryMillis: Long = 1_000L,
        onListsChanged: () -> Unit = {},
        onResearchChanged: (String) -> Unit = {},
        onResearchChatChanged: (String) -> Unit = {},
        onServerChanged: () -> Unit = {},
        onRemindersChanged: () -> Unit = {},
    ) = ChatRepository(
        ApiClient(store),
        store.session,
        foreground,
        settings.settings,
        ChatStore(File(folder, "chats.json")),
        pickedImages,
        ImageCache(imageCacheDir),
        scope,
        retryMillis = retryMillis,
        onListsChanged = onListsChanged,
        onResearchChanged = onResearchChanged,
        onResearchChatChanged = onResearchChatChanged,
        onServerChanged = onServerChanged,
        onRemindersChanged = onRemindersChanged,
    )

    /** The real lists repository on [store]'s session, shown at the times [now] ticks, [LISTS_NOW] unless the test passes its own. */
    fun listsRepository(
        store: SessionStore,
        scope: CoroutineScope,
        now: Flow<Instant> = MutableStateFlow(LISTS_NOW),
    ) = ListsRepository(ApiClient(store), store.session, ChatStore(File(folder, "lists-chats.json")), scope, Clock.fixed(LISTS_NOW, ZoneOffset.UTC), now)

    /** The real research repository on [store]'s session, reading the chats [researchKeys]. */
    fun researchRepository(store: SessionStore, scope: CoroutineScope, researchKeys: Flow<Set<String>> = flowOf(setOf(FakeGateway.BELLA_KEY))) =
        ResearchRepository(ApiClient(store), store.session, researchKeys, ChatStore(File(folder, "research-chats.json")), scope)

    /** The real reminders repository on [store]'s session. */
    fun remindersRepository(store: SessionStore, scope: CoroutineScope) = RemindersRepository(ApiClient(store), store.session, scope)

    /** The real server repository on [store]'s session; `GET /api/server` answers [serverAnswer] unless a test routed it already. */
    fun serverRepository(store: SessionStore, scope: CoroutineScope): ServerRepository {
        if (!routes.containsKey("GET /api/server")) {
            route("GET", "/api/server", 200, serverAnswer())
        }
        return ServerRepository(ApiClient(store), store.session, scope)
    }

    fun answer(code: Int, body: String) {
        server.enqueue(MockResponse.Builder().code(code).body(body).build())
    }

    /** Makes the answers [answer] queues wait until the result completes, so a test can see the state while that request is in flight. */
    fun hold(): CompletableDeferred<Unit> = CompletableDeferred<Unit>().also { held = it }

    /** Answers every [method] request to [path] this way from now on, whatever arrives before it; after [until] completes, if given. */
    fun route(method: String, path: String, code: Int, body: String, until: CompletableDeferred<Unit>? = null) {
        val key = "$method $path"
        if (until == null) {
            routeHolds.remove(key)
        } else {
            routeHolds[key] = until
        }
        routes[key] = MockResponse.Builder().code(code).body(body).build()
    }

    private fun routed(request: RecordedRequest): MockResponse? {
        val key = "${request.method} ${request.url.encodedPath}"
        val response = routes[key] ?: return null
        routeHolds[key]?.let { runBlocking { it.await() } }
        return response
    }

    /** Writes in place, so a theme change is on disk when the call that made it returns. */
    fun themeStore() = ThemeStore(File(folder, "theme.json"), Dispatchers.Unconfined)

    /**
     * The real settings repository on [store]'s session, running its work in [scope]. The model, model
     * list and personality reads answer [modelAnswer], [chatModelsAnswer] and [personalityAnswer] unless
     * a test routed them already.
     */
    fun settingsRepository(store: SessionStore = store(), scope: CoroutineScope): SettingsRepository {
        if (!routes.containsKey("GET /api/model")) {
            route("GET", "/api/model", 200, modelAnswer())
        }
        if (!routes.containsKey("GET /api/models")) {
            route("GET", "/api/models", 200, chatModelsAnswer())
        }
        if (!routes.containsKey("GET /api/personality")) {
            route("GET", "/api/personality", 200, personalityAnswer())
        }
        return SettingsRepository(ApiClient(store), store.session, themeStore(), scope)
    }

    fun takeRequest(): RecordedRequest = checkNotNull(server.takeRequest(5, TimeUnit.SECONDS)) { "no request arrived" }

    /** The next [method] request to [path]; the requests before it are skipped. */
    fun takeRequest(method: String, path: String): RecordedRequest {
        while (true) {
            val request = takeRequest()
            if (request.method == method && request.url.encodedPath == path) {
                return request
            }
        }
    }
}

/** Picked images by content URI; one in [sizeUnknown] reports no size, and [opening] holds each check until it completes. */
class FakePickedImages : PickedImages {
    val files = ConcurrentHashMap<String, Pair<String, ByteArray>>()
    val sizeUnknown: MutableSet<String> = ConcurrentHashMap.newKeySet()
    var opening: CompletableDeferred<Unit>? = null

    override suspend fun describe(uri: String): PickedFile? {
        opening?.await()
        val (type, bytes) = files[uri] ?: return null
        return PickedFile(type, if (uri in sizeUnknown) -1 else bytes.size.toLong())
    }

    override suspend fun read(uri: String, limit: Int): ByteArray? = files[uri]?.second?.let { it.copyOf(minOf(it.size, limit)) }

    override suspend fun copy(uri: String, limit: Int): String? {
        opening?.await()
        val (type, _) = files[uri] ?: return null
        val copy = "$uri/copy"
        files[copy] = type to checkNotNull(read(uri, limit))
        return copy
    }
}

fun RecordedRequest.json(): JsonObject = Json.parseToJsonElement(checkNotNull(body).utf8()).jsonObject

/** The answer of register, login and link login to the app. */
fun sessionAnswer(username: String, token: String) = """{"username":"$username","chats":[],"token":"$token"}"""

fun errorAnswer(text: String) = """{"error":"$text"}"""

/**
 * GET and PUT /api/model: provider opencode-go of two, its models Kimi K3.1 Pro (low to high, takes a
 * service tier) and GLM 5 (low, high, no tier), Main on [mainModel] at the model's default and
 * [mainServiceTier], Utility on GLM 5 at low and every other role on Kimi at the model's default.
 */
fun modelAnswer(mainModel: String = "kimi-k3.1-pro", mainServiceTier: String = "default"): String {
    fun purpose(name: String, model: String, effort: String, serviceTier: String = "default") =
        """{"purpose":"$name","model":"$model","effort":"$effort","serviceTier":"$serviceTier"}"""
    val purposes = listOf(
        purpose("Utility", "glm-5", "low"),
        purpose("Main", mainModel, "default", mainServiceTier),
        purpose("Specialist", "kimi-k3.1-pro", "default"),
        purpose("SpecialistAccurate", "kimi-k3.1-pro", "default"),
        purpose("ScheduledTask", "kimi-k3.1-pro", "default"),
    ).joinToString(",")
    return """{"provider":"opencode-go","providers":["opencode-go","openai-codex"],"purposes":[$purposes],""" +
        """"availableModels":[""" +
        """{"id":"kimi-k3.1-pro","name":"Kimi K3.1 Pro","supportedEfforts":["low","medium","high"],"supportsServiceTier":true},""" +
        """{"id":"glm-5","name":"GLM 5","supportedEfforts":["low","high"],"supportsServiceTier":false}]}"""
}

/**
 * GET /api/models: opencode-go, usable, with Kimi K3.1 Pro (low to high) and GLM 5 (low, high); then
 * openai-codex, usable when [codexReason] is null, with GPT 5.5 (low to xhigh).
 */
fun chatModelsAnswer(codexReason: String? = "The OpenAI Codex login is not connected"): String {
    val codex = if (codexReason == null) """"usable":true""" else """"usable":false,"reason":"$codexReason""""
    return """{"providers":[""" +
        """{"id":"opencode-go","usable":true,"models":[""" +
        """{"id":"kimi-k3.1-pro","name":"Kimi K3.1 Pro","supportedEfforts":["low","medium","high"]},""" +
        """{"id":"glm-5","name":"GLM 5","supportedEfforts":["low","high"]}]},""" +
        """{"id":"openai-codex",$codex,"models":[""" +
        """{"id":"gpt-5.5","name":"GPT 5.5","supportedEfforts":["low","medium","high","xhigh"]}]}]}"""
}

/** GET and PUT /api/personality. */
fun personalityAnswer(bella: String = "You are BellaClaw.", useInChats: Boolean = true, chats: String = "Keep it short.") =
    """{"bellaPersona":"$bella","plainChatsUseBellaPersona":$useInChats,"plainChatsPersona":"$chats"}"""

/** A list of `GET /api/lists`: [items] as id to (text, done); [expiresAt] and [updatedAt] epoch ms. */
fun listAnswer(id: String, name: String, items: List<Pair<String, Pair<String, Boolean>>>, expiresAt: Long? = null, updatedAt: Long = FakeGateway.CREATED_AT): String {
    val rows = items.mapIndexed { index, (itemId, item) ->
        """{"id":"$itemId","text":"${item.first}","done":${item.second},"position":$index}"""
    }
    val end = expiresAt?.toString() ?: "null"
    return """{"id":"$id","name":"$name","expiresAt":$end,"createdAt":${FakeGateway.CREATED_AT},"updatedAt":$updatedAt,"items":[${rows.joinToString(",")}]}"""
}

fun listsAnswer(vararg lists: String) = """{"lists":[${lists.joinToString(",")}]}"""

/** A reminder of `GET /api/reminders` in [conversationKey], next fired at [nextRunAt], epoch ms. */
fun reminderAnswer(
    id: Long,
    title: String,
    conversationKey: String = FakeGateway.BELLA_KEY,
    snoozed: Boolean = false,
    nextRunAt: Long = FakeGateway.CREATED_AT + 7_200_000,
): String =
    """{"id":$id,"conversationKey":"$conversationKey","title":"$title","nextRunAt":$nextRunAt,"snoozed":$snoozed}"""

fun remindersAnswer(vararg reminders: String) = """{"reminders":[${reminders.joinToString(",")}]}"""

/**
 * A `GET /api/conversations/{key}/research` answer: run [id] about EU AI Act fines in [state], started at [FakeGateway.CREATED_AT], its
 * [steps] from [researchStep].
 */
fun researchAnswer(
    id: String = "r1",
    state: String = "running",
    steps: List<String> = emptyList(),
    endedAt: Long? = null,
    answerMessageId: String? = null,
): String {
    val end = endedAt?.toString() ?: "null"
    val answer = answerMessageId?.let { "\"$it\"" } ?: "null"
    return """{"run":{"id":"$id","topic":"EU AI Act fines","state":"$state","startedAt":${FakeGateway.CREATED_AT},""" +
        """"endedAt":$end,"answerMessageId":$answer,"steps":[${steps.joinToString(",")}]}}"""
}

/** A step of [researchAnswer]: [tool] on [detail], in [state]. */
fun researchStep(id: String, tool: String, detail: String, state: String): String =
    """{"stepId":"$id","tool":"$tool","label":"$tool","detail":"$detail","result":null,"state":"$state",""" +
        """"startedAt":${FakeGateway.CREATED_AT},"durationMs":null}"""

/** A `GET /api/server` answer: on commit abc1234 with the run's latest step [text] in [state], no run when [state] is null; only `canUpdate` without [canUpdate]. */
fun serverAnswer(canUpdate: Boolean = true, text: String = "Checking for an update.", state: String? = null): String {
    if (!canUpdate) {
        return """{"canUpdate":false}"""
    }
    if (state == null) {
        return """{"canUpdate":true,"commit":"abc1234"}"""
    }
    return """{"canUpdate":true,"commit":"abc1234","update":{"runId":"run-1","text":"$text","state":"$state","outcome":"$state","updatedAt":1}}"""
}
