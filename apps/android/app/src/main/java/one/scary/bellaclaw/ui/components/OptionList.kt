package one.scary.bellaclaw.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private val OUTER = 20.dp
private val INNER = 8.dp

/**
 * A list of [options], 3 dp apart, the group's outer corners round. The [selected] one turns into a primary pill with a
 * tick, with the fast spring; a tap on another calls [onSelect]. The caller bounds its height to scroll it.
 */
@Composable
fun <T> OptionList(
    options: List<T>,
    selected: T?,
    label: @Composable (T) -> String,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Column(
        modifier = modifier.fillMaxWidth().selectableGroup(),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        options.forEachIndexed { index, option ->
            Option(
                text = label(option),
                isPicked = option == selected,
                isFirst = index == 0,
                isLast = index == options.lastIndex,
                enabled = enabled,
                onClick = { onSelect(option) },
            )
        }
    }
}

@Composable
private fun Option(text: String, isPicked: Boolean, isFirst: Boolean, isLast: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val top by animateDpAsState(
        when {
            isPicked -> 25.dp
            isFirst -> OUTER
            else -> INNER
        },
        motion.fastSpatialSpec(),
        label = "option top corners",
    )
    val bottom by animateDpAsState(
        when {
            isPicked -> 25.dp
            isLast -> OUTER
            else -> INNER
        },
        motion.fastSpatialSpec(),
        label = "option bottom corners",
    )
    val container by animateColorAsState(
        if (isPicked) colors.primary else colors.surfaceContainerHighest,
        motion.defaultEffectsSpec(),
        label = "option",
    )
    val content by animateColorAsState(
        if (isPicked) colors.onPrimary else colors.onSurface,
        motion.defaultEffectsSpec(),
        label = "option text",
    )
    val tick by animateFloatAsState(if (isPicked) 1f else 0f, motion.defaultEffectsSpec(), label = "option tick")
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 50.dp)
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .clip(RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom))
            .background(container)
            .selectable(selected = isPicked, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium),
            color = content,
            modifier = Modifier.weight(1f),
        )
        Icon(Icons.Filled.Check, contentDescription = null, tint = content, modifier = Modifier.alpha(tick))
    }
}
