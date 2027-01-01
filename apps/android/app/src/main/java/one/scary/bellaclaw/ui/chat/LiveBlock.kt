package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.model.TodoList

class LiveBlockEvents(
    val onOpenList: (String) -> Unit,
    val onDismissList: (TodoList) -> Unit,
    val onToggleReminders: () -> Unit,
    val onSnoozeReminder: (Long) -> Unit,
    val onReminderDone: (Long) -> Unit,
    val onToggleResearch: () -> Unit,
    val onCancelResearch: () -> Unit,
    val onDismissResearch: (String) -> Unit,
    val onOpenAnswer: (String) -> Unit,
)

/**
 * What runs in the chat, under its bar, as one connected group with 3 dp gaps: the due [reminders] across the full
 * width; under them the first of [lists] and the [research] side by side; and the research details unfolding under
 * those while [isResearchOpen]. A missing part gives its room to the others, and the outer corners follow. A part that
 * comes or goes changes size with its gap, and one that goes keeps its content while it closes.
 */
@Composable
fun LiveBlock(
    lists: List<TodoList>,
    reminders: List<Reminder>,
    isRemindersOpen: Boolean,
    research: ResearchTileState?,
    isResearchOpen: Boolean,
    events: LiveBlockEvents,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val list = lists.firstOrNull()
    val running = research as? ResearchTileState.Running
    // What was shown last stays while it leaves.
    val shownReminders = remember { Held(reminders) }.take(reminders.takeIf { it.isNotEmpty() })
    val shownList = remember { Held(list) }.take(list)
    val shownResearch = remember { Held(research) }.take(research)
    val shownRunning = remember { Held(running) }.take(running)
    val hasReminders = reminders.isNotEmpty()
    val hasTiles = list != null || research != null
    val hasDetails = running != null && isResearchOpen
    // The last run shown running, for the research tile's running face while it fades away; its clock stops with it.
    val elapsed = elapsedSeconds(shownRunning?.startedAt, isTicking = running != null)
    // Each part's bottom corners, which clip it while it opens or closes.
    val remindersBottom = corner(if (hasTiles) INNER else OUTER)
    val tilesBottom = corner(if (hasDetails) INNER else OUTER)
    Column(modifier = modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
        Fold(visible = hasReminders, bottom = remindersBottom) {
            val gap by animateDpAsState(if (hasTiles) GAP else 0.dp, motion.defaultSpatialSpec(), label = "reminders gap")
            Column {
                ReminderStack(
                    reminders = shownReminders.orEmpty(),
                    isOpen = isRemindersOpen,
                    isLast = !hasTiles,
                    onToggle = events.onToggleReminders,
                    onSnooze = events.onSnoozeReminder,
                    onDone = events.onReminderDone,
                )
                Spacer(Modifier.height(gap))
            }
        }
        Fold(visible = hasTiles, bottom = tilesBottom) {
            val listShown = animateFloatAsState(if (list != null) 1f else 0f, motion.defaultSpatialSpec(), label = "list tile")
            val researchShown = animateFloatAsState(if (research != null) 1f else 0f, motion.defaultSpatialSpec(), label = "research tile")
            val open = if (hasDetails) INNER else OUTER
            val top = if (hasReminders) INNER else OUTER
            val listShape = RoundedCornerShape(
                topStart = corner(top),
                topEnd = corner(if (research != null) INNER else top),
                bottomEnd = corner(if (research != null) INNER else open),
                bottomStart = corner(open),
            )
            val researchShape = RoundedCornerShape(
                topStart = corner(if (list != null) INNER else top),
                topEnd = corner(top),
                bottomEnd = corner(open),
                bottomStart = corner(if (list != null) INNER else open),
            )
            TileRow(
                first = listShown,
                second = researchShown,
                firstTile = shownList?.let { tile ->
                    { ListTile(tile, lists.size - 1, listShape, { events.onOpenList(tile.id) }, { events.onDismissList(tile) }) }
                },
                secondTile = shownResearch?.let { pill ->
                    {
                        ResearchTile(
                            pill = pill,
                            running = shownRunning,
                            isOpen = isResearchOpen,
                            elapsedSeconds = elapsed,
                            shape = researchShape,
                            onToggle = events.onToggleResearch,
                            onDismiss = events.onDismissResearch,
                            onOpenAnswer = events.onOpenAnswer,
                        )
                    }
                },
            )
        }
        Fold(visible = hasDetails, bottom = OUTER) {
            Column {
                Spacer(Modifier.height(GAP))
                shownRunning?.let { pill ->
                    ResearchDetails(pill, RoundedCornerShape(INNER, INNER, OUTER, OUTER), events.onCancelResearch)
                }
            }
        }
    }
}

