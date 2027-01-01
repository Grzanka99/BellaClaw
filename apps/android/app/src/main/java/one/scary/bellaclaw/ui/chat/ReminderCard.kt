package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.ui.components.formatTime
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens
import one.scary.bellaclaw.ui.theme.emph

/**
 * The chat's due [reminders], the live block's first part: the first one's row, and while [isOpen] a row for each of
 * the others below it, 3 dp apart. With more than one, "+N" on the first row shows or folds the others with
 * [onToggle]. Each row snoozes its reminder with [onSnooze] and marks it done with [onDone]. A row that comes or goes
 * changes height with its gap, and one that goes keeps showing while it closes. The group's top corners are round,
 * its bottom ones too when nothing follows ([isLast]).
 */
@Composable
fun ReminderStack(
    reminders: List<Reminder>,
    isOpen: Boolean,
    isLast: Boolean,
    onToggle: () -> Unit,
    onSnooze: (Long) -> Unit,
    onDone: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val bottom by animateDpAsState(if (isLast) OUTER else INNER, motion.defaultSpatialSpec(), label = "reminders bottom")
    val items = rememberLeavingItems(reminders, key = { it.id }, shown = { index, _ -> index == 0 || isOpen })
    val lead = items.firstOrNull { it.isPresent }?.key
    Column(modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(OUTER, OUTER, bottom, bottom))) {
        var shownBefore = false
        items.forEach { item ->
            key(item.key) {
                // A leaving row keeps the look it had, so it closes as it was.
                val look = remember { RowLook() }
                if (item.isPresent) {
                    look.isLead = item.key == lead
                    look.others = if (look.isLead) reminders.size - 1 else 0
                }
                // No gap above the first row showing; the gap changes with the rows, so nothing jumps.
                val gap by animateDpAsState(if (shownBefore) GAP else 0.dp, motion.defaultSpatialSpec(), label = "reminder gap")
                AnimatedVisibility(
                    visibleState = item.visible,
                    enter = expandVertically(motion.defaultSpatialSpec(), expandFrom = Alignment.Top),
                    exit = shrinkVertically(motion.defaultSpatialSpec(), shrinkTowards = Alignment.Top),
                ) {
                    Column {
                        Spacer(Modifier.height(gap))
                        ReminderRow(
                            reminder = item.value,
                            others = look.others,
                            isOpen = isOpen,
                            isLead = look.isLead,
                            onToggle = onToggle,
                            onSnooze = { onSnooze(item.value.id) },
                            onDone = { onDone(item.value.id) },
                        )
                    }
                }
            }
            if (item.visible.targetState) {
                shownBefore = true
            }
        }
    }
}

/**
 * One reminder in rose: its title, "+N" when it leads others, Snooze and the tick in one row; a title too long for
 * that row takes its own line above them.
 */
@Composable
private fun ReminderRow(
    reminder: Reminder,
    others: Int,
    isOpen: Boolean,
    isLead: Boolean,
    onToggle: () -> Unit,
    onSnooze: () -> Unit,
    onDone: () -> Unit,
) {
    // The design's urgent rose, whatever the wallpaper.
    val colors = BellaClawThemeTokens.staticColors
    val motion = MaterialTheme.motionScheme
    val top by animateDpAsState(if (isLead) OUTER else INNER, motion.defaultSpatialSpec(), label = "reminder top")
    Surface(
        shape = RoundedCornerShape(top, top, INNER, INNER),
        color = colors.tertiaryContainer,
        contentColor = colors.onTertiaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        ReminderLayout(
            title = {
                Text(
                    text = reminder.title,
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 19.sp, lineHeight = 24.sp).emph(),
                )
            },
            more = if (others > 0) {
                { StackToggle(others, isOpen, onToggle) }
            } else {
                null
            },
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    SnoozeButton(onSnooze)
                    TickButton(reminder.title, onDone)
                }
            },
        )
    }
}

/**
 * The title, then "+N" and the actions at the end, in one 72 dp row when the title fits on one line beside them;
 * otherwise the title fills its own line and "+N" starts the row below, the actions at its end.
 */
