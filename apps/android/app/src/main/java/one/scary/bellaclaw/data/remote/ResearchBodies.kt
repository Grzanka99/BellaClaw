package one.scary.bellaclaw.data.remote

import kotlinx.serialization.Serializable
import one.scary.bellaclaw.model.ResearchState
import one.scary.bellaclaw.model.ResearchStepState

// Answer bodies of the gateway's research routes.

/**
 * GET /api/conversations/{key}/research, and POST /api/conversations/{key}/research/cancel after the cancel: the latest
 * run of the conversation, or null.
 */
@Serializable
data class ResearchBody(val run: ResearchRunBody? = null)

/** [startedAt], [endedAt]: epoch ms; [endedAt] null while it runs. Steps oldest first. */
@Serializable
data class ResearchRunBody(
    val id: String,
    val topic: String,
    val state: ResearchState,
    val startedAt: Long,
    val endedAt: Long? = null,
    val answerMessageId: String? = null,
    val steps: List<ResearchStepBody> = emptyList(),
)

/** [startedAt]: epoch ms; [durationMs] null while it runs. */
@Serializable
data class ResearchStepBody(
    val stepId: String,
    val tool: String,
    val detail: String = "",
    val result: String? = null,
    val state: ResearchStepState,
    val startedAt: Long,
    val durationMs: Long? = null,
)
