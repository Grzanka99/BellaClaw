package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Article
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.StopCircle
import androidx.compose.material.icons.outlined.TravelExplore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import java.time.Duration
import java.time.Instant
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import one.scary.bellaclaw.R

// The research pill's head: its ring, phase line and meta, and the moves its parts reveal by.

/** Elapsed time and sources read, as on the strip: "2:14 · 7" and a page. */
@Composable
internal fun RunningMeta(elapsedSeconds: Long, sources: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = stringResource(R.string.research_meta, formatElapsed(elapsedSeconds), sources),
            style = MaterialTheme.typography.bodySmall.merge(Tabular),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
        Icon(
            Icons.AutoMirrored.Outlined.Article,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 2.dp).size(14.dp),
        )
    }
}

/** The total time, bold, and the sources read: "6:40 · 9 sources". */
@Composable
internal fun DoneMeta(done: ResearchPillState.Done) {
    val time = formatElapsed(done.seconds)
    val sources = pluralStringResource(R.plurals.research_sources, done.sources, done.sources)
    Text(
        text = buildAnnotatedString {
            withStyle(MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold).toSpanStyle()) {
                append(time)
            }
            append(stringResource(R.string.research_separator))
            append(sources)
        },
        style = MaterialTheme.typography.bodySmall.merge(Tabular),
        maxLines = 1,
    )
}

/** The phase line: the phase in [weight] and what it works on; once [done], that the answer is posted. */
@Composable
internal fun phaseLine(phase: ResearchPhase?, done: ResearchPillState.Done?, weight: FontWeight): AnnotatedString {
    if (done != null) {
        return AnnotatedString(stringResource(R.string.research_answer_posted))
    }
    val word = when (phase) {
        is ResearchPhase.Searching -> stringResource(R.string.research_searching)
        is ResearchPhase.Reading -> stringResource(R.string.research_reading)
        is ResearchPhase.Tool -> phase.label
        ResearchPhase.Writing -> stringResource(R.string.research_writing)
        ResearchPhase.Stopping -> stringResource(R.string.research_stopping)
        ResearchPhase.Starting, null -> stringResource(R.string.research_starting)
    }
    val detail = when (phase) {
        is ResearchPhase.Searching -> query(phase.query)
        is ResearchPhase.Reading -> AnnotatedString(phase.site)
        ResearchPhase.Writing -> AnnotatedString(stringResource(R.string.research_the_answer))
        else -> null
    }
    return buildAnnotatedString {
        withStyle(SpanStyle(fontWeight = weight)) {
            append(word)
        }
        if (detail != null) {
            append(" ")
            append(detail)
        }
    }
}

/** The icon at the ring's centre: what the research does now. */
internal fun phaseIcon(phase: ResearchPhase?): ImageVector = when (phase) {
    is ResearchPhase.Searching -> Icons.Outlined.Search
    is ResearchPhase.Reading -> Icons.AutoMirrored.Outlined.Article
    is ResearchPhase.Tool -> toolIcon(phase.tool)
    ResearchPhase.Writing -> Icons.Outlined.EditNote
    ResearchPhase.Stopping -> Icons.Outlined.StopCircle
    ResearchPhase.Starting, null -> Icons.Outlined.TravelExplore
}

/** A ring with a turning arc; [still], a grey ring that does not turn. Its stroke keeps to its size. */
@Composable
internal fun ResearchArc(still: Boolean, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val spin by rememberInfiniteTransition(label = "spin").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(SPIN_MILLIS, easing = LinearEasing)),
        label = "spin",
    )
    val track = if (still) colors.onSurfaceVariant.copy(alpha = STILL_ALPHA) else colors.primary.copy(alpha = TRACK_ALPHA)
    Canvas(modifier = modifier.graphicsLayer { rotationZ = if (still) 0f else spin }) {
        val stroke = size.minDimension * RING_STROKE
        val inset = stroke / 2
        val arcSize = Size(size.width - stroke, size.height - stroke)
        drawCircle(track, radius = (size.minDimension - stroke) / 2, style = Stroke(stroke))
        if (!still) {
            drawArc(colors.primary, -90f, 360f * ARC_SWEEP, useCenter = false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(stroke))
        }
    }
}

/** The seconds since [startedAt], ticking every second; 0 without a start. */
@Composable
internal fun elapsedSeconds(startedAt: Instant?): Long {
    val now by produceState(Instant.now(), startedAt) {
        while (startedAt != null) {
            value = Instant.now()
            delay(1_000 - Duration.between(startedAt, value).toMillis().mod(1_000L))
        }
    }
    if (startedAt == null) {
        return 0
    }
    return Duration.between(startedAt, now).seconds.coerceAtLeast(0)
}

/** Shows [fraction] of the content's height from the top, clipping the rest. */
internal fun Modifier.revealHeight(fraction: () -> Float): Modifier = clipToBounds().layout { measurable, constraints ->
    val placeable = measurable.measure(constraints.copy(minHeight = 0))
    layout(placeable.width, (placeable.height * fraction()).roundToInt()) { placeable.place(0, 0) }
}

/** Shows [fraction] of the content's width from the start, clipping the rest. */
internal fun Modifier.revealWidth(fraction: () -> Float): Modifier = clipToBounds().layout { measurable, constraints ->
    val placeable = measurable.measure(constraints.copy(minWidth = 0))
    layout((placeable.width * fraction()).roundToInt(), placeable.height) { placeable.placeRelative(0, 0) }
}

private const val SPIN_MILLIS = 1_100
private const val ARC_SWEEP = 0.28f
private const val RING_STROKE = 0.115f
private const val TRACK_ALPHA = 0.18f
private const val STILL_ALPHA = 0.35f
