package one.scary.bellaclaw.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.components.accent
import one.scary.bellaclaw.ui.components.color
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.components.outlinedImageVector

/** The twelve icons in rows of six round buttons under their label; the [selected] one is filled, in its accent. */
@Composable
fun BotIconGrid(
    selected: BotIcon,
    enabled: Boolean,
    onSelect: (BotIcon) -> Unit,
    modifier: Modifier = Modifier,
) {
    val pickedColor = selected.accent.color()
    val pickedContentColor = MaterialTheme.colorScheme.surface
    Column(modifier = modifier) {
        Text(
            stringResource(R.string.label_icon),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 8.dp),
        )
        Column(modifier = Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            BotIcon.entries.chunked(6).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { icon ->
                        val isPicked = icon == selected
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .aspectRatio(1f)
                                .clip(CircleShape)
                                .background(if (isPicked) pickedColor else MaterialTheme.colorScheme.surfaceContainerHigh)
                                .selectable(selected = isPicked, enabled = enabled, role = Role.RadioButton, onClick = { onSelect(icon) }),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = if (isPicked) icon.imageVector else icon.outlinedImageVector,
                                contentDescription = null,
                                tint = if (isPicked) pickedContentColor else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}
