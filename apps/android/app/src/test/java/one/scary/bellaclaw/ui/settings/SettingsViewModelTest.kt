package one.scary.bellaclaw.ui.settings

import androidx.lifecycle.SavedStateHandle
import kotlinx.serialization.json.jsonPrimitive
import one.scary.bellaclaw.data.FakeGateway
import one.scary.bellaclaw.data.json
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.Effort
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.data.ServerRepository
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.UpdateRepository
import one.scary.bellaclaw.data.errorAnswer
import one.scary.bellaclaw.data.serverAnswer
import one.scary.bellaclaw.data.local.SessionStore
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.Server
import one.scary.bellaclaw.model.ServerUpdate
import one.scary.bellaclaw.model.ServerUpdateState
import one.scary.bellaclaw.model.ThemeMode
import one.scary.bellaclaw.model.ThemeSettings
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test

class SettingsViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val gateway = TestServer()

    /** On [store] for both the account and its settings. */
    private fun TestScope.viewModel(
        store: SessionStore,
        settings: SettingsRepository = gateway.settingsRepository(store, backgroundScope),
        server: ServerRepository = gateway.serverRepository(store, backgroundScope),
    ) = SettingsViewModel(settings, gateway.repository(store), updateRepository(), server).also { collectIn(it.uiState) }

    /** Up to date, its release on this test's server. */
    private fun TestScope.updateRepository(): UpdateRepository {
        gateway.route("GET", "/release/version.json", 200, """{"versionCode":1,"versionName":"0.1.1"}""")
        return UpdateRepository(1, backgroundScope, { _, _ -> }, "${gateway.url}/release")
    }

    @Test
    fun `summarises provider, main model, personality and theme once they load`() = runTest {
        val store = gateway.signedInStore()
        val repository = gateway.settingsRepository(store, backgroundScope)
        val viewModel = viewModel(store, repository)
        assertEquals(Loadable.Loading, viewModel.uiState.value.models)

        repository.setThemeMode(ThemeMode.DARK)
        val state = viewModel.uiState.first { it.models is Loadable.Loaded && it.personalityInChats is Loadable.Loaded }

        assertEquals(Loadable.Loaded(ModelsSummary("opencode-go", "Kimi K3.1 Pro")), state.models)
        assertEquals(Loadable.Loaded(true), state.personalityInChats)
        assertEquals(ThemeMode.DARK, state.themeMode)
    }

    @Test
    fun `the theme applies at once and survives a restart`() = runTest {
        val store = gateway.signedInStore()
        val viewModel = viewModel(store)
        assertEquals(ThemeMode.SYSTEM, viewModel.uiState.value.themeMode)
        assertFalse(viewModel.uiState.value.dynamicColor)

        viewModel.selectThemeMode(ThemeMode.DARK)
        viewModel.setDynamicColor(true)

        val state = viewModel.uiState.first { it.dynamicColor }
        assertEquals(ThemeMode.DARK, state.themeMode)
        val restarted = gateway.settingsRepository(store, backgroundScope)
        assertEquals(ThemeSettings(ThemeMode.DARK, dynamicColor = true), restarted.settings.value.theme)
    }

    @Test
    fun `signing out drops the account's settings and keeps the theme`() = runTest {
        val store = gateway.signedInStore()
        val repository = gateway.settingsRepository(store, backgroundScope)
        val viewModel = viewModel(store, repository)
        repository.setThemeMode(ThemeMode.DARK)
        viewModel.uiState.first { it.models is Loadable.Loaded && it.personalityInChats is Loadable.Loaded }
        gateway.route("POST", "/api/logout", 200, """{"ok":true}""")

        viewModel.signOut()

        val settings = repository.settings.first { it.models == Loadable.Loading }
        assertEquals(Loadable.Loading, settings.personality)
        assertEquals(ThemeMode.DARK, settings.theme.mode)
        assertNull(store.session.value)
    }

    @Test
    fun `shows the account and its server`() = runTest {
        val viewModel = viewModel(gateway.signedInStore())

        assertEquals("ada", viewModel.uiState.value.username)
        assertEquals(gateway.url, viewModel.uiState.value.serverUrl)
    }

    @Test
    fun `sign out ends the session on the server, then here`() = runTest {
        val store = gateway.signedInStore()
        val viewModel = viewModel(store)
        val hold = gateway.hold()
        gateway.answer(200, """{"ok":true}""")

        viewModel.signOut()

        viewModel.uiState.first { it.isSigningOut }
        hold.complete(Unit)
        val state = viewModel.uiState.first { it.username.isEmpty() && !it.isSigningOut }
        val request = gateway.takeRequest("POST", "/api/logout")
        assertEquals("Bearer t0", request.headers["Authorization"])
        assertNull(state.signOutError)
        assertNull(store.session.value)
    }

    @Test
    fun `a 401 on sign out ends the session too`() = runTest {
        val store = gateway.signedInStore()
        val viewModel = viewModel(store)
        gateway.answer(401, errorAnswer("Unauthorized"))

        viewModel.signOut()
        viewModel.uiState.first { it.username.isEmpty() && !it.isSigningOut }
        assertNull(store.session.value)
    }

    @Test
    fun `a 502 keeps the session and shows the server's text`() = runTest {
        val store = gateway.signedInStore()
        val viewModel = viewModel(store)
        gateway.answer(502, errorAnswer("The assistant is unreachable"))

        viewModel.signOut()
        val state = viewModel.uiState.first { it.signOutError != null && !it.isSigningOut }

        assertEquals("t0", store.session.value?.token)
        assertEquals(AccountError.Server(502, "The assistant is unreachable"), state.signOutError)
    }

    @Test
    fun `no network keeps the session`() = runTest {
        val store = gateway.signedInStore()
        val viewModel = viewModel(store)
        gateway.server.close()

        viewModel.signOut()
        val state = viewModel.uiState.first { it.signOutError != null && !it.isSigningOut }

        assertEquals("t0", store.session.value?.token)
        assertEquals(AccountError.Network, state.signOutError)
    }

    @Test
    fun `shows the server's commit and its update's latest step`() = runTest {
        gateway.route("GET", "/api/server", 200, serverAnswer(text = "Update failed: no network.", state = "failed"))

        val server = checkNotNull(viewModel(gateway.signedInStore()).uiState.first { it.server != null }.server)

        assertEquals(Server("abc1234", ServerUpdate("Update failed: no network.", ServerUpdateState.FAILED)), server)
    }

    @Test
    fun `hides the server row when the account may not update`() = runTest {
        val store = gateway.signedInStore()
        val server = gateway.serverRepository(store, backgroundScope)
        val viewModel = viewModel(store, server = server)
        viewModel.uiState.first { it.server != null }

        gateway.route("GET", "/api/server", 200, serverAnswer(canUpdate = false))
        server.refresh()

        viewModel.uiState.first { it.server == null }
    }

    @Test
    fun `Update starts the server's update and shows the run, its button off while it runs`() = runTest {
        gateway.route("POST", "/api/server/update", 200, serverAnswer(state = "running"))
        val viewModel = viewModel(gateway.signedInStore())
        assertNull(checkNotNull(viewModel.uiState.first { it.server != null }.server).update)

        viewModel.updateServer()

        val update = checkNotNull(viewModel.uiState.first { it.server?.update != null }.server?.update)
        assertEquals(ServerUpdate("Checking for an update.", ServerUpdateState.RUNNING), update)
        assertEquals("{}", checkNotNull(gateway.takeRequest("POST", "/api/server/update").body).utf8())
    }

    /** The New bot screen when [chatId] is null, else the bot's settings, on a fake gateway; Main on Kimi K3.1 Pro at its default effort. */
    private suspend fun TestScope.botSettings(chatId: String?, fake: FakeGateway.() -> Unit = {}): BotSettingsViewModel {
        gateway.gateway().fake()
        val store = gateway.signedInStore()
        val settings = gateway.settingsRepository(store, backgroundScope)
        val chats = gateway.chatRepository(store, backgroundScope, settings = settings)
        return BotSettingsViewModel(chatId, chats, settings, SavedStateHandle()).also { collectIn(it.uiState) }
    }

    @Test
    fun `a new bot starts from Main's model and is created once its three texts are filled`() = runTest {
        val viewModel = botSettings(null)

        val empty = viewModel.uiState.first { !it.isLoading }
        assertEquals(BotDraft(providerId = "opencode-go", model = "kimi-k3.1-pro", effort = Effort.MEDIUM), empty.draft)
        assertFalse(empty.canSave)
        viewModel.onNameChange("Fitness coach")
        viewModel.onIconChange(BotIcon.FITNESS_CENTER)
        viewModel.onInstructionsChange("Plan my workouts.")
        assertFalse(viewModel.uiState.value.canSave)
        viewModel.onDescriptionChange(" Plans workouts. ")
        assertTrue(viewModel.uiState.value.canSave)
        viewModel.save()

        val created = viewModel.uiState.first { it.createdChatId != null }
        assertEquals("agent:ada:new-1", created.createdChatId)
        val body = gateway.takeRequest("POST", "/api/agents").json()
        assertEquals("Fitness coach", body["name"]?.jsonPrimitive?.content)
        assertEquals("fitness_center", body["icon"]?.jsonPrimitive?.content)
        assertEquals("Plans workouts.", body["description"]?.jsonPrimitive?.content)
        assertEquals("""{"provider":"opencode-go","model":"kimi-k3.1-pro","effort":"medium"}""", body["model"].toString())
    }

    @Test
    fun `a refused create keeps the draft and shows the server's text`() = runTest {
        val viewModel = botSettings(null)
        gateway.route("POST", "/api/agents", 400, errorAnswer("description must be one line"))
        viewModel.uiState.first { !it.isLoading }
        viewModel.onNameChange("Cook")
        viewModel.onInstructionsChange("Cook.")
        viewModel.onDescriptionChange("Plans meals.")

        viewModel.save()

        val state = viewModel.uiState.first { it.saveError != null }
        assertEquals(AccountError.Server(400, "description must be one line"), state.saveError)
        assertEquals("Cook", state.draft.name)
        assertNull(state.createdChatId)
        assertTrue(state.canSave)
    }

    @Test
    fun `a model without the picked effort takes medium if it lists it, else its first`() = runTest {
        val viewModel = botSettings(null)
        viewModel.uiState.first { !it.isLoading }

        viewModel.onModelChange("glm-5")

        val state = viewModel.uiState.value
        assertEquals("glm-5", state.draft.model)
        assertEquals(Effort.LOW, state.draft.effort)
        assertEquals(listOf(Effort.LOW, Effort.HIGH), state.efforts)
    }

    @Test
    fun `a bot on another provider's model offers that model's efforts`() = runTest {
        gateway.route(
            "GET",
            "/api/models",
            200,
            """{"providers":[{"id":"openai-codex","usable":true,"models":[{"id":"gpt-5","name":"GPT 5","supportedEfforts":["minimal","medium"]}]}]}""",
        )
        val viewModel = botSettings("agent:ada:cook") { addBot("agent:ada:cook", "Cook", createdAt = 1) }

        val state = viewModel.uiState.first { !it.isLoading && it.efforts.isNotEmpty() }
        assertEquals(listOf(Effort.MINIMAL, Effort.MEDIUM), state.efforts)
    }

    @Test
    fun `a bot's settings save once something changed`() = runTest {
        val viewModel = botSettings("agent:ada:promo") {
            addBot("agent:ada:promo", "Promotion detector", createdAt = 2, icon = "sell")
        }

        val shown = viewModel.uiState.first { !it.isLoading }
        assertEquals("Promotion detector", shown.title)
        assertEquals(BotIcon.SELL, shown.draft.icon)
        assertEquals("Plans meals.", shown.draft.description)
        assertFalse(shown.canSave)
        viewModel.onNameChange("Deals")
        viewModel.onIconChange(BotIcon.SAVINGS)
        viewModel.save()

        viewModel.uiState.first { it.isSaved }
        viewModel.uiState.first { it.title == "Deals" }
        val body = gateway.takeRequest("PUT", "/api/agents/agent:ada:promo").json()
        assertEquals("savings", body["icon"]?.jsonPrimitive?.content)
        assertEquals("""{"provider":"openai-codex","model":"gpt-5","effort":"medium"}""", body["model"].toString())
    }

    @Test
    fun `a deleted bot's settings are missing`() = runTest {
        val viewModel = botSettings("agent:ada:cook") { addBot("agent:ada:cook", "Cook", createdAt = 1) }
        viewModel.uiState.first { !it.isLoading }

        viewModel.delete()

        viewModel.uiState.first { it.isMissing }
        gateway.takeRequest("DELETE", "/api/conversations/agent:ada:cook")
    }
}
