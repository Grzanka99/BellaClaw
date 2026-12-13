package one.scary.bellaclaw.ui.settings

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
}
