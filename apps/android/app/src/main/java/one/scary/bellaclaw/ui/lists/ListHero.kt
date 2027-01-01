package one.scary.bellaclaw.ui.lists

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.ParentDataModifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.unit.sp
import java.time.Instant
import kotlin.math.roundToInt
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.ui.components.formatEndTime
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens
import one.scary.bellaclaw.ui.theme.emph
import one.scary.bellaclaw.ui.theme.loud

/** A new count grows out of a smaller, clear one. */
private const val POP_FROM = 0.6f

private val SEGMENT_GAP = 4.dp

/** Segments narrower than this become one bar. */
private val NARROWEST_SEGMENT = 12.dp

/**
 * The top of a list: its name with "Until…" under it and the big count, a segment per row that fills when its item is
 * ticked, why the last change was not made, and, once finished, when the list disappears.
 */
@Composable
fun ListHero(list: TodoList, rows: List<ShownRow>, error: AccountError?, modifier: Modifier = Modifier) {
    val motion = MaterialTheme.motionScheme
    val finished = list.isFinished
    // The last lines shown, so they stay while they fold away.
    val last = remember { LastLines() }
    if (error != null) {
        last.error = error
    }
    val disappearsAt = list.disappearsAt
    if (finished && disappearsAt != null) {
        last.disappearsAt = disappearsAt
    }
    val errorText = last.error?.text().orEmpty()
    val finishText = last.disappearsAt?.let { stringResource(R.string.list_done_disappears, formatEndTime(it)) }.orEmpty()
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 18.dp),
        ) {
            Column(modifier = Modifier.weight(1f).padding(bottom = 8.dp)) {
                Text(
                    list.name,
                    style = TextStyle(fontSize = 32.sp, lineHeight = 38.sp).emph(),
                    modifier = Modifier.semantics { heading() },
                )
                val endsAt = list.endsAt
                if (endsAt != null && !finished) {
                    Text(
                        stringResource(R.string.list_until, formatEndTime(endsAt)),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Count(list.doneCount, list.items.size)
        }
        Segments(rows, list.doneCount, finished, Modifier.padding(start = 20.dp, end = 20.dp, bottom = 24.dp))
        AnimatedVisibility(
            visible = error != null,
            enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
            exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
        ) {
            Text(
                errorText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 14.dp),
            )
        }
        AnimatedVisibility(
            visible = finished,
            enter = expandVertically(motion.defaultSpatialSpec(), expandFrom = Alignment.Top) + fadeIn(motion.defaultEffectsSpec()),
            exit = shrinkVertically(motion.defaultSpatialSpec(), shrinkTowards = Alignment.Top) + fadeOut(motion.defaultEffectsSpec()),
        ) {
            val extra = BellaClawThemeTokens.extraColors
            Text(
                finishText,
                style = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight(550)),
                color = extra.onDoneContainer,
                modifier = Modifier
                    .padding(start = 12.dp, end = 12.dp, bottom = 14.dp)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(extra.doneContainer)
                    .padding(horizontal = 18.dp, vertical = 12.dp),
            )
        }
    }
}

private class LastLines {
    var error: AccountError? = null
    var disappearsAt: Instant? = null
}

/** "2/6": the ticked items large in the primary colour, the total smaller; a new count pops in. */
@Composable
private fun Count(done: Int, total: Int) {
    val motion = MaterialTheme.motionScheme
    val pop = remember { Animatable(1f) }
    val popSpec = motion.defaultSpatialSpec<Float>()
    var last by remember { mutableIntStateOf(done) }
    LaunchedEffect(done) {
        if (done != last) {
            last = done
            pop.snapTo(POP_FROM)
            pop.animateTo(1f, popSpec)
        }
    }
    val description = stringResource(R.string.list_progress, done, total)
    Row(
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.clearAndSetSemantics { contentDescription = description },
    ) {
        Text(
            done.toString(),
            style = TextStyle(fontSize = 84.sp, lineHeight = 76.sp, letterSpacing = (-0.05).em).loud(),
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier
                .alignByBaseline()
                .graphicsLayer {
                    scaleX = pop.value
                    scaleY = pop.value
                    alpha = ((pop.value - POP_FROM) / (1f - POP_FROM)).coerceIn(0f, 1f)
                },
        )
        Text(
            "/$total",
            style = TextStyle(fontSize = 36.sp, lineHeight = 40.sp, letterSpacing = (-0.02).em).loud(),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.alignByBaseline(),
        )
    }
}

