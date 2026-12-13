package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.outlined.Psychology
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.components.BellaClawAvatar
import one.scary.bellaclaw.ui.components.BotAvatar
import one.scary.bellaclaw.ui.components.botColors
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.components.Dot
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

/** BellaClaw's bar: the menu button, avatar, name and the stream dot. No model control, no menu. Transparent: it sits on the blurred header. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BellaClawTopBar(isStreamOpen: Boolean, onOpenMenu: () -> Unit) {
    TopAppBar(
        colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
        navigationIcon = { MenuButton(onOpenMenu) },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                BellaClawAvatar(size = 40.dp)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.bellaclaw_name))
                if (isStreamOpen) {
                    Spacer(Modifier.width(8.dp))
                    Dot(color = BellaClawThemeTokens.extraColors.online)
                }
            }
        },
    )
}

/**
 * A bot's bar, as BellaClaw's with the bot's avatar (its [icon], in the colour of its [position]) and [name], and the stream
 * dot before the settings button.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BotTopBar(
    name: String,
    icon: BotIcon,
    position: Int,
    isStreamOpen: Boolean,
    onOpenMenu: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val (color, contentColor) = botColors(position)
    TopAppBar(
        colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
        navigationIcon = { MenuButton(onOpenMenu) },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                BotAvatar(icon.imageVector, color, contentColor, size = 40.dp)
                Spacer(Modifier.width(12.dp))
                Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        },
        actions = {
            if (isStreamOpen) {
                Dot(color = BellaClawThemeTokens.extraColors.online)
            }
            IconButton(onClick = onOpenSettings) {
                Icon(Icons.Outlined.Settings, contentDescription = stringResource(R.string.action_bot_settings))
            }
        },
    )
}

/** A plain chat's bar: the menu button, title and the model control. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlainChatTopBar(title: String, onOpenMenu: () -> Unit, onOpenModelPicker: () -> Unit) {
    TopAppBar(
        navigationIcon = { MenuButton(onOpenMenu) },
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        actions = {
            IconButton(onClick = onOpenModelPicker) {
                Icon(Icons.Outlined.Psychology, contentDescription = stringResource(R.string.action_choose_model))
            }
        },
    )
}

/** Opens the drawer. */
@Composable
private fun MenuButton(onOpenMenu: () -> Unit) {
    IconButton(onClick = onOpenMenu) {
        Icon(Icons.Filled.Menu, contentDescription = stringResource(R.string.action_open_menu))
    }
}
