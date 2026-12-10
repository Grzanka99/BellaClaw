package one.scary.bellaclaw.ui.chat

import androidx.lifecycle.SavedStateHandle
import kotlin.time.Duration
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import one.scary.bellaclaw.data.ChatRepository
import one.scary.bellaclaw.data.FakeGateway
import one.scary.bellaclaw.data.ResearchRepository
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.researchAnswer
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import java.time.ZoneOffset

class ChatResearchTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val testServer = TestServer()

    private lateinit var gateway: FakeGateway

    @Before
    fun setUp() {
        gateway = testServer.gateway()
    }

    private suspend fun TestScope.repositories(): Pair<ChatRepository, ResearchRepository> {
        val store = testServer.signedInStore()
        lateinit var research: ResearchRepository
        val chats = testServer.chatRepository(
            store,
            backgroundScope,
            onResearchChanged = { research.refresh() },
            onBellaChanged = { research.refreshMissingAnswer() },
        )
        research = testServer.researchRepository(store, backgroundScope, chats.bellaKey)
        return chats to research
    }

    private fun TestScope.viewModel(chatId: String, chats: ChatRepository, research: ResearchRepository): ChatViewModel {
        val viewModel = ChatViewModel(
            chatId,
            chats,
            testServer.settingsRepository(scope = backgroundScope),
            testServer.listsRepository(testServer.store(), backgroundScope),
            research,
            SavedStateHandle(),
            ZoneOffset.UTC,
            Duration.INFINITE,
        )
        collectIn(viewModel.uiState)
        return viewModel
    }

    @Test
    fun theStreamHasTheRunReadAgain() = runTest {
        gateway.research = researchAnswer("r0", state = "completed", endedAt = FakeGateway.CREATED_AT + 60_000)
        val (chats, research) = repositories()
        val viewModel = viewModel(BELLACLAW_CHAT_ID, chats, research)
        assertTrue(viewModel.uiState.first { it.research != null }.research is ResearchPillState.Done)

        gateway.research = researchAnswer("r1")
        gateway.push("research", RESEARCH_EVENT)

        val pill = viewModel.uiState.first { it.research?.runId == "r1" }.research
        assertEquals(ResearchPhase.Starting, (pill as ResearchPillState.Running).phase)
    }

    @Test
    fun theAnswerPostedAfterTheRunEndedIsReadOnItsChange() = runTest {
        gateway.research = researchAnswer()
        val (chats, research) = repositories()
        val viewModel = viewModel(BELLACLAW_CHAT_ID, chats, research)
        viewModel.uiState.first { it.isReadyToSend && it.research is ResearchPillState.Running }
        withContext(Dispatchers.IO) { testServer.takeRequest("GET", RESEARCH_PATH) }

        // The run completes, and its answer's row lands while that read is still on its way.
        val endedAt = FakeGateway.CREATED_AT + 60_000
        val completion = CompletableDeferred<Unit>()
        testServer.route("GET", RESEARCH_PATH, 200, researchAnswer(state = "completed", endedAt = endedAt), until = completion)
        gateway.push("research", RESEARCH_EVENT)
        withContext(Dispatchers.IO) { testServer.takeRequest("GET", RESEARCH_PATH) }
        gateway.push("changed", """{"conversationKey":"${FakeGateway.BELLA_KEY}"}""")
        withContext(Dispatchers.IO) { testServer.takeRequest("GET", "/api/conversations") }
        testServer.route("GET", RESEARCH_PATH, 200, researchAnswer(state = "completed", endedAt = endedAt, answerMessageId = "7"))
        completion.complete(Unit)

        val done = viewModel.uiState.first { (it.research as? ResearchPillState.Done)?.answerMessageId != null }.research
        assertEquals("7", (done as ResearchPillState.Done).answerMessageId)
    }

    @Test
    fun aResearchEventOfAnotherConversationHasBellaClawsRunNotReadAgain() = runTest {
        gateway.research = researchAnswer("r1")
        val (chats, research) = repositories()
        val viewModel = viewModel(BELLACLAW_CHAT_ID, chats, research)
        viewModel.uiState.first { it.research?.runId == "r1" }

        gateway.research = researchAnswer("r2")
        gateway.push("research", """{"type":"research","conversationKey":"agent:ada:kuk"}""")
        // a row after it, so the stream reached the research event by the time it shows
        gateway.addRow(FakeGateway.BELLA_KEY, "assistant", "Still on it")
        gateway.push("changed", """{"conversationKey":"${FakeGateway.BELLA_KEY}"}""")
        viewModel.uiState.first { it.rows.any { row -> row is ChatRow.Item } }

        assertEquals("r1", viewModel.uiState.value.research?.runId)
    }

    @Test
    fun aPlainChatShowsNoResearch() = runTest {
        gateway.research = researchAnswer()
        gateway.addChat("plain:ada:k1", "Kotlin")
        val (chats, research) = repositories()
        val bella = viewModel(BELLACLAW_CHAT_ID, chats, research)
        val plain = viewModel("plain:ada:k1", chats, research)

        bella.uiState.first { it.research != null }

        assertNull(plain.uiState.first { it.title == "Kotlin" }.research)
    }

    @Test
    fun theCardOpensForItsRunOnly() = runTest {
        gateway.research = researchAnswer("r1")
        val (chats, research) = repositories()
        val viewModel = viewModel(BELLACLAW_CHAT_ID, chats, research)
        viewModel.uiState.first { it.research != null }

        viewModel.toggleResearch()
        viewModel.uiState.first { it.isResearchOpen }

        gateway.research = researchAnswer("r2")
        gateway.push("research", RESEARCH_EVENT)
        assertFalse(viewModel.uiState.first { it.research?.runId == "r2" }.isResearchOpen)
    }

    private companion object {
        const val RESEARCH_PATH = "/api/conversations/${FakeGateway.BELLA_KEY}/research"
        const val RESEARCH_EVENT = """{"type":"research","conversationKey":"${FakeGateway.BELLA_KEY}"}"""
    }
}
