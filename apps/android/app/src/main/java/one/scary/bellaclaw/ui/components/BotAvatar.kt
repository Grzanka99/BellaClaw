@file:OptIn(ExperimentalMaterial3ExpressiveApi::class)

package one.scary.bellaclaw.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toPath
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.graphics.shapes.Morph
import androidx.graphics.shapes.RoundedPolygon
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

/** A bot's accent, which follows its icon. */
enum class BotAccent { AMBER, LAKE, IRIS, PRIMARY }

val BotIcon.accent: BotAccent
    get() = when (this) {
        BotIcon.BAKERY_DINING, BotIcon.SAVINGS, BotIcon.LIGHTBULB -> BotAccent.AMBER
        BotIcon.LOCAL_FLORIST, BotIcon.FITNESS_CENTER, BotIcon.FLIGHT, BotIcon.SCIENCE -> BotAccent.LAKE
        BotIcon.SELL, BotIcon.SCHOOL, BotIcon.CODE -> BotAccent.IRIS
        BotIcon.PETS, BotIcon.MUSIC_NOTE -> BotAccent.PRIMARY
    }

/** A bot's silhouette, a Material shape per icon. Bella's gem is hers alone. */
val BotIcon.shape: RoundedPolygon
    get() = when (this) {
        BotIcon.BAKERY_DINING -> MaterialShapes.Cookie9Sided
        BotIcon.SELL -> MaterialShapes.SoftBurst
        BotIcon.FITNESS_CENTER -> MaterialShapes.Slanted
        BotIcon.SAVINGS -> MaterialShapes.Cookie6Sided
        BotIcon.SCHOOL -> MaterialShapes.Pentagon
        BotIcon.PETS -> MaterialShapes.Clover4Leaf
        BotIcon.MUSIC_NOTE -> MaterialShapes.Cookie4Sided
        BotIcon.LIGHTBULB -> MaterialShapes.Sunny
        BotIcon.CODE -> MaterialShapes.Square
        BotIcon.FLIGHT -> MaterialShapes.ClamShell
        BotIcon.SCIENCE -> MaterialShapes.Arch
        BotIcon.LOCAL_FLORIST -> MaterialShapes.Flower
    }

@Composable
@ReadOnlyComposable
fun BotAccent.color(): Color {
    val accents = BellaClawThemeTokens.accentColors
    return when (this) {
        BotAccent.AMBER -> accents.amber
        BotAccent.LAKE -> accents.lake
        BotAccent.IRIS -> accents.iris
        BotAccent.PRIMARY -> MaterialTheme.colorScheme.primary
    }
}

/** BellaClaw's avatar: the gem with her icon, in primary. [tint] as on [BotAvatar]. */
@Composable
fun BellaClawAvatar(size: Dp, modifier: Modifier = Modifier, filled: Boolean = true, tint: Color? = null) {
    ShapeAvatar(MaterialShapes.Gem, Icons.Filled.SmartToy, MaterialTheme.colorScheme.primary, filled, tint, size, modifier)
}

/**
 * A bot's avatar: its [icon]'s shape and accent. [filled] fills the shape with the accent, as for an unread chat;
 * otherwise it is [tint], by default the accent's tint over the surface, with the icon in the accent. The caller says
 * "unread" to screen readers. A new icon morphs the shape into its own and pops in.
 */
@Composable
fun BotAvatar(icon: BotIcon, size: Dp, modifier: Modifier = Modifier, filled: Boolean = true, tint: Color? = null) {
    ShapeAvatar(icon.shape, icon.imageVector, icon.accent.color(), filled, tint, size, modifier)
}

/** The scale a new icon pops in from. */
private const val POP_FROM = 0.6f

/**
 * A share of the accent in the tint over the surface, mixed in sRGB as the design's color-mix; also an unpicked icon's
 * in the icon grid.
 */
internal const val TINT = 0.15f

@Composable
private fun ShapeAvatar(
    polygon: RoundedPolygon,
    icon: ImageVector,
    accent: Color,
    filled: Boolean,
    tint: Color?,
    size: Dp,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val surface = MaterialTheme.colorScheme.surface
    val read = tint ?: mixSrgb(surface, accent, TINT)
    val container by animateColorAsState(if (filled) accent else read, motion.defaultEffectsSpec(), label = "avatar")
    val content by animateColorAsState(if (filled) surface else accent, motion.defaultEffectsSpec(), label = "avatar icon")
    val shape = rememberMorphShape(polygon)
    // A new icon pops in: it grows out of a smaller, clear one. The old one stays until the pop starts.
    val pop = remember { Animatable(1f) }
    var shown by remember { mutableStateOf(icon) }
    val popSpec = motion.defaultSpatialSpec<Float>()
    LaunchedEffect(icon) {
        if (icon != shown) {
            shown = icon
            pop.snapTo(POP_FROM)
            pop.animateTo(1f, popSpec)
        }
    }
    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(container),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = shown,
            contentDescription = null,
            tint = content,
            modifier = Modifier
                .size(size / 2)
                .graphicsLayer {
                    scaleX = pop.value
                    scaleY = pop.value
                    alpha = ((pop.value - POP_FROM) / (1f - POP_FROM)).coerceIn(0f, 1f)
                },
        )
    }
}

/** A shape that morphs from the last [polygon] into a new one with the slow spring. */
@Composable
private fun rememberMorphShape(polygon: RoundedPolygon): Shape {
    val spec = MaterialTheme.motionScheme.slowSpatialSpec<Float>()
    var morph by remember { mutableStateOf(Morph(polygon.normalized(), polygon.normalized())) }
    var target by remember { mutableStateOf(polygon) }
    val progress = remember { Animatable(1f) }
    LaunchedEffect(polygon) {
        if (polygon != target) {
            morph = Morph(target.normalized(), polygon.normalized())
            target = polygon
            progress.snapTo(0f)
            progress.animateTo(1f, spec)
        }
    }
    // Read here, so each frame of the morph recomposes with a new outline.
    val at = progress.value
    return remember(morph, at) { MorphShape(morph, at) }
}

/** [morph] at [progress], scaled from the unit box to the size it clips. */
internal class MorphShape(private val morph: Morph, private val progress: Float) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val path = morph.toPath(progress, Path())
        path.transform(Matrix().apply { scale(size.width, size.height) })
        return Outline.Generic(path)
    }
}
