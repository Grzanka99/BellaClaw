package one.scary.bellaclaw.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first

/** The picked choice is this much wider than the others. */
private const val PICKED_GROWTH = 1.16f

private val GAP = 3.dp

/** How much of a disabled choice shows, as on the web twin. */
internal const val DISABLED_ALPHA = 0.38f

/**
 * Connected buttons for one choice of [options]: 3 dp apart, the outer ends round. The [selected] one turns into a
 * primary pill and grows a little, with the fast spring; a tap on another calls [onSelect]. Choices that do not fit
 * the width keep their own widths and scroll sideways, the picked one in view.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun <T> SegmentedChoice(
    options: List<T>,
    selected: T,
    label: @Composable (T) -> String,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = MaterialTheme.colorScheme
    val scroll = rememberScrollState()
    // Where each choice starts and ends, so the picked one can be scrolled into view.
    val spans = remember(options.size) { mutableStateListOf<IntRange>() }
    val pickedIndex = options.indexOf(selected)
    LaunchedEffect(pickedIndex) {
        val span = snapshotFlow { spans.getOrNull(pickedIndex) }.filterNotNull().first()
        val viewport = scroll.viewportSize
        if (span.first < scroll.value) {
            scroll.animateScrollBy((span.first - scroll.value).toFloat())
        } else if (span.last > scroll.value + viewport) {
            scroll.animateScrollBy((span.last - scroll.value - viewport).toFloat())
        }
    }
    BoxWithConstraints(modifier = modifier.fillMaxWidth()) {
        val room = constraints.maxWidth
        val weights = options.map { option ->
            val weight by animateFloatAsState(
                if (option == selected) PICKED_GROWTH else 1f,
                MaterialTheme.motionScheme.fastSpatialSpec(),
                label = "segment width",
            )
            weight
        }
        Layout(
            modifier = Modifier.horizontalScroll(scroll).selectableGroup(),
            content = {
                options.forEachIndexed { index, option ->
                    val isPicked = option == selected
                    val shapes = when (index) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    }
                    ToggleButton(
                        checked = isPicked,
                        onCheckedChange = { onSelect(option) },
                        enabled = enabled,
                        shapes = shapes,
                        // disabled keeps the pick in sight, faded as a whole
                        colors = ToggleButtonDefaults.colors(
                            containerColor = colors.surfaceContainerHighest,
                            contentColor = colors.onSurface,
                            disabledContainerColor = if (isPicked) colors.primary else colors.surfaceContainerHighest,
                            disabledContentColor = if (isPicked) colors.onPrimary else colors.onSurface,
                            checkedContainerColor = colors.primary,
                            checkedContentColor = colors.onPrimary,
                        ),
                        contentPadding = PaddingValues(horizontal = 10.dp),
                        modifier = Modifier
                            .height(48.dp)
                            .alpha(if (enabled) 1f else DISABLED_ALPHA)
                            .semantics {
                                role = Role.RadioButton
                                this.selected = isPicked
                            },
                    ) {
                        Text(
                            label(option),
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight(550)),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            },
        ) { measurables, constraints ->
            val gap = GAP.roundToPx()
            val natural = measurables.map { it.maxIntrinsicWidth(constraints.maxHeight) }
            val widths = fitWidths(natural, weights, room - gap * (measurables.size - 1)) ?: natural
            val placeables = measurables.mapIndexed { index, measurable ->
                measurable.measure(Constraints.fixed(widths[index], measurable.minIntrinsicHeight(widths[index]).coerceAtLeast(48.dp.roundToPx())))
            }
            val width = placeables.sumOf { it.width } + gap * (placeables.size - 1).coerceAtLeast(0)
            val height = placeables.maxOfOrNull { it.height } ?: 0
            layout(width, height) {
                var x = 0
                val placed = ArrayList<IntRange>(placeables.size)
                placeables.forEach { placeable ->
                    placeable.placeRelative(x, 0)
                    placed += x..(x + placeable.width)
                    x += placeable.width + gap
                }
                if (placed != spans.toList()) {
                    spans.clear()
                    spans.addAll(placed)
                }
            }
        }
    }
}

/**
 * Shares [room] by [weights], none narrower than its [natural] width; null when the natural widths alone do not fit.
 * A choice whose share would be too narrow keeps its natural width and the rest share what is left.
 */
private fun fitWidths(natural: List<Int>, weights: List<Float>, room: Int): List<Int>? {
    if (natural.sum() > room || natural.isEmpty()) {
        return null
    }
    val fixed = BooleanArray(natural.size)
    while (true) {
        val free = room - natural.indices.filter { fixed[it] }.sumOf { natural[it] }
        val weight = natural.indices.filter { !fixed[it] }.sumOf { weights[it].toDouble() }
        var changed = false
        val widths = natural.indices.map { index ->
            if (fixed[index]) {
                natural[index]
            } else {
                val share = (free * weights[index] / weight).toInt()
                if (share < natural[index]) {
                    fixed[index] = true
                    changed = true
                }
                share
            }
        }
        if (!changed) {
            // The last choice takes what rounding left over.
            return widths.mapIndexed { index, width ->
                if (index == widths.lastIndex) {
                    width + room - widths.sum()
                } else {
                    width
                }
            }
        }
    }
}
