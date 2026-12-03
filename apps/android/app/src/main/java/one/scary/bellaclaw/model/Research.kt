package one.scary.bellaclaw.model

import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Where a research run is; the server names each in lower case. */
@Serializable
enum class ResearchState {
    @SerialName("running") RUNNING,
    @SerialName("completed") COMPLETED,
    @SerialName("cut-short") CUT_SHORT,
    @SerialName("failed") FAILED,
    @SerialName("cancelled") CANCELLED,
    @SerialName("interrupted") INTERRUPTED,
}

/** Where a step of a research run is; the server names each in lower case. */
@Serializable
enum class ResearchStepState {
    @SerialName("started") STARTED,
    @SerialName("completed") COMPLETED,
    @SerialName("failed") FAILED,
}

/** A step of a research run: a tool call. [result] is what it found, once ended; [durationMs] is null while it runs. */
data class ResearchStep(
    val id: String,
    val tool: String,
    val label: String,
    val detail: String,
    val result: String?,
    val state: ResearchStepState,
    val startedAt: Instant,
    val durationMs: Long?,
)

/** A research run of BellaClaw's chat, its [steps] oldest first. [answerMessageId] is the answer's message once posted. */
data class ResearchRun(
    val id: String,
    val topic: String,
    val state: ResearchState,
    val startedAt: Instant,
    val endedAt: Instant?,
    val answerMessageId: String?,
    val steps: List<ResearchStep>,
)

/**
 * BellaClaw's chat's latest research [run], null when there is none or before the first read. [isCancelling] from a
 * tap on Cancel until the run ends; [isDismissed] once its Done pill was dismissed on this phone.
 */
data class Research(
    val run: ResearchRun? = null,
    val isCancelling: Boolean = false,
    val isDismissed: Boolean = false,
)
