package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import java.time.Instant
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState
import one.scary.bellaclaw.model.TodoItem
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.ui.theme.BellaClawTheme

private val noEvents = LiveBlockEvents({}, {}, {}, {}, {}, {}, {}, {}, {})

@Composable
private fun LiveBlockPreview(
    research: ResearchPillState?,
    isOpen: Boolean = false,
    lists: List<TodoList> = emptyList(),
    reminders: List<Reminder> = emptyList(),
) {
    BellaClawTheme {
        Surface {
            LiveBlock(lists, reminders, false, research, isOpen, noEvents, Modifier.padding(vertical = 8.dp))
        }
    }
}

private fun previewSteps(now: Instant): List<ResearchStep> {
    fun step(id: Int, tool: String, detail: String, result: String?, state: ResearchStepState, durationMs: Long?) =
        ResearchStep("s$id", tool, detail, result, state, now.minusSeconds(60L - id), durationMs)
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
    LiveBlockPreview(previewRunning(ResearchPhase.Starting))
}

@Preview
@Composable
private fun SearchingStripPreview() {
    LiveBlockPreview(previewRunning(ResearchPhase.Searching("AI Act enforcement fines 2026")))
}

@Preview(heightDp = 640)
@Composable
private fun OpenCardPreview() {
    LiveBlockPreview(previewRunning(ResearchPhase.Reading("reuters.com"), previewSteps(Instant.now())), isOpen = true)
}

@Preview(heightDp = 640)
@Composable
private fun StoppingCardPreview() {
    LiveBlockPreview(previewRunning(ResearchPhase.Stopping, previewSteps(Instant.now())), isOpen = true)
}

@Preview
@Composable
private fun DonePreview() {
    LiveBlockPreview(ResearchPillState.Done("r1", "EU AI Act fines so far", 400, 9, "42"))
}

@Preview
@Composable
private fun ListAndResearchPreview() {
    val now = Instant.now()
    LiveBlockPreview(
        previewRunning(ResearchPhase.Searching("AI Act enforcement fines 2026")),
        lists = listOf(
            TodoList("l1", "Shopping", now.plusSeconds(3_600), now, listOf(TodoItem("1", "Milk", true), TodoItem("2", "Bread", false))),
        ),
    )
}

@Preview(heightDp = 400)
@Composable
private fun RemindersPreview() {
    val now = Instant.now()
    LiveBlockPreview(
        ResearchPillState.Done("r1", "EU AI Act fines so far", 400, 9, "42"),
        lists = listOf(TodoList("l1", "Packing", null, now, listOf(TodoItem("4", "Charger", false)))),
        reminders = listOf(
            Reminder(1, "b", "Call the dentist", now, false),
            Reminder(2, "b", "Pick up the parcel from the post office before it closes at six", now, false),
        ),
    )
}