/** A segment's share of the width, read while laying out, so it moves without recomposing. */
private class SegmentWeight(val weight: () -> Float) : ParentDataModifier {
    override fun Density.modifyParentData(parentData: Any?) = this@SegmentWeight
}

/**
 * A segment per row, 4 dp apart; the first [doneCount] fill and grow tall. A segment opens and closes with its row,
 * the gap next to it along. When segments would be too narrow to read, they join into one bar.
 */
@Composable
private fun Segments(rows: List<ShownRow>, doneCount: Int, finished: Boolean, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val on by animateColorAsState(
        if (finished) BellaClawThemeTokens.extraColors.onDoneContainer else colors.primary,
        motion.defaultEffectsSpec(),
        label = "segment",
    )
    val off = colors.surfaceContainerHighest
    val live = rows.count { !it.isLeaving }
    BoxWithConstraints(modifier = modifier.fillMaxWidth().height(20.dp)) {
        val isBar = NARROWEST_SEGMENT * live + SEGMENT_GAP * (live - 1) > maxWidth
        var liveIndex = 0
        Layout(
            modifier = if (isBar) Modifier.fillMaxSize().clip(RoundedCornerShape(10.dp)) else Modifier.fillMaxSize(),
            content = {
                rows.forEach { row ->
                    val isOn = !row.isLeaving && liveIndex < doneCount
                    if (!row.isLeaving) {
                        liveIndex++
                    }
                    key(row.key) {
                        Segment(row, isOn, isBar, on, off)
                    }
                }
            },
        ) { measurables, constraints ->
            segmentsLayout(measurables, constraints, if (isBar) 0f else SEGMENT_GAP.toPx())
        }
    }
}

/** Lays the segments out by their weights; the gap before one goes with it, and with the ones before it when they all go. */
private fun MeasureScope.segmentsLayout(measurables: List<Measurable>, constraints: Constraints, gap: Float): MeasureResult {
    val width = constraints.maxWidth
    val weights = measurables.map { (it.parentData as SegmentWeight).weight().coerceAtLeast(0f) }
    var before = 0f
    val gaps = weights.map { weight ->
        val share = gap * minOf(weight, before.coerceAtMost(1f))
        before += weight
        share
    }
    val room = (width - gaps.sum()).coerceAtLeast(0f)
    val total = weights.sum().coerceAtLeast(1f)
    // Edges rounded from where they fall, so joined segments meet without a seam.
    var x = 0f
    val edges = weights.mapIndexed { index, weight ->
        x += gaps[index]
        val start = x.roundToInt()
        x += room * weight / total
        start to x.roundToInt()
    }
    val placeables = measurables.mapIndexed { index, measurable ->
        val (start, end) = edges[index]
        measurable.measure(Constraints.fixed(end - start, constraints.maxHeight))
    }
    return layout(width, constraints.maxHeight) {
        placeables.forEachIndexed { index, placeable ->
            placeable.place(edges[index].first, 0)
        }
    }
}

@Composable
private fun Segment(row: ShownRow, isOn: Boolean, isBar: Boolean, on: Color, off: Color) {
    val motion = MaterialTheme.motionScheme
    val weight = remember { Animatable(if (row.isNew) 0f else 1f) }
    val weightSpec = motion.defaultSpatialSpec<Float>()
    LaunchedEffect(row.isLeaving) {
        weight.animateTo(if (row.isLeaving) 0f else 1f, weightSpec)
    }
    val fill by animateFloatAsState(if (isOn) 1f else 0f, motion.fastSpatialSpec(), label = "segment fill")
    val color by animateColorAsState(if (isOn) on else off, motion.defaultEffectsSpec(), label = "segment colour")
    Box(
        modifier = Modifier
            .then(SegmentWeight { weight.value })
            .fillMaxHeight()
            .drawBehind {
                val height = lerp(8.dp, 20.dp, fill).toPx().coerceAtLeast(0f)
                // Joined into a bar, the segments are square and the bar is round.
                val radius = if (isBar) 0f else 10.dp.toPx()
                drawRoundRect(
                    color,
                    topLeft = Offset(0f, (size.height - height) / 2),
                    size = Size(size.width, height),
                    cornerRadius = CornerRadius(radius, radius),
                )
            },
    )
}
