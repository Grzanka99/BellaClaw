package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.ui.components.formatEndTime
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens
import one.scary.bellaclaw.ui.theme.emph

/**
 * The account's first [list] as a tile of the live block: a progress ring with the count, the name, its end or, once
 * finished, "Done" and when it disappears, and "+N" for the [others]. Green once every item is ticked; then a swipe
 * either way dismisses it ([onDismiss]). A tap opens it ([onOpen]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ListTile(list: TodoList, others: Int, shape: CornerBasedShape, onOpen: () -> Unit, onDismiss: () -> Unit) {
    key(list.id, list.isFinished) {
        val swipe = rememberSwipeToDismissBoxState()
        SwipeToDismissBox(
            state = swipe,
            backgroundContent = {},
            gesturesEnabled = list.isFinished,
            onDismiss = { onDismiss() },
        ) {
            TileContent(list, others, shape, onOpen)
        }
    }
}

@Composable
private fun TileContent(list: TodoList, others: Int, shape: CornerBasedShape, onOpen: () -> Unit) {
    val extra = BellaClawThemeTokens.extraColors
    val colors = MaterialTheme.colorScheme
    val effects = MaterialTheme.motionScheme.defaultEffectsSpec<Color>()
    val finished = list.isFinished
    val container by animateColorAsState(if (finished) extra.doneContainer else colors.primaryContainer, effects, label = "list tile")
    val content by animateColorAsState(if (finished) extra.onDoneContainer else colors.onPrimaryContainer, effects, label = "list tile text")
    val ring by animateColorAsState(if (finished) extra.onDoneContainer else colors.primary, effects, label = "list ring")
    val progress = stringResource(R.string.list_progress, list.doneCount, list.items.size)
    Surface(
        onClick = onOpen,
        shape = shape,
        color = container,
        contentColor = content,
        modifier = Modifier
            .fillMaxSize()
            .screenOrigin(OpenedFrom.LIST, shape, container, onOpen)
            .semantics { contentDescription = "${list.name}, $progress" },
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(start = 8.dp, end = 16.dp, top = 6.dp, bottom = 6.dp),
        ) {
            ProgressRing(list.doneCount, list.items.size, ring, container)
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = list.name,
                    style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, lineHeight = 20.sp).emph(),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                tileSubtitle(list)?.let { subtitle ->
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                        color = content.copy(alpha = SUBTITLE_ALPHA),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (others > 0) {
                Text(
                    text = stringResource(R.string.list_more, others),
                    style = MaterialTheme.typography.labelLarge.copy(fontSize = 13.sp, fontWeight = FontWeight(650)),
                )
            }
        }
    }
}

/** A 42 dp ring filled by the ticked share, the count inside. */
@Composable
private fun ProgressRing(done: Int, total: Int, color: Color, background: Color) {
    val share by animateFloatAsState(
        if (total == 0) 0f else done.toFloat() / total,
        MaterialTheme.motionScheme.defaultSpatialSpec(),
        label = "list progress",
    )
    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(42.dp)) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val stroke = size.minDimension * RING_STROKE
            val radius = (size.minDimension - stroke) / 2
            drawCircle(background, radius = size.minDimension / 2)
            drawCircle(color.copy(alpha = TRACK_ALPHA), radius = radius, style = Stroke(stroke))
            drawArc(
                color = color,
                startAngle = -90f,
                sweepAngle = 360f * share.coerceIn(0f, 1f),
                useCenter = false,
                topLeft = androidx.compose.ui.geometry.Offset(stroke / 2, stroke / 2),
                size = androidx.compose.ui.geometry.Size(size.width - stroke, size.height - stroke),
                style = Stroke(stroke),
            )
        }
        Text(
            text = stringResource(R.string.list_count, done, total),
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
        )
    }
}

/** "Until today 20:00"; once finished, "Done" and when it disappears. Null for an open list that never ends. */
@Composable
private fun tileSubtitle(list: TodoList): String? {
    val disappearsAt = list.disappearsAt
    if (list.isFinished && disappearsAt != null) {
        return stringResource(R.string.list_done_disappears, formatEndTime(disappearsAt))
    }
    return list.endsAt?.let { stringResource(R.string.list_until, formatEndTime(it)) }
}

private const val RING_STROKE = 0.09f
private const val TRACK_ALPHA = 0.22f
private const val SUBTITLE_ALPHA = 0.8f
