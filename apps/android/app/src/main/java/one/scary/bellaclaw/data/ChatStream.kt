package one.scary.bellaclaw.data

import java.time.Clock
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.data.remote.ApiResult
import one.scary.bellaclaw.data.remote.EmptyBody
import one.scary.bellaclaw.data.remote.OkBody
import one.scary.bellaclaw.data.remote.StreamEventBody
import one.scary.bellaclaw.model.ActivityStep
import one.scary.bellaclaw.model.Author
import one.scary.bellaclaw.model.Message

/**
 * The live stream of [ChatRepository]'s [state] and its events. A dropped stream reconnects after
 * [firstRetryMillis], doubling to [maxRetryMillis]. A `check` or `changed` has [sync] read the list, and
 * [sync]'s failed reads are tried again in the stream's scope. A `deleted` event has the phone [forget]
 * the conversation; a `reply` is dated by [clock]. A `step` is kept until its conversation's typing ends or a `check`.
 * A `check` or `lists` event calls [onListsChanged], so the lists are read again. A `check` reads the command catalog.
 * A `check` or `contacts` event reads the contacts to mention. A `check`, for each chat with research (BellaClaw's and
 * each bot's), or a `research` of one, calls [onResearchChanged] with its key, so its research run is read again; a
 * `changed` of one calls [onResearchChatChanged]. A `check` or `server` event calls
 * [onServerChanged], so the server is read again. A `check` or `reminders` event calls [onRemindersChanged], so the
 * reminders are read again. Each `check` and
 * `ping` is acked (`POST /api/stream/ack`): only a stream the phone acks holds the server's pushes back.
 */
internal class ChatStream(
    private val api: ApiClient,
    private val state: MutableStateFlow<ChatState>,
    private val sync: ChatSync,
    private val scope: CoroutineScope,
    private val forget: suspend (conversationKey: String) -> Unit,
    private val clock: Clock,
    private val firstRetryMillis: Long,
    private val maxRetryMillis: Long,
    private val onListsChanged: () -> Unit,
    private val onResearchChanged: (conversationKey: String) -> Unit,
    private val onResearchChatChanged: (conversationKey: String) -> Unit,
    private val onServerChanged: () -> Unit,
    private val onRemindersChanged: () -> Unit,
) {
    /**
     * Keeps the stream open, reconnecting after a drop with a growing delay, until cancelled (background, a
     * session change). Failed reads are tried again in its scope, so they end with it.
     */
    suspend fun runStream() = coroutineScope {
        sync.live = this
        try {
            keepStreamOpen()
        } finally {
            sync.live = null
        }
    }

    private suspend fun keepStreamOpen() {
        var wait = firstRetryMillis
        while (true) {
            var opened = false
            val result = try {
                api.streamSignedIn("/api/stream") { type, data ->
                    opened = true
                    val event = try {
                        ApiClient.json.decodeFromString<StreamEventBody>(data)
                    } catch (_: IllegalArgumentException) {
                        // SerializationException included: an event this app cannot read is skipped.
                        null
                    }
                    if (event != null) {
                        onEvent(type, event)
                    }
                }
            } finally {
                // Typing and steps stay until the next stream's check, which replays the turns still running.
                state.update { it.copy(isStreamOpen = false) }
            }
            if (result is ApiResult.ApiError && result.status == ApiClient.UNAUTHORIZED) {
                return
            }
            if (opened) {
                wait = firstRetryMillis
            }
            delay(wait)
            wait = (wait * 2).coerceAtMost(maxRetryMillis)
        }
    }

    private fun onEvent(type: String, event: StreamEventBody) {
        val key = event.conversationKey
        when (type) {
            "check" -> {
                scope.launch { ack() }
                state.update { it.copy(isStreamOpen = true, typing = emptySet(), steps = emptyMap()) }
                scope.launch { sync.refreshList() }
                scope.launch { sync.refreshCommands() }
                scope.launch { sync.refreshMentions() }
                onListsChanged()
                val current = state.value
                current.conversations.map { it.conversationKey }.filter(current::isAssistantChat).forEach(onResearchChanged)
                onServerChanged()
                onRemindersChanged()
            }
            "ping" -> scope.launch { ack() }
            "lists" -> onListsChanged()
            "research" -> if (key != null && state.value.isAssistantChat(key)) {
                onResearchChanged(key)
            }
            "server" -> onServerChanged()
            "reminders" -> onRemindersChanged()
            "contacts" -> scope.launch { sync.refreshMentions() }
            "changed" -> {
                scope.launch { sync.refreshList() }
                if (key != null && state.value.isAssistantChat(key)) {
                    onResearchChatChanged(key)
                }
            }
            "typing" -> if (key != null) {
                state.update {
                    if (event.typing) it.copy(typing = it.typing + key) else it.copy(typing = it.typing - key, steps = it.steps - key)
                }
            }
            "step" -> if (key != null && event.stepId != null && event.tool != null && event.label != null && event.startedAt != null) {
                val duration = if (event.state == "started") null else event.durationMs ?: 0
                val step = ActivityStep(
                    event.tool,
                    event.label,
                    event.detail.orEmpty(),
                    Instant.ofEpochMilli(event.startedAt),
                    duration,
                    failed = event.state == "failed",
                )
                state.update { it.copy(steps = it.steps + (key to it.steps[key].orEmpty() + (event.stepId to step))) }
            }
            "deleted" -> if (key != null) {
                state.update { it.withoutConversation(key) }
                scope.launch { forget(key) }
            }
            "reply" -> if (key != null && event.text != null) {
                state.update { current ->
                    val chatId = current.conversation(key)?.chatId() ?: key
                    val reply = Message(
                        "reply-${UUID.randomUUID()}",
                        chatId,
                        Author.ASSISTANT,
                        event.text,
                        clock.instant(),
                        command = event.command?.toRun(),
                        clientMessageId = event.clientMessageId,
                    )
                    current.copy(replies = current.replies + (key to current.replies[key].orEmpty() + reply))
                }
            }
        }
    }

    private suspend fun ack() {
        api.postSignedIn<EmptyBody, OkBody>("/api/stream/ack", EmptyBody)
    }
}
