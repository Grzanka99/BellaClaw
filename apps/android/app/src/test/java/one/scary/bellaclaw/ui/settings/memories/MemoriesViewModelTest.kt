package one.scary.bellaclaw.ui.settings.memories

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.data.FactsRepository
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.errorAnswer
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.FactLink
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class MemoriesViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val gateway = TestServer()

    private fun fact(id: Long, text: String, essential: Boolean, x: Float) =
        """{"id":$id,"text":"$text","createdAt":1764324000000,"essential":$essential,"x":$x,"y":0.5,"z":-0.25}"""

    /** Three facts, the first essential, linked 1–2 and 2–3. */
    private val threeFacts = """{"nodes":[${fact(1, "I’m vegetarian.", true, 0.1f)},${fact(2, "My dog is called Pip.", false, 0.2f)},${fact(3, "I cycle to the studio.", false, 0.3f)}],"links":[{"source":1,"target":2},{"source":2,"target":3}]}"""

    private suspend fun TestScope.opened(facts: String = threeFacts): MemoriesViewModel {
        gateway.route("GET", "/api/facts", 200, facts)
        val viewModel = MemoriesViewModel(FactsRepository(ApiClient(gateway.signedInStore())))
        collectIn(viewModel.uiState)
        viewModel.uiState.first { !it.isLoading }
        return viewModel
    }

    @Test
    fun `loads the facts with their counts`() = runTest {
        val until = CompletableDeferred<Unit>()
        gateway.route("GET", "/api/facts", 200, threeFacts, until)
        val viewModel = MemoriesViewModel(FactsRepository(ApiClient(gateway.signedInStore())))
        collectIn(viewModel.uiState)
        assertTrue(viewModel.uiState.value.isLoading)
        until.complete(Unit)

        val state = viewModel.uiState.first { !it.isLoading }

        assertEquals(listOf(1L, 2L, 3L), state.facts.map { it.id })
        assertEquals("I’m vegetarian.", state.facts[0].text)
        assertEquals(1764324000000, state.facts[0].learnedAt.toEpochMilli())
        assertEquals(1, state.essentialCount)
        assertEquals(listOf(FactLink(1, 2), FactLink(2, 3)), state.links)
        assertNull(state.selected)
    }

    @Test
    fun `a failed load shows why and Retry loads again`() = runTest {
        gateway.route("GET", "/api/facts", 502, errorAnswer("Assistant unreachable"))
        val viewModel = MemoriesViewModel(FactsRepository(ApiClient(gateway.signedInStore())))
        collectIn(viewModel.uiState)

        val failed = viewModel.uiState.first { it.loadError != null }
        assertEquals(AccountError.Server(502, "Assistant unreachable"), failed.loadError)

        gateway.route("GET", "/api/facts", 200, threeFacts)
        viewModel.retry()

        val state = viewModel.uiState.first { it.facts.isNotEmpty() }
        assertNull(state.loadError)
        assertEquals(3, state.facts.size)
    }

    @Test
    fun `no facts shows the empty state`() = runTest {
        val state = opened("""{"nodes":[],"links":[]}""").uiState.value

        assertTrue(state.facts.isEmpty())
        assertNull(state.loadError)
        assertEquals(0, state.essentialCount)
    }

    @Test
    fun `a tapped fact opens its sheet and closing hides it`() = runTest {
        val viewModel = opened()

        viewModel.select(2)
        assertEquals("My dog is called Pip.", viewModel.uiState.first { it.selected != null }.selected?.text)

        viewModel.close()
        assertNull(viewModel.uiState.first { it.selected == null }.selected)
    }

    @Test
    fun `a confirmed forget removes the fact and its links and updates the counts`() = runTest {
        val viewModel = opened()
        gateway.route("DELETE", "/api/facts/1", 200, """{"factId":1}""")
        viewModel.select(1)
        viewModel.uiState.first { it.selected != null }

        viewModel.openForget()
        assertTrue(viewModel.uiState.first { it.isConfirmingForget }.isConfirmingForget)
        viewModel.confirmForget()

        val state = viewModel.uiState.first { it.facts.size == 2 && !it.isForgetting }
        assertEquals(listOf(2L, 3L), state.facts.map { it.id })
        assertEquals(listOf(0.2f, 0.3f), state.facts.map { it.x })
        assertEquals(listOf(FactLink(2, 3)), state.links)
        assertEquals(0, state.essentialCount)
        assertNull(state.selected)
        assertFalse(state.isConfirmingForget)
        gateway.takeRequest("DELETE", "/api/facts/1")
    }

    @Test
    fun `a cancelled forget keeps the fact`() = runTest {
        val viewModel = opened()
        viewModel.select(2)
        viewModel.openForget()
        viewModel.uiState.first { it.isConfirmingForget }

        viewModel.dismissForget()

        val state = viewModel.uiState.first { !it.isConfirmingForget }
        assertEquals(3, state.facts.size)
        assertEquals(2L, state.selected?.id)
    }

    @Test
    fun `a failed forget keeps the fact and says so`() = runTest {
        val viewModel = opened()
        gateway.route("DELETE", "/api/facts/2", 400, errorAnswer("The memory is busy"))
        viewModel.select(2)
        viewModel.openForget()
        viewModel.confirmForget()

        val state = viewModel.uiState.first { it.isForgetFailed }
        assertEquals(3, state.facts.size)
        assertEquals(2L, state.selected?.id)
        assertFalse(state.isForgetting)
    }

    @Test
    fun `a fact already gone counts as forgotten`() = runTest {
        val viewModel = opened()
        gateway.route("DELETE", "/api/facts/3", 404, errorAnswer("Not found"))
        viewModel.select(3)
        viewModel.openForget()
        viewModel.confirmForget()

        val state = viewModel.uiState.first { it.facts.size == 2 && !it.isForgetting }
        assertEquals(listOf(1L, 2L), state.facts.map { it.id })
        assertFalse(state.isForgetFailed)
        assertNull(state.selected)
    }
}
