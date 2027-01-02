package one.scary.bellaclaw.ui.components

import androidx.compose.ui.graphics.Color

/** sRGB component mix, as the design's CSS color-mix does (Compose's lerp mixes in Oklab). */
fun mixSrgb(from: Color, to: Color, fraction: Float): Color = Color(
    red = from.red + (to.red - from.red) * fraction,
    green = from.green + (to.green - from.green) * fraction,
    blue = from.blue + (to.blue - from.blue) * fraction,
    alpha = from.alpha + (to.alpha - from.alpha) * fraction,
)
