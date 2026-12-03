package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.rememberHazeState
import java.time.Instant
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState
import one.scary.bellaclaw.ui.theme.BellaClawTheme

@Composable
private fun ResearchPillPreview(pill: ResearchPillState, isOpen: Boolean = false) {
    BellaClawTheme {
        Surface {
            ResearchPill(pill, isOpen, rememberHazeState(), {}, {}, {}, {}, { 0 }, Modifier.padding(top = 8.dp))
        }
    }
}

private fun previewSteps(now: Instant): List<ResearchStep> {
    fun step(id: Int, tool: String, detail: String, result: String?, state: ResearchStepState, durationMs: Long?) =
        ResearchStep("s$id", tool, tool, detail, result, state, now.minusSeconds(60L - id), durationMs)
    return List(7) { step(it, WEB_FETCH, "example.com", "A page", ResearchStepState.COMPLETED, 2_000) } + listOf(
        step(8, WEB_SEARCH, "AI Act enforcement fines 2026", "8 results", ResearchStepState.COMPLETED, 1_800),
        step(9, WEB_FETCH, "euractiv.com", "AI Office opens first information requests", ResearchStepState.COMPLETED, 4_100),
        step(10, WEB_SEARCH, "AI Act national authority penalty decision", "6 results", ResearchStepState.COMPLETED, 1_500),
        step(11, WEB_FETCH, "reuters.com", null, ResearchStepState.STARTED, null),
    )
}

private fun previewRunning(phase: ResearchPhase, steps: List<ResearchStep> = emptyList()): ResearchPillState.Running {
    val now = Instant.now()
    return ResearchPillState.Running("r1", "EU AI Act fines so far", phase, now.minusSeconds(134), 7, steps)
}

@Preview
@Composable
private fun StartingStripPreview() {
    ResearchPillPreview(previewRunning(ResearchPhase.Starting))
}

@Preview
@Composable
private fun SearchingStripPreview() {
    ResearchPillPreview(previewRunning(ResearchPhase.Searching("AI Act enforcement fines 2026")))
}

@Preview(heightDp = 640)
@Composable
private fun OpenCardPreview() {
    ResearchPillPreview(previewRunning(ResearchPhase.Reading("reuters.com"), previewSteps(Instant.now())), isOpen = true)
}

@Preview(heightDp = 640)
@Composable
private fun StoppingCardPreview() {
    ResearchPillPreview(previewRunning(ResearchPhase.Stopping, previewSteps(Instant.now())), isOpen = true)
}

@Preview
@Composable
private fun DonePreview() {
    ResearchPillPreview(ResearchPillState.Done("r1", "EU AI Act fines so far", 400, 9, "42"))
}
