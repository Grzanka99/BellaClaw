package one.scary.bellaclaw.ui.settings

import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.components.accent
import one.scary.bellaclaw.ui.components.color
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.components.mixSrgb
import one.scary.bellaclaw.ui.components.shape

/** The picked icon grows by this much. */
private const val PICKED_SCALE = 1.12f

/** A share of the accent in an unpicked icon's tint over the surface, as on a read avatar. */
private const val TINT = 0.15f

/** What screen readers call each icon. */
@get:StringRes
private val BotIcon.label: Int
    get() = when (this) {
        BotIcon.BAKERY_DINING -> R.string.bot_icon_bakery_dining
        BotIcon.SELL -> R.string.bot_icon_sell
        BotIcon.FITNESS_CENTER -> R.string.bot_icon_fitness_center
        BotIcon.SAVINGS -> R.string.bot_icon_savings
        BotIcon.SCHOOL -> R.string.bot_icon_school
        BotIcon.PETS -> R.string.bot_icon_pets
        BotIcon.MUSIC_NOTE -> R.string.bot_icon_music_note
        BotIcon.LIGHTBULB -> R.string.bot_icon_lightbulb
        BotIcon.CODE -> R.string.bot_icon_code
        BotIcon.FLIGHT -> R.string.bot_icon_flight
        BotIcon.SCIENCE -> R.string.bot_icon_science
        BotIcon.LOCAL_FLORIST -> R.string.bot_icon_local_florist
    }

/**
 * The twelve icons in two rows of six, each in its own shape and accent: tinted, and the [selected] one filled and a
 * little larger, with the fast spring.
 */
@Composable
fun BotIconGrid(
    selected: BotIcon,
    enabled: Boolean,
    onSelect: (BotIcon) -> Unit,
    modifier: Modifier = Modifier,
) {
    val groupLabel = stringResource(R.string.label_icon)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .semantics { contentDescription = groupLabel }
            .selectableGroup(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        BotIcon.entries.chunked(6).forEach { row ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                row.forEach { icon ->
                    Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        IconChoice(icon, isPicked = icon == selected, enabled = enabled, onClick = { onSelect(icon) })
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun IconChoice(icon: BotIcon, isPicked: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val motion = MaterialTheme.motionScheme
    val surface = MaterialTheme.colorScheme.surface
    val accent = icon.accent.color()
    val scale by animateFloatAsState(if (isPicked) PICKED_SCALE else 1f, motion.fastSpatialSpec(), label = "icon scale")
    val container by animateColorAsState(
        if (isPicked) accent else mixSrgb(surface, accent, TINT),
        motion.defaultEffectsSpec(),
        label = "icon",
    )
    val content by animateColorAsState(if (isPicked) surface else accent, motion.defaultEffectsSpec(), label = "icon glyph")
    val shape = icon.shape.toShape()
    Box(
        modifier = Modifier
            .size(48.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(shape)
            .background(container)
            .selectable(selected = isPicked, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .alpha(
                if (enabled) {
                    1f
                } else {
                    0.38f
                },
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon.imageVector, contentDescription = stringResource(icon.label), tint = content)
    }
}
