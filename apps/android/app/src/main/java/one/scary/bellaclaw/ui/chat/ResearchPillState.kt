package one.scary.bellaclaw.ui.chat

import java.time.Duration
import java.time.Instant
import one.scary.bellaclaw.model.Research
import one.scary.bellaclaw.model.ResearchState
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState

/** What BellaClaw's research pill shows: a run in progress, or its answer posted. */
sealed interface ResearchPillState {
    val runId: String
    val topic: String

    /** A run in progress, since [startedAt]: its [phase], the web pages read ([sources]) and its [steps], oldest first. */
    data class Running(
        override val runId: String,
        override val topic: String,
        val phase: ResearchPhase,
        val startedAt: Instant,
        val sources: Int,
        val steps: List<ResearchStep>,
    ) : ResearchPillState

    /** A run that posted its answer [answerMessageId] after [seconds], having read [sources] pages. */
    data class Done(
        override val runId: String,
        override val topic: String,
        val seconds: Long,
        val sources: Int,
        val answerMessageId: String?,
    ) : ResearchPillState
}

/** What a running research does now. */
sealed interface ResearchPhase {
    /** No step yet. */
    data object Starting : ResearchPhase

    data class Searching(val query: String) : ResearchPhase

    data class Reading(val site: String) : ResearchPhase

    /** Another tool runs, named by its [label]. */
    data class Tool(val tool: String, val label: String) : ResearchPhase

    /** No tool runs: the answer is being written. */
    data object Writing : ResearchPhase

    /** Cancel was tapped and the run has not ended yet. */
    data object Stopping : ResearchPhase
}

/**
 * The pill of [research]: a running run, or a completed one not dismissed on this phone. A run that ended any other way
 * shows nothing; its message in the chat says how it ended.
 */
fun researchPill(research: Research): ResearchPillState? {
    val run = research.run ?: return null
    val sources = run.steps.count { it.tool == WEB_FETCH && it.state == ResearchStepState.COMPLETED }
    return when (run.state) {
        ResearchState.RUNNING -> {
            val running = run.steps.lastOrNull { it.state == ResearchStepState.STARTED }
            val phase = when {
                research.isCancelling -> ResearchPhase.Stopping
                run.steps.isEmpty() -> ResearchPhase.Starting
                running == null -> ResearchPhase.Writing
                running.tool == WEB_SEARCH -> ResearchPhase.Searching(running.detail)
                running.tool == WEB_FETCH -> ResearchPhase.Reading(running.detail)
                else -> ResearchPhase.Tool(running.tool, running.label)
            }
            ResearchPillState.Running(run.id, run.topic, phase, run.startedAt, sources, run.steps)
        }
        ResearchState.COMPLETED -> if (research.isDismissed) {
            null
        } else {
            val seconds = Duration.between(run.startedAt, run.endedAt ?: run.startedAt).seconds
            ResearchPillState.Done(run.id, run.topic, seconds, sources, run.answerMessageId)
        }
        else -> null
    }
}

const val WEB_SEARCH = "web-search"
const val WEB_FETCH = "web-fetch"
