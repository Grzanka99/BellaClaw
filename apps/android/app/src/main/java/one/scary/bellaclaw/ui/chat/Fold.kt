package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.Dp

/** A chevron's turn while its part is open. */
internal const val HALF_TURN = 180f

/**
 * A part that opens and closes from its top with the default spring, fading in as it opens, its content in view while
 * it closes. While it moves it is clipped with [bottom]-round bottom corners, the content's own, so its rounded bottom
 * edge shows the whole way; at rest nothing clips, so a tile swiped sideways leaves the part.
 */
@Composable
internal fun Fold(visible: Boolean, bottom: Dp, modifier: Modifier = Modifier, content: @Composable AnimatedVisibilityScope.() -> Unit) {
    val motion = MaterialTheme.motionScheme
    val state = remember { MutableTransitionState(visible) }
    state.targetState = visible
    var clip: Modifier = Modifier
    if (!state.isIdle) {
        clip = Modifier.clip(RoundedCornerShape(bottomStart = bottom, bottomEnd = bottom))
    }
    AnimatedVisibility(
        visibleState = state,
        enter = expandVertically(motion.defaultSpatialSpec(), expandFrom = Alignment.Top, clip = false) + fadeIn(motion.defaultEffectsSpec()),
        exit = shrinkVertically(motion.defaultSpatialSpec(), shrinkTowards = Alignment.Top, clip = false),
        modifier = modifier.then(clip),
        content = content,
    )
}
