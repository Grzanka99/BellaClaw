package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ActivityStep
import one.scary.bellaclaw.ui.components.formatTime

private val IconCircle = 36.dp
private val RowGap = 12.dp

/**
 * A reply's activity in one card, folded until tapped. While [isLive] its header shows Bella's thinking gem and its
 * [rows] come as they happen; done, the header shows the step count and [seconds]. [onResize] follows a tapped open or
 * close, as in [FoldingCard].
 */
@Composable
fun ActivityCard(
    rows: List<ActivityRow>,
    seconds: Long,
    isLive: Boolean,
    sentAt: Instant?,
    onResize: (Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    FoldingCard(
        open = rows.isNotEmpty() && expanded,
        rowCount = rows.size,
        clickable = true,
        onClick = { expanded = !expanded },
        onResize = onResize,
        modifier = modifier,
        color = Color.Transparent,
        header = {
            val motion = MaterialTheme.motionScheme
            AnimatedContent(
                targetState = isLive,
                transitionSpec = { fadeIn(motion.defaultEffectsSpec()) togetherWith fadeOut(motion.fastEffectsSpec()) },
                contentAlignment = Alignment.CenterStart,
                label = "header",
            ) { live ->
                Row(
                    modifier = Modifier.heightIn(min = 48.dp).padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(if (live) 12.dp else 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (live) {
                        // Bella's gem thinks while the reply is on its way; the steps so far open under it.
                        ThinkingShape(size = 40.dp)
                        Text(
                            text = stringResource(R.string.activity_thinking),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        FoldChevron(expanded, stringResource(if (expanded) R.string.activity_hide else R.string.activity_show))
                    } else {
                        Icon(
                            Icons.Filled.AutoAwesome,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(18.dp),
                        )
                        val steps = rows.count { it is ActivityRow.Step }
                        val summary = pluralStringResource(R.plurals.activity_summary, steps, steps, seconds)
                        Text(
                            text = summary + (sentAt?.let { " · ${formatTime(it)}" } ?: ""),
                            style = MaterialTheme.typography.labelMedium.copy(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        },
        body = { shown -> ActivityRows(rows, isLive, shown) },
    )
}

/**
 * [rows] oldest first: steps running or done, and the pauses between them. Each row shows by its [shown]
 * fraction, rising into place; a row that comes while [isLive] also grows in.
 */
@Composable
private fun ActivityRows(rows: List<ActivityRow>, isLive: Boolean, shown: (Int) -> Float) {
    val line = MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)
    Column(
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp, bottom = 8.dp)
            .drawBehind { drawRect(line, size = Size(2.dp.toPx(), size.height)) }
            .padding(start = 14.dp, top = 4.dp, bottom = 4.dp),
        verticalArrangement = Arrangement.spacedBy(RowGap),
    ) {
        rows.forEachIndexed { index, row ->
            // A step keeps its key when it ends; the rows only grow at the end.
            val rowKey: Any = when (row) {
                is ActivityRow.Step -> row.step.startedAt to row.step.tool
                is ActivityRow.Thought -> "thought-$index"
                ActivityRow.Thinking -> "thinking"
            }
            key(rowKey) {
                val visible = remember { MutableTransitionState(!isLive) }.apply { targetState = true }
                AnimatedVisibility(
                    visibleState = visible,
                    enter = expandVertically(expandFrom = Alignment.Top) + fadeIn(),
                    modifier = Modifier.foldingRow { shown(index) },
                ) {
                    when (row) {
                        is ActivityRow.Step -> StepRow(row.step)
                        is ActivityRow.Thought -> Text(
                            text = stringResource(R.string.activity_thought, row.seconds),
                            style = MaterialTheme.typography.bodySmall,
                        )
                        ActivityRow.Thinking -> Row(horizontalArrangement = Arrangement.spacedBy(RowGap), verticalAlignment = Alignment.CenterVertically) {
                            StepIcon { Spinner() }
                            Text(
                                text = stringResource(R.string.activity_thinking),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepRow(step: ActivityStep) {
    val duration = step.durationMs
    Row(horizontalArrangement = Arrangement.spacedBy(RowGap), verticalAlignment = Alignment.CenterVertically) {
        if (duration == null) {
            StepIcon { Spinner() }
        } else if (step.failed) {
            StepIcon {
                Icon(
                    Icons.Outlined.ErrorOutline,
                    contentDescription = stringResource(R.string.activity_failed),
                    tint = MaterialTheme.colorScheme.error,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(text = step.label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurface)
            if (step.detail.isNotEmpty()) {
                Text(text = step.detail, style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (duration != null) {
            Text(text = stringResource(R.string.activity_duration, duration / 1000f), style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** A row's icon in a tinted circle. */
@Composable
private fun StepIcon(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier.size(IconCircle).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}

/** Something in progress. */
@Composable
private fun Spinner() {
    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
}
