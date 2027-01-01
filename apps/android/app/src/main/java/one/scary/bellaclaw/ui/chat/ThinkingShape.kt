@file:OptIn(ExperimentalMaterial3ExpressiveApi::class)

package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp

/** Bella's gem and the three shapes it morphs through while she thinks. */
private val ThinkingPolygons = listOf(MaterialShapes.Gem, MaterialShapes.SoftBurst, MaterialShapes.Cookie4Sided, MaterialShapes.Pentagon)

/** [LoadingIndicator] draws its shape at this share of its box. */
private const val INDICATOR_SHARE = 38f / 48f

/**
 * Bella thinking: the gem, [size] across, morphing through the design's shapes and turning. [still], the gem stands
 * still, as research that stops. The motion runs only while this is composed, so only on screen in a list.
 */
@Composable
fun ThinkingShape(size: Dp, modifier: Modifier = Modifier, still: Boolean = false, color: Color = MaterialTheme.colorScheme.primary) {
    Box(contentAlignment = Alignment.Center, modifier = modifier.size(size)) {
        if (still) {
            Box(Modifier.size(size).clip(MaterialShapes.Gem.toShape()).background(color))
        } else {
            LoadingIndicator(color = color, polygons = ThinkingPolygons, modifier = Modifier.requiredSize(size / INDICATOR_SHARE))
        }
    }
}
