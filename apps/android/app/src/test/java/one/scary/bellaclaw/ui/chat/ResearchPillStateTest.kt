package one.scary.bellaclaw.ui.chat

import java.time.Instant
import one.scary.bellaclaw.model.Research
import one.scary.bellaclaw.model.ResearchRun
import one.scary.bellaclaw.model.ResearchState
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ResearchPillStateTest {
    private val start = Instant.ofEpochMilli(1_000_000)

    private fun step(id: String, tool: String, detail: String, state: ResearchStepState) =
        ResearchStep(id, tool, "Label of $tool", detail, null, state, start, if (state == ResearchStepState.STARTED) null else 1_000)

    private fun run(state: ResearchState = ResearchState.RUNNING, steps: List<ResearchStep> = emptyList(), endedAt: Instant? = null) =
        ResearchRun("r1", "EU AI Act fines", state, start, endedAt, "42", steps)

    private fun phaseOf(vararg steps: ResearchStep, isCancelling: Boolean = false): ResearchPhase {
        val pill = researchPill(Research(run(steps = steps.toList()), isCancelling = isCancelling))
        return (pill as ResearchPillState.Running).phase
    }

    @Test
    fun aRunWithoutStepsIsStarting() {
        assertEquals(ResearchPhase.Starting, phaseOf())
    }

    @Test
    fun theRunningStepNamesThePhase() {
        val searched = step("s1", WEB_SEARCH, "fines", ResearchStepState.COMPLETED)

        assertEquals(ResearchPhase.Searching("AI Act fines"), phaseOf(searched, step("s2", WEB_SEARCH, "AI Act fines", ResearchStepState.STARTED)))
        assertEquals(ResearchPhase.Reading("euractiv.com"), phaseOf(searched, step("s2", WEB_FETCH, "euractiv.com", ResearchStepState.STARTED)))
        assertEquals(ResearchPhase.Tool("calc", "Label of calc"), phaseOf(searched, step("s2", "calc", "", ResearchStepState.STARTED)))
    }

    @Test
    fun noToolRunningIsWriting() {
        val phase = phaseOf(
            step("s1", WEB_SEARCH, "fines", ResearchStepState.COMPLETED),
            step("s2", WEB_FETCH, "euractiv.com", ResearchStepState.FAILED),
        )

        assertEquals(ResearchPhase.Writing, phase)
    }

    @Test
    fun aCancelledRunStopsUntilItEnds() {
        assertEquals(ResearchPhase.Stopping, phaseOf(step("s1", WEB_SEARCH, "fines", ResearchStepState.STARTED), isCancelling = true))
    }

    @Test
    fun sourcesArePagesRead() {
        val steps = listOf(
            step("s1", WEB_FETCH, "a.com", ResearchStepState.COMPLETED),
            step("s2", WEB_FETCH, "b.com", ResearchStepState.FAILED),
            step("s3", WEB_SEARCH, "fines", ResearchStepState.COMPLETED),
            step("s4", WEB_FETCH, "c.com", ResearchStepState.COMPLETED),
            step("s5", WEB_FETCH, "d.com", ResearchStepState.STARTED),
        )

        val pill = researchPill(Research(run(steps = steps)))

        assertEquals(2, (pill as ResearchPillState.Running).sources)
    }

    @Test
    fun aCompletedRunShowsDoneUntilDismissed() {
        val completed = run(ResearchState.COMPLETED, listOf(step("s1", WEB_FETCH, "a.com", ResearchStepState.COMPLETED)), start.plusSeconds(400))

        assertEquals(ResearchPillState.Done("r1", "EU AI Act fines", 400, 1, "42"), researchPill(Research(completed)))
        assertNull(researchPill(Research(completed, isDismissed = true)))
    }

    @Test
    fun aRunEndedAnyOtherWayShowsNothing() {
        listOf(ResearchState.CUT_SHORT, ResearchState.FAILED, ResearchState.CANCELLED, ResearchState.INTERRUPTED).forEach { state ->
            assertNull(researchPill(Research(run(state, endedAt = start.plusSeconds(10)))))
        }
        assertNull(researchPill(Research()))
    }
}