/**
 * The two tiles side by side, 3 dp apart, each as wide as its share of [first] and [second] (how much each shows, 0 to
 * 1). Both are as tall as the taller one's content at its shown width, 56 dp at least, so a large font grows them. A tile
 * that comes or goes keeps the width it has when shown and is clipped to its slot.
 */
@Composable
private fun TileRow(first: State<Float>, second: State<Float>, firstTile: (@Composable () -> Unit)?, secondTile: (@Composable () -> Unit)?) {
    // Each tile's width when fully shown, set before the slots measure.
    val natural = remember { IntArray(2) }
    Layout(
        content = {
            TileSlot({ first.value }, { natural[0] }) { firstTile?.invoke() }
            TileSlot({ second.value }, { natural[1] }) { secondTile?.invoke() }
        },
        modifier = Modifier.fillMaxWidth().animateContentSize(MaterialTheme.motionScheme.defaultSpatialSpec()),
    ) { measurables, constraints ->
        val width = constraints.maxWidth
        val a = first.value.coerceIn(0f, 1f)
        val b = second.value.coerceIn(0f, 1f)
        val fullGap = GAP.roundToPx()
        val gap = fullGap * min(a, b)
        val total = a + b
        val firstWidth = if (total == 0f) 0 else ((width - gap) * a / total).roundToInt()
        val secondWidth = if (total == 0f) 0 else (width - gap - firstWidth).roundToInt().coerceAtLeast(0)
        natural[0] = if (b > 0f) (width - fullGap) / 2 else width
        natural[1] = if (a > 0f) (width - fullGap) / 2 else width
        var height = TILE_HEIGHT.roundToPx()
        if (a > 0f) {
            height = max(height, measurables[0].maxIntrinsicHeight(natural[0]))
        }
        if (b > 0f) {
            height = max(height, measurables[1].maxIntrinsicHeight(natural[1]))
        }
        val firstSlot = measurables[0].measure(Constraints.fixed(firstWidth, height))
        val secondSlot = measurables[1].measure(Constraints.fixed(secondWidth, height))
        layout(width, height) {
            firstSlot.placeRelative(0, 0)
            secondSlot.placeRelative(width - secondWidth, 0)
        }
    }
}

/** A tile's slot. While the tile comes or goes ([shown] under 1) it keeps its [natural] width, clipped to the slot. */
@Composable
private fun TileSlot(shown: () -> Float, natural: () -> Int, content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .graphicsLayer {
                clip = shown() < 1f
                alpha = shown().coerceIn(0f, 1f)
            }
            .layout { measurable, constraints ->
                val width = if (shown() < 1f) max(constraints.maxWidth, natural()) else constraints.maxWidth
                val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
                layout(constraints.maxWidth, placeable.height) { placeable.placeRelative(0, 0) }
            },
    ) {
        content()
    }
}

/** A corner that follows [target] with the default spring. */
@Composable
private fun corner(target: Dp): Dp = animateDpAsState(target, MaterialTheme.motionScheme.defaultSpatialSpec(), label = "corner").value

/** The last non-null value given, so a part that goes keeps showing it while it closes. */
private class Held<T>(initial: T?) {
    var value by mutableStateOf(initial)

    @Composable
    fun take(now: T?): T? {
        SideEffect {
            if (now != null) {
                value = now
            }
        }
        return now ?: value
    }
}

/** The live block's corners: round outside, tight between its parts. */
internal val OUTER = 28.dp
internal val INNER = 8.dp

/** The gap between the live block's parts. */
internal val GAP = 3.dp

private val TILE_HEIGHT = 56.dp
