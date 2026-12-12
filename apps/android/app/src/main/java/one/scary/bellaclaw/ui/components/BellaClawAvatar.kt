package one.scary.bellaclaw.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp

@Composable
fun BellaClawAvatar(size: Dp, modifier: Modifier = Modifier) {
    BotAvatar(Icons.Filled.SmartToy, MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.onPrimary, size, modifier)
}

/** A bot's avatar colour and the colour on it: the bots cycle tertiary, secondary, primary by [position], oldest first. */
@Composable
fun botColors(position: Int): Pair<Color, Color> {
    val colors = MaterialTheme.colorScheme
    val cycle = listOf(
        colors.tertiary to colors.onTertiary,
        colors.secondary to colors.onSecondary,
        colors.primary to colors.onPrimary,
    )
    return cycle[position % cycle.size]
}

/** A bot's round avatar: its [icon] at half the [size] on [color]. */
@Composable
fun BotAvatar(icon: ImageVector, color: Color, contentColor: Color, size: Dp, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .size(size)
            .background(color, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = contentColor,
            modifier = Modifier.size(size * 0.5f),
        )
    }
}
