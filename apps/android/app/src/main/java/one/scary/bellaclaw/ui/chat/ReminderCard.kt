package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.ui.components.formatTime
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

private val CardShape = RoundedCornerShape(24.dp)

private val ExpandEasing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
private val CollapseEasing = CubicBezierEasing(0.35f, 0f, 0.45f, 1f)

/**
 * The chat's due [reminders] pinned under the pills: the first one's card, and while [isOpen] a card for each of the
 * others below it. With more than one, "+N" on the first card shows or folds the others with [onToggle]. Each card
 * snoozes its reminder with [onSnooze] and marks it done with [onDone]. The first card stays put; the others end
 * above the screen's bottom [bottomCover] px (the composer and what follows the stack) and scroll within.
 */
@Composable
fun ReminderStack(
    reminders: List<Reminder>,
    isOpen: Boolean,
    onToggle: () -> Unit,
    onSnooze: (Long) -> Unit,
    onDone: (Long) -> Unit,
    bottomCover: () -> Int,
    modifier: Modifier = Modifier,
) {
    val first = reminders.firstOrNull() ?: return
    val slide = with(LocalDensity.current) { SLIDE.roundToPx() }
    Column(modifier = modifier) {
        ReminderCard(
            reminder = first,
            others = reminders.size - 1,
            isOpen = isOpen,
            onToggle = onToggle,
            onSnooze = { onSnooze(first.id) },
            onDone = { onDone(first.id) },
        )
        Column(
            modifier = Modifier
                .layout { measurable, constraints ->
                    // The stack starts below the bars, so the room below the first card reaches the screen's bottom.
                    val room = (constraints.maxHeight - bottomCover() - COVER_GAP.roundToPx()).coerceAtLeast(0)
                    val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = room))
                    layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                }
                .verticalScroll(rememberScrollState()),
        ) {
            reminders.drop(1).forEach { reminder ->
                key(reminder.id) {
                    AnimatedVisibility(
                        visible = isOpen,
                        enter = expandVertically(tween(MOVE_MILLIS, easing = ExpandEasing), expandFrom = Alignment.Top) +
                            fadeIn(tween(FADE_IN_MILLIS, delayMillis = FADE_IN_DELAY_MILLIS, easing = LinearEasing)) +
                            slideInVertically(tween(SLIDE_IN_MILLIS, easing = ExpandEasing)) { -slide },
                        exit = shrinkVertically(tween(MOVE_MILLIS, easing = CollapseEasing), shrinkTowards = Alignment.Top) +
                            fadeOut(tween(FADE_OUT_MILLIS, delayMillis = FADE_OUT_DELAY_MILLIS, easing = LinearEasing)) +
                            slideOutVertically(tween(MOVE_MILLIS, easing = CollapseEasing)) { -slide },
                    ) {
                        ReminderCard(
                            reminder = reminder,
                            others = 0,
                            isOpen = isOpen,
                            onToggle = onToggle,
                            onSnooze = { onSnooze(reminder.id) },
                            onDone = { onDone(reminder.id) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ReminderCard(
    reminder: Reminder,
    others: Int,
    isOpen: Boolean,
    onToggle: () -> Unit,
    onSnooze: () -> Unit,
    onDone: () -> Unit,
) {
    // The design's urgent rose, whatever the wallpaper.
    val colors = BellaClawThemeTokens.staticColors
    Surface(
        shape = CardShape,
        color = colors.tertiaryContainer,
        contentColor = colors.onTertiaryContainer,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (others > 0) {
                    StackToggle(others, isOpen, onToggle)
                } else {
                    Icon(Icons.Outlined.Alarm, contentDescription = null, modifier = Modifier.size(20.dp))
                }
                Text(text = reminder.title, style = MaterialTheme.typography.titleSmall.merge(TitleStyle))
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Button(
                    onClick = onSnooze,
                    colors = ButtonDefaults.buttonColors(containerColor = colors.onTertiaryContainer, contentColor = colors.tertiaryContainer),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                ) {
                    Text(stringResource(R.string.reminder_snooze), style = MaterialTheme.typography.labelLarge)
                }
                FinishButton(reminder.title, onDone)
            }
        }
    }
}

/** "+N" and a chevron that turns over while the stack is open. It takes 28 dp of the row and 48 dp of touch. */
@Composable
private fun StackToggle(others: Int, isOpen: Boolean, onToggle: () -> Unit) {
    val turn by animateFloatAsState(if (isOpen) HALF_TURN else 0f, tween(CHEVRON_MILLIS, easing = ExpandEasing), label = "chevron")
    val label = stringResource(if (isOpen) R.string.reminders_collapse else R.string.reminders_show)
    Box(modifier = Modifier.height(28.dp).wrapContentHeight(unbounded = true)) {
        Surface(
            onClick = onToggle,
            shape = CircleShape,
            color = LocalContentColor.current.copy(alpha = TONAL_ALPHA),
            modifier = Modifier.width(62.dp).height(36.dp).semantics { contentDescription = label },
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally),
            ) {
                Text(stringResource(R.string.reminders_more, others), style = MaterialTheme.typography.titleSmall.merge(TitleStyle))
                Icon(Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.rotate(turn))
            }
        }
    }
}

/** The 48 dp round checkmark that marks the reminder [title] done; its label names the reminder. */
@Composable
private fun FinishButton(title: String, onDone: () -> Unit) {
    Surface(
        onClick = onDone,
        shape = CircleShape,
        color = LocalContentColor.current.copy(alpha = TONAL_ALPHA),
        modifier = Modifier.size(48.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Check, contentDescription = stringResource(R.string.reminder_mark_done, title))
        }
    }
}

/** A snoozed [reminder] at the end of the chat: its title, when it comes again, and its checkmark. */
@Composable
fun SnoozedReminderRow(reminder: Reminder, onDone: (Long) -> Unit, modifier: Modifier = Modifier) {
    Surface(shape = CardShape, color = MaterialTheme.colorScheme.surfaceContainer, modifier = modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(16.dp)) {
            Text(
                text = reminder.title,
                style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    text = stringResource(R.string.reminder_next, formatTime(reminder.nextRunAt)),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp),
                    modifier = Modifier.weight(1f),
                )
                FinishButton(reminder.title) { onDone(reminder.id) }
            }
        }
    }
}

private val TitleStyle = TextStyle(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)

private val SLIDE = 6.dp
private val COVER_GAP = 8.dp
private const val MOVE_MILLIS = 260
private const val SLIDE_IN_MILLIS = 240
private const val FADE_IN_MILLIS = 140
private const val FADE_IN_DELAY_MILLIS = 35
private const val FADE_OUT_MILLIS = 150
private const val FADE_OUT_DELAY_MILLIS = 80
private const val CHEVRON_MILLIS = 220
private const val HALF_TURN = 180f
private const val TONAL_ALPHA = 0.14f