@Composable
private fun ReminderLayout(title: @Composable () -> Unit, more: (@Composable () -> Unit)?, actions: @Composable () -> Unit) {
    Layout(
        content = {
            title()
            actions()
            more?.invoke()
        },
    ) { measurables, constraints ->
        val gap = 8.dp.roundToPx()
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val actions = measurables[1].measure(loose)
        val more = measurables.getOrNull(2)?.measure(loose)
        val moreWidth = more?.let { it.width + gap } ?: 0
        val single = constraints.maxWidth - (20 + 12).dp.roundToPx()
        val room = single - actions.width - moreWidth - gap
        if (measurables[0].maxIntrinsicWidth(constraints.maxHeight) <= room) {
            val title = measurables[0].measure(loose.copy(maxWidth = room))
            val height = maxOf(72.dp.roundToPx(), actions.height + 20.dp.roundToPx(), title.height + 20.dp.roundToPx())
            layout(constraints.maxWidth, height) {
                val start = 20.dp.roundToPx()
                val end = constraints.maxWidth - 12.dp.roundToPx()
                title.placeRelative(start, (height - title.height) / 2)
                actions.placeRelative(end - actions.width, (height - actions.height) / 2)
                more?.placeRelative(end - actions.width - gap - more.width, (height - more.height) / 2)
            }
        } else {
            val start = 18.dp.roundToPx()
            val title = measurables[0].measure(loose.copy(maxWidth = constraints.maxWidth - (18 + 14).dp.roundToPx()))
            val top = 14.dp.roundToPx()
            val actionsTop = top + title.height + gap
            val height = actionsTop + actions.height + 12.dp.roundToPx()
            layout(constraints.maxWidth, height) {
                val end = constraints.maxWidth - 14.dp.roundToPx()
                title.placeRelative(start, top)
                actions.placeRelative(end - actions.width, actionsTop)
                more?.placeRelative(start - 6.dp.roundToPx(), actionsTop + (actions.height - more.height) / 2)
            }
        }
    }
}

/** "+N" and a chevron that turns over while the stack is open; 48 dp of touch. */
@Composable
private fun StackToggle(others: Int, isOpen: Boolean, onToggle: () -> Unit) {
    val turn by animateFloatAsState(if (isOpen) HALF_TURN else 0f, MaterialTheme.motionScheme.defaultSpatialSpec(), label = "chevron")
    val label = stringResource(if (isOpen) R.string.reminders_collapse else R.string.reminders_show)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
        modifier = Modifier
            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable(role = Role.Button, onClick = onToggle)
            .semantics { contentDescription = label }
            .padding(horizontal = 6.dp),
    ) {
        Text(
            stringResource(R.string.reminders_more, others),
            style = MaterialTheme.typography.titleSmall.copy(fontSize = 16.sp, fontWeight = FontWeight(650)),
        )
        Icon(Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.size(18.dp).rotate(turn))
    }
}

/** Snooze: a 48 dp pill in the rose's ink that squares off a little while pressed. */
@Composable
private fun SnoozeButton(onSnooze: () -> Unit) {
    val colors = BellaClawThemeTokens.staticColors
    val press = remember { MutableInteractionSource() }
    Surface(
        onClick = onSnooze,
        shape = pressedShape(press, rest = 24.dp, pressed = 12.dp),
        color = colors.onTertiaryContainer,
        contentColor = colors.tertiaryContainer,
        interactionSource = press,
        modifier = Modifier.height(48.dp),
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 18.dp)) {
            Text(stringResource(R.string.reminder_snooze), style = MaterialTheme.typography.labelLarge.emph())
        }
    }
}

/** The 48 dp tick that marks the reminder [title] done; its label names the reminder. It rounds while pressed. */
@Composable
private fun TickButton(title: String, onDone: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    Surface(
        onClick = onDone,
        shape = pressedShape(press, rest = 16.dp, pressed = 24.dp),
        color = LocalContentColor.current.copy(alpha = TONAL_ALPHA),
        interactionSource = press,
        modifier = Modifier.size(48.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Check, contentDescription = stringResource(R.string.reminder_mark_done, title))
        }
    }
}

/** Corners of [rest] that move to [pressed] with the fast spring while [press] is pressed. */
@Composable
internal fun pressedShape(press: MutableInteractionSource, rest: Dp, pressed: Dp): Shape {
    val isPressed by press.collectIsPressedAsState()
    val corner by animateDpAsState(if (isPressed) pressed else rest, MaterialTheme.motionScheme.fastSpatialSpec(), label = "press")
    return RoundedCornerShape(corner)
}

/** A snoozed [reminder] at the end of the chat: its title, when it comes again, and its tick. */
@Composable
fun SnoozedReminderRow(reminder: Reminder, onDone: (Long) -> Unit, modifier: Modifier = Modifier) {
    Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.surfaceContainer, modifier = modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(16.dp)) {
            Text(
                text = reminder.title,
                style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 24.sp).emph(),
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    text = stringResource(R.string.reminder_next, formatTime(reminder.nextRunAt)),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp),
                    modifier = Modifier.weight(1f),
                )
                CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onSurface) {
                    TickButton(reminder.title) { onDone(reminder.id) }
                }
            }
        }
    }
}

/** The live block's corners: round outside, tight between its parts. */
internal val OUTER = 28.dp
internal val INNER = 8.dp

/** The gap between the live block's parts. */
internal val GAP = 3.dp

private const val HALF_TURN = 180f
private const val TONAL_ALPHA = 0.14f

/** What a reminder row last showed while present: whether it led, and the "+N" it had. */
private class RowLook(var isLead: Boolean = false, var others: Int = 0)
