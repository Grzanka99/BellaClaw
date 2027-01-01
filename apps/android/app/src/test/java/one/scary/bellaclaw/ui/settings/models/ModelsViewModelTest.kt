package one.scary.bellaclaw.ui.settings.models

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonPrimitive
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.errorAnswer
import one.scary.bellaclaw.data.json
import one.scary.bellaclaw.data.modelAnswer
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.ServiceTier
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ModelsViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val gateway = TestServer()

    /** A view model whose models have loaded, on the signed-in session's settings unless [repository] says otherwise. */
    private suspend fun TestScope.loadedModels(repository: SettingsRepository? = null): ModelsViewModel {
        val viewModel = ModelsViewModel(repository ?: gateway.settingsRepository(gateway.signedInStore(), backgroundScope))
        collectIn(viewModel.uiState)
        viewModel.uiState.first { !it.isLoading }
        return viewModel
    }

    private fun ModelsUiState.row(role: ModelRole) = roles.single { it.role == role }

    @Test
    fun `shows the server's provider and roles once they load`() = runTest {
        val viewModel = ModelsViewModel(gateway.settingsRepository(gateway.signedInStore(), backgroundScope))
        collectIn(viewModel.uiState)
        assertTrue(viewModel.uiState.value.isLoading)

        val state = viewModel.uiState.first { !it.isLoading }

        assertEquals(listOf("opencode-go", "openai-codex"), state.providers)
        assertEquals("opencode-go", state.providerId)
        assertEquals(listOf("kimi-k3.1-pro", "glm-5"), state.models.map { it.id })
        assertEquals(ModelRole.entries, state.roles.map { it.role })
        assertEquals(
            RoleRow(ModelRole.UTILITY, "glm-5", "GLM 5", Effort.LOW, ServiceTier.DEFAULT, listOf(null, Effort.LOW, Effort.HIGH), false),
            state.row(ModelRole.UTILITY),
        )
        assertEquals(
            RoleRow(ModelRole.MAIN, "kimi-k3.1-pro", "Kimi K3.1 Pro", null, ServiceTier.DEFAULT, listOf(null, Effort.LOW, Effort.MEDIUM, Effort.HIGH), true),
            state.row(ModelRole.MAIN),
        )
        assertEquals("Bearer t0", gateway.takeRequest("GET", "/api/model").headers["Authorization"])
    }

    @Test
    fun `a tapped model is sent at once and shown once the server verified it`() = runTest {
        val viewModel = loadedModels()
        gateway.route("PUT", "/api/model", 200, modelAnswer(mainModel = "glm-5"))

        viewModel.selectModel(ModelRole.MAIN, "glm-5")

        val changing = viewModel.uiState.first { it.isChanging }
        assertEquals("Kimi K3.1 Pro", changing.row(ModelRole.MAIN).modelName)
        val state = viewModel.uiState.first { !it.isChanging }
        assertEquals("GLM 5", state.row(ModelRole.MAIN).modelName)
        assertEquals(listOf(null, Effort.LOW, Effort.HIGH), state.row(ModelRole.MAIN).efforts)
        assertNull(state.changeError)
        val body = gateway.takeRequest("PUT", "/api/model").json()
        assertEquals("Main", body["aiModelPurpose"]?.jsonPrimitive?.content)
        assertEquals("glm-5", body["aiModel"]?.jsonPrimitive?.content)
        assertNull(body["aiReasoningEffort"])
    }

    @Test
    fun `a model without the role's effort takes the model's own default`() = runTest {
        // Main runs Kimi at medium, which GLM 5 lacks.
        gateway.route("GET", "/api/model", 200, modelAnswer().replace(""""purpose":"Main","model":"kimi-k3.1-pro","effort":"default"""", """"purpose":"Main","model":"kimi-k3.1-pro","effort":"medium""""))
        val viewModel = loadedModels()
        viewModel.uiState.first { it.roles.isNotEmpty() && it.row(ModelRole.MAIN).effort == Effort.MEDIUM }
        gateway.route("PUT", "/api/model", 200, modelAnswer(mainModel = "glm-5"))

        viewModel.selectModel(ModelRole.MAIN, "glm-5")
        viewModel.uiState.first { !it.isChanging && it.row(ModelRole.MAIN).model == "glm-5" }

        val body = gateway.takeRequest("PUT", "/api/model").json()
        assertEquals("glm-5", body["aiModel"]?.jsonPrimitive?.content)
        assertTrue(body["resetAiReasoningEffort"]?.jsonPrimitive?.boolean == true)
    }

    @Test
    fun `a tapped effort is sent at once`() = runTest {
        val viewModel = loadedModels()
        gateway.route("PUT", "/api/model", 200, modelAnswer())

        viewModel.selectEffort(ModelRole.UTILITY, Effort.HIGH)
        viewModel.uiState.first { it.isChanging }
        viewModel.uiState.first { !it.isChanging }

        val body = gateway.takeRequest("PUT", "/api/model").json()
        assertEquals("Utility", body["aiModelPurpose"]?.jsonPrimitive?.content)
        assertEquals("high", body["aiReasoningEffort"]?.jsonPrimitive?.content)
        assertNull(body["aiModel"])
    }

    @Test
    fun `a changed service tier is sent and shown once verified`() = runTest {
        val viewModel = loadedModels()
        gateway.route("PUT", "/api/model", 200, modelAnswer(mainServiceTier = "flex"))
        assertFalse(viewModel.uiState.value.row(ModelRole.UTILITY).showsServiceTier)

        viewModel.selectServiceTier(ModelRole.MAIN, ServiceTier.FLEX)
        viewModel.uiState.first { it.isChanging }

        val state = viewModel.uiState.first { !it.isChanging }
        assertEquals(ServiceTier.FLEX, state.row(ModelRole.MAIN).serviceTier)
        val body = gateway.takeRequest("PUT", "/api/model").json()
        assertEquals("Main", body["aiModelPurpose"]?.jsonPrimitive?.content)
        assertEquals("flex", body["aiServiceTier"]?.jsonPrimitive?.content)
        assertNull(body["aiModel"])
    }

    @Test
    fun `tapping what the role has sends nothing`() = runTest {
        val repository = gateway.settingsRepository(gateway.signedInStore(), backgroundScope)
        val viewModel = loadedModels(repository)

        viewModel.selectModel(ModelRole.MAIN, "kimi-k3.1-pro")
        viewModel.selectEffort(ModelRole.MAIN, null)

        assertFalse(repository.settings.value.isChangingModels)
    }

    @Test
    fun `a refused change shows why and keeps the settings the server has`() = runTest {
        val viewModel = loadedModels()
        gateway.route("PUT", "/api/model", 400, errorAnswer("Provider openai-codex is not connected"))

        viewModel.selectProvider("openai-codex")

        val state = viewModel.uiState.first { it.changeError != null }
        assertEquals(AccountError.Server(400, "Provider openai-codex is not connected"), state.changeError)
        assertEquals("opencode-go", state.providerId)
        assertEquals("openai-codex", gateway.takeRequest("PUT", "/api/model").json()["aiProvider"]?.jsonPrimitive?.content)
    }

    @Test
    fun `a refusal is still shown after reopening Models`() = runTest {
        val repository = gateway.settingsRepository(gateway.signedInStore(), backgroundScope)
        val viewModel = loadedModels(repository)
        gateway.route("PUT", "/api/model", 400, errorAnswer("Provider openai-codex is not connected"))
        viewModel.selectProvider("openai-codex")
        viewModel.uiState.first { it.changeError != null }
        gateway.takeRequest("PUT", "/api/model")

        // Meanwhile Main was changed on another device; the reload shows it.
        gateway.route("GET", "/api/model", 200, modelAnswer(mainModel = "glm-5"))

        val reopened = ModelsViewModel(repository)
        collectIn(reopened.uiState)

        val state = reopened.uiState.first { !it.isLoading && it.row(ModelRole.MAIN).modelName == "GLM 5" }
        assertEquals(AccountError.Server(400, "Provider openai-codex is not connected"), state.changeError)
    }

    @Test
    fun `a role whose model the provider no longer lists shows it by its id`() = runTest {
        gateway.route("GET", "/api/model", 200, modelAnswer(mainModel = "kimi-k2"))
        val viewModel = loadedModels()

        val main = viewModel.uiState.first { it.roles.isNotEmpty() && it.row(ModelRole.MAIN).model == "kimi-k2" }.row(ModelRole.MAIN)

        assertEquals("kimi-k2", main.modelName)
        assertEquals(listOf(null), main.efforts)
        assertFalse(main.showsServiceTier)
    }

    @Test
    fun `reset asks the server for the role's default`() = runTest {
        val viewModel = loadedModels()
        gateway.route("PUT", "/api/model", 200, modelAnswer())

        viewModel.resetRole(ModelRole.UTILITY)
        viewModel.uiState.first { !it.isChanging }

        val body = withContext(Dispatchers.IO) { gateway.takeRequest("PUT", "/api/model") }.json()
        assertEquals("Utility", body["aiModelPurpose"]?.jsonPrimitive?.content)
        assertTrue(body["resetAiModel"]?.jsonPrimitive?.boolean == true)
    }

    @Test
    fun `a failed load shows why, and retry loads`() = runTest {
        gateway.route("GET", "/api/model", 502, errorAnswer("The assistant is unreachable"))
        val repository = gateway.settingsRepository(gateway.signedInStore(), backgroundScope)
        // The load when the session starts fails first; then the screen's own load.
        repository.settings.first { it.models is Loadable.Failed }
        val viewModel = ModelsViewModel(repository)
        collectIn(viewModel.uiState)

        val failed = viewModel.uiState.first { it.loadError != null }
        assertEquals(AccountError.Server(502, "The assistant is unreachable"), failed.loadError)

        gateway.route("GET", "/api/model", 200, modelAnswer())
        viewModel.retry()

        assertEquals("opencode-go", viewModel.uiState.first { !it.isLoading && it.loadError == null }.providerId)
    }
}
