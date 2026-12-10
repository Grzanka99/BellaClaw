package one.scary.bellaclaw.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import one.scary.bellaclaw.model.ResearchState
import one.scary.bellaclaw.model.ResearchStepState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class ResearchRepositoryTest {
    @get:Rule
    val testServer = TestServer()

    private lateinit var gateway: FakeGateway

    @Before
    fun setUp() {
        gateway = testServer.gateway()
    }

    @Test
    fun aRefreshReadsTheLatestRun() = runTest {
        gateway.research = researchAnswer(steps = listOf(researchStep("s1", "web-search", "AI Act fines", "started")))
        val repository = testServer.researchRepository(testServer.signedInStore(), backgroundScope)

        repository.refresh()
        val run = checkNotNull(repository.research.first { it.run != null }.run)

        assertEquals("r1", run.id)
        assertEquals(ResearchState.RUNNING, run.state)
        assertEquals(ResearchStepState.STARTED, run.steps.single().state)
        assertEquals("AI Act fines", run.steps.single().detail)
    }

    @Test
    fun aDismissedRunStaysDismissedOnThePhone() = runTest {
        gateway.research = researchAnswer(state = "completed", endedAt = FakeGateway.CREATED_AT + 400_000, answerMessageId = "7")
        val store = testServer.signedInStore()
        val repository = testServer.researchRepository(store, backgroundScope)
        repository.refresh()
        assertFalse(repository.research.first { it.run != null }.isDismissed)

        repository.dismiss("r1")
        repository.research.first { it.isDismissed }

        val again = testServer.researchRepository(store, backgroundScope)
        again.refresh()
        assertTrue(again.research.first { it.run != null }.isDismissed)
    }

    @Test
    fun cancellingLastsUntilTheRunEnds() = runTest {
        gateway.research = researchAnswer()
        testServer.route("POST", CANCEL_PATH, 200, researchAnswer())
        val repository = testServer.researchRepository(testServer.signedInStore(), backgroundScope)
        repository.refresh()
        repository.research.first { it.run != null }

        repository.cancel()
        repository.research.first { it.isCancelling }
        val request = withContext(Dispatchers.IO) { testServer.takeRequest("POST", CANCEL_PATH) }
        assertEquals("{}", checkNotNull(request.body).utf8())

        gateway.research = researchAnswer(state = "cancelled", endedAt = FakeGateway.CREATED_AT + 10_000)
        repository.refresh()
        assertFalse(repository.research.first { it.run?.state == ResearchState.CANCELLED }.isCancelling)
    }

    @Test
    fun aRefusedCancelReadsTheRunAgain() = runTest {
        gateway.research = researchAnswer()
        testServer.route("POST", CANCEL_PATH, 409, errorAnswer("research-not-running"))
        val repository = testServer.researchRepository(testServer.signedInStore(), backgroundScope)
        repository.refresh()
        repository.research.first { it.run != null }

        gateway.research = researchAnswer(state = "completed", endedAt = FakeGateway.CREATED_AT + 400_000)
        repository.cancel()

        val research = repository.research.first { it.run?.state == ResearchState.COMPLETED }
        assertFalse(research.isCancelling)
    }

    private companion object {
        const val CANCEL_PATH = "/api/conversations/${FakeGateway.BELLA_KEY}/research/cancel"
    }
}
