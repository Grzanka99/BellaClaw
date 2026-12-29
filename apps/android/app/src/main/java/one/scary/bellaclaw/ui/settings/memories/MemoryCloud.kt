package one.scary.bellaclaw.ui.settings.memories

import android.animation.ValueAnimator
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Fact
import one.scary.bellaclaw.model.FactLink

private const val TAP_SLOP_DP = 5f
private val SelectedRing = Stroke(width = 2.4f)

/** The cloud's facts as flat arrays for the drawing loop, with their links as index pairs and the projection buffers. */
private class CloudGeometry(facts: List<Fact>, links: List<FactLink>) {
    val ids = LongArray(facts.size) { facts[it].id }
    val points = FloatArray(facts.size * 3).also { points ->
        facts.forEachIndexed { index, fact ->
            points[index * 3] = fact.x
            points[index * 3 + 1] = fact.y
            points[index * 3 + 2] = fact.z
        }
    }
    val essential = BooleanArray(facts.size) { facts[it].isEssential }
    val projection = CloudProjection(facts.size)
    private val indexOf = ids.withIndex().associate { (index, id) -> id to index }
    val linkFrom = IntArray(links.size) { indexOf.getValue(links[it].source) }
    val linkTo = IntArray(links.size) { indexOf.getValue(links[it].target) }
}

/** The coast running, which a new touch stops. */
private class Coast {
    var job: Job? = null
}

/** The colours the cloud draws with: [dot] (lines too) follows the theme; the essential ones stay the design's. */
class CloudColors(val dot: Color, val essential: Color, val essentialCore: Color)

/**
 * The memory cloud on a canvas: a drag spins it, a pinch zooms it, a release while it moves lets it coast (not with
 * animations off), a tap picks the nearest dot ([onTap] with its id) or none (null). The view lives here, outside
 * composition: a frame only redraws. [onGesture] runs on each spin or zoom. For a screen reader the canvas has its
 * label and actions to open the next or previous fact ([onStep]).
 */
@Composable
fun MemoryCloud(
    facts: List<Fact>,
    links: List<FactLink>,
    selectedId: Long?,
    colors: CloudColors,
    onTap: (Long?) -> Unit,
    onStep: (Int) -> Unit,
    onGesture: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val geometry = remember(facts, links) { CloudGeometry(facts, links) }
    val selected = remember(geometry, selectedId) { geometry.ids.indexOf(selectedId ?: -1L) }
    val camera = remember { CloudCamera() }
    var frame by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val coast = remember { Coast() }
    val tap by rememberUpdatedState(onTap)
    val gesture by rememberUpdatedState(onGesture)
    val label = stringResource(R.string.memories_cloud)
    val next = stringResource(R.string.memories_next)
    val previous = stringResource(R.string.memories_previous)

    Canvas(
        modifier = modifier
            .clipToBounds()
            .semantics {
                contentDescription = label
                customActions = listOf(
                    CustomAccessibilityAction(next) { onStep(1); true },
                    CustomAccessibilityAction(previous) { onStep(-1); true },
                )
            }
            .pointerInput(geometry) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    coast.job?.cancel()
                    camera.stop()
                    var moved = false
                    var span = 0f
                    var lastTime = down.uptimeMillis
                    while (true) {
                        val event = awaitPointerEvent()
                        var first: PointerInputChange? = null
                        var second: PointerInputChange? = null
                        for (change in event.changes) {
                            if (change.pressed) {
                                if (first == null) first = change else if (second == null) second = change
                            }
                        }
                        if (first == null) {
                            break
                        }
                        lastTime = first.uptimeMillis
                        if (second != null) {
                            moved = true
                            val next = (first.position - second.position).getDistance()
                            if (span > 0f) {
                                camera.pinch(next / span)
                                gesture()
                                frame++
                            }
                            span = next
                        } else {
                            span = 0f
                            if (!moved && (first.position - down.position).getDistance() < TAP_SLOP_DP * density) {
                                continue
                            }
                            moved = true
                            val delta = first.position - first.previousPosition
                            camera.drag(delta.x / density, delta.y / density, first.uptimeMillis)
                            gesture()
                            frame++
                        }
                        for (change in event.changes) {
                            if (change.positionChanged()) {
                                change.consume()
                            }
                        }
                    }
                    if (!moved) {
                        val hit = hitTest(geometry.projection, down.position.x / density, down.position.y / density)
                        tap(if (hit == -1) null else geometry.ids[hit])
                    } else if (ValueAnimator.areAnimatorsEnabled() && camera.canCoast(lastTime)) {
                        coast.job = scope.launch {
                            var last = withFrameMillis { it }
                            do {
                                val now = withFrameMillis { it }
                                val moving = camera.coast((now - last).toFloat())
                                last = now
                                frame++
                            } while (moving)
                        }
                    }
                }
            },
    ) {
        // Read so that a gesture or a coast redraws; nothing recomposes.
        frame
        val projection = geometry.projection
        project(geometry.points, geometry.essential, camera, size.width / density, size.height / density, projection)
        scale(density, pivot = Offset.Zero) {
            for (link in geometry.linkFrom.indices) {
                val from = geometry.linkFrom[link]
                val to = geometry.linkTo[link]
                val isLit = from == selected || to == selected
                drawLine(
                    color = colors.dot,
                    start = Offset(projection.x[from], projection.y[from]),
                    end = Offset(projection.x[to], projection.y[to]),
                    strokeWidth = if (isLit) 2f else 1f,
                    alpha = if (isLit) 0.85f else 0.09f + (projection.depth[from] + projection.depth[to]) * 0.16f,
                )
            }
            for (index in projection.order) {
                val centre = Offset(projection.x[index], projection.y[index])
                val radius = projection.radius[index]
                if (geometry.essential[index]) {
                    drawCircle(colors.essential, radius + 4f, centre, alpha = 0.19f)
                    drawCircle(colors.essential, radius, centre)
                    drawCircle(colors.essentialCore, radius * 0.38f, centre)
                } else {
                    drawCircle(colors.dot, radius, centre, alpha = 0.26f + 0.74f * projection.depth[index])
                }
            }
            if (selected != -1) {
                val centre = Offset(projection.x[selected], projection.y[selected])
                val radius = projection.radius[selected]
                val ink = if (geometry.essential[selected]) colors.essential else colors.dot
                drawCircle(ink, radius + 10f, centre, alpha = 0.14f)
                drawCircle(ink, radius + 6f, centre, style = SelectedRing)
                drawCircle(ink, radius, centre)
            }
        }
    }
}
