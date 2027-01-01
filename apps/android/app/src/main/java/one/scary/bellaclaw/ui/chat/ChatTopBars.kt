package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.components.BellaClawAvatar
import one.scary.bellaclaw.ui.components.BotAvatar
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens
import one.scary.bellaclaw.ui.theme.emph

/** BellaClaw's bar: the menu button, her gem, her name and the stream dot. Transparent: it sits on the header's glass. */
@Composable
fun BellaClawTopBar(isStreamOpen: Boolean, onOpenMenu: () -> Unit) {
    BarRow(onOpenMenu) {
        BellaClawAvatar(size = AVATAR)
        BarName(stringResource(R.string.bellaclaw_name), Modifier.weight(1f, fill = false))
        StreamDot(isStreamOpen)
    }
}

/** A bot's bar, as BellaClaw's with the bot's avatar (its [icon]'s shape and accent) and [name]; a tap on them opens its settings. */
@Composable
fun BotTopBar(
    name: String,
    icon: BotIcon,
    isStreamOpen: Boolean,
    onOpenMenu: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val settings = stringResource(R.string.action_bot_settings)
    BarRow(onOpenMenu) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BAR_GAP),
            modifier = Modifier
                .weight(1f, fill = false)
                .clip(RoundedCornerShape(24.dp))
                .screenOrigin(OpenedFrom.BOT, RoundedCornerShape(24.dp), MaterialTheme.colorScheme.surface, onOpenSettings)
                .clickable(role = Role.Button, onClickLabel = settings, onClick = onOpenSettings)
                .padding(end = 6.dp),
        ) {
            BotAvatar(icon, size = AVATAR)
            BarName(name, Modifier.weight(1f, fill = false))
        }
        StreamDot(isStreamOpen)
    }
}

/**
 * A plain chat's bar: the menu button, the [title] and under it the model line, which opens and closes the model
 * picker in place with [onToggleModelPicker].
 */
@Composable
fun PlainChatTopBar(title: String, picker: ModelPickerState?, isPickerOpen: Boolean, onOpenMenu: () -> Unit, onToggleModelPicker: () -> Unit) {
    BarRow(onOpenMenu) {
        Column(modifier = Modifier.weight(1f)) {
            BarName(title)
            if (picker != null) {
                ModelLine(picker, isPickerOpen, onToggleModelPicker)
            }
        }
    }
}

/** The bar's row: 64 dp under the status bar, the menu button first. */
@Composable
private fun BarRow(onOpenMenu: () -> Unit, content: @Composable RowScope.() -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(BAR_GAP),
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 12.dp)
            .height(64.dp),
    ) {
        IconButton(onClick = onOpenMenu) {
            Icon(Icons.Filled.Menu, contentDescription = stringResource(R.string.action_open_menu))
        }
        content()
    }
}

@Composable
private fun BarName(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleLarge.copy(fontSize = 22.sp, lineHeight = 28.sp).emph(),
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier,
    )
}

/** Green while the stream is open, ringed so it reads on any wallpaper. */
@Composable
private fun StreamDot(isStreamOpen: Boolean) {
    if (!isStreamOpen) {
        return
    }
    Box(
        modifier = Modifier
            .size(11.dp)
            .border(1.dp, MaterialTheme.colorScheme.onSurface.copy(alpha = RING_ALPHA), CircleShape)
            .padding(1.dp)
            .background(BellaClawThemeTokens.extraColors.online, CircleShape),
    )
}

private val AVATAR = 46.dp
private val BAR_GAP = 10.dp
private const val RING_ALPHA = 0.38f
