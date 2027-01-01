package one.scary.bellaclaw.ui.settings.memories

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import java.time.ZoneId
import kotlinx.coroutines.launch
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Fact
import one.scary.bellaclaw.ui.components.formatDate

private val SheetShape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)
private val FactStyle = TextStyle(fontSize = 20.sp, lineHeight = 28.sp)
private val RiseEasing = CubicBezierEasing(0f, 0f, 0.58f, 1f)
private const val RISE_MS = 380
private const val RISE_PEAK = 0.7f
private val RiseOvershoot = 7.dp
private val CloseDistance = 40.dp

/**
 * The open fact over the bottom of the cloud: when it was learned, its whole text (scrolling when long) and Forget,
 * which a spinner replaces while the forget runs. No scrim: the cloud stays usable above it. It rises in when a fact
 * opens; a drag down past [CloseDistance] closes it ([onClose]), from anywhere on it, from the text once that is
 * scrolled to its top.
 */
@Composable
fun FactSheet(
    fact: Fact,
    isForgetting: Boolean,
    isForgetFailed: Boolean,
    colors: CloudColors,
    maxHeight: Dp,
    onForget: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    val closeAt = with(density) { CloseDistance.toPx() }
    val overshoot = with(density) { RiseOvershoot.toPx() }
    val close by rememberUpdatedState(onClose)
    val canDrag by rememberUpdatedState(!isForgetting)
    var drag by remember { mutableFloatStateOf(0f) }
    val rise = remember(fact.id) { Animatable(0f) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(fact.id) {
        drag = 0f
        rise.animateTo(1f, tween(RISE_MS, easing = RiseEasing))
    }
    val release = {
        if (drag > closeAt) {
            close()
        } else {
            scope.launch { animate(drag, 0f) { value, _ -> drag = value } }
        }
    }
    val pull = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (drag > 0f && available.y < 0f) {
                    val used = maxOf(available.y, -drag)
                    drag += used
                    return Offset(0f, used)
                }
                return Offset.Zero
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (canDrag && source == NestedScrollSource.UserInput && available.y > 0f) {
                    drag += available.y
                    return Offset(0f, available.y)
                }
                return Offset.Zero
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (drag > 0f) {
                    release()
                    return available
                }
                return Velocity.Zero
            }
        }
    }
    Surface(
        shape = SheetShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        shadowElevation = 6.dp,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(max = maxHeight)
            .graphicsLayer {
                val progress = rise.value
                translationY = drag + if (progress < RISE_PEAK) {
                    lerp(size.height, -overshoot, progress / RISE_PEAK)
                } else {
                    lerp(-overshoot, 0f, (progress - RISE_PEAK) / (1 - RISE_PEAK))
                }
                alpha = minOf(1f, progress / RISE_PEAK)
            }
            .nestedScroll(pull)
            .draggable(
                state = rememberDraggableState { delta -> drag = maxOf(0f, drag + delta) },
                orientation = Orientation.Vertical,
                enabled = !isForgetting,
                onDragStopped = { release() },
            ),
    ) {
        Column(modifier = Modifier.navigationBarsPadding().padding(start = 24.dp, end = 24.dp, top = 16.dp, bottom = 20.dp)) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .padding(bottom = 4.dp)
                    .size(width = 32.dp, height = 4.dp)
                    .background(MaterialTheme.colorScheme.outline, RoundedCornerShape(3.dp)),
            )
            Column(
                modifier = Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(remember(fact.id) { ScrollState(0) })
                    .semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    FactMark(fact.isEssential, colors)
                    Text(
                        stringResource(R.string.memories_learned, formatDate(fact.learnedAt.atZone(ZoneId.systemDefault()).toLocalDate())),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(fact.text, style = MaterialTheme.typography.bodyLarge.merge(FactStyle), modifier = Modifier.padding(top = 6.dp, bottom = 18.dp))
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                modifier = Modifier.heightIn(min = 44.dp),
            ) {
                if (isForgetting) {
                    val forgetting = stringResource(R.string.memories_forgetting)
                    CircularProgressIndicator(
                        strokeWidth = 2.dp,
                        modifier = Modifier.padding(start = 16.dp).size(20.dp).semantics { contentDescription = forgetting },
                    )
                } else {
                    ForgetButton(onForget)
                }
                if (isForgetFailed) {
                    Text(
                        stringResource(R.string.memories_forget_failed),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        }
    }
}

/** The dot before the date: the theme's for a fact, the design's rose with its ring for an essential one. */
@Composable
private fun FactMark(isEssential: Boolean, colors: CloudColors) {
    Canvas(modifier = Modifier.size(10.dp)) {
        if (isEssential) {
            drawCircle(colors.essentialCore, radius = 8.dp.toPx())
            drawCircle(colors.essential)
        } else {
            drawCircle(colors.dot)
        }
    }
}

@Composable
private fun ForgetButton(onClick: () -> Unit) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = MaterialTheme.colorScheme.error,
        ),
        contentPadding = PaddingValues(horizontal = 17.dp),
        modifier = Modifier.height(44.dp),
    ) {
        Icon(Icons.Outlined.Delete, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text(stringResource(R.string.memories_forget), style = MaterialTheme.typography.labelLarge)
    }
}
