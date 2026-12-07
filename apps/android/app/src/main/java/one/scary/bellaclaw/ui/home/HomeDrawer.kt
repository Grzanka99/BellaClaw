package one.scary.bellaclaw.ui.home

import android.content.res.Configuration
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.layout.Row
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationDrawerItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ChatIcon
import one.scary.bellaclaw.ui.components.Dot
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.theme.BellaClawTheme
import java.time.Instant

/**
 * The full-screen drawer under the chat: BellaClaw, New chat, the plain chats newest first, and Settings at
 * the bottom. The item of [frontChatId] is highlighted; the others show a dot while unread.
 */
@Composable
fun HomeDrawer(
    state: HomeUiState,
    frontChatId: String?,
    onOpenChat: (String) -> Unit,
    onNewChat: () -> Unit,
    onOpenSettings: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxSize().navigationBarsPadding()) {
        Row(
            modifier = Modifier.height(64.dp).padding(start = 28.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.bellaclaw_name),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = onClose) {
                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.action_close_menu))
            }
        }
        LazyColumn(modifier = Modifier.weight(1f)) {
            item(key = state.bellaClaw.id) {
                DrawerItem(
                    icon = Icons.Filled.SmartToy,
                    label = stringResource(R.string.bellaclaw_name),
                    isSelected = frontChatId == state.bellaClaw.id,
                    isUnread = state.bellaClaw.isUnread,
                    onClick = { onOpenChat(state.bellaClaw.id) },
                )
            }
            item {
                DrawerItem(
                    icon = Icons.Outlined.EditNote,
                    label = stringResource(R.string.action_new_chat),
                    onClick = onNewChat,
                )
            }
            item {
                Text(
                    text = stringResource(R.string.home_chats),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 28.dp, end = 28.dp, top = 18.dp, bottom = 8.dp),
                )
            }
            items(state.chats, key = { it.id }) { chat ->
                DrawerItem(
                    icon = chat.icon.imageVector,
                    label = chat.title ?: stringResource(R.string.new_chat_title),
                    isSelected = frontChatId == chat.id,
                    isUnread = chat.isUnread,
                    isChat = true,
                    onClick = { onOpenChat(chat.id) },
                )
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        DrawerItem(
            icon = Icons.Outlined.Settings,
            label = stringResource(R.string.settings_title),
            onClick = onOpenSettings,
            modifier = Modifier.padding(top = 8.dp, bottom = 4.dp),
        )
    }
}

/** A 56 dp pill. A chat's row has the chat's own colours and regular weight; a dot shows while it is unread and not in front. */
@Composable
private fun DrawerItem(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    isSelected: Boolean = false,
    isUnread: Boolean = false,
    isChat: Boolean = false,
) {
    val colors = if (isChat) {
        NavigationDrawerItemDefaults.colors(
            selectedTextColor = MaterialTheme.colorScheme.onSurface,
            unselectedTextColor = MaterialTheme.colorScheme.onSurface,
            selectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    } else {
        NavigationDrawerItemDefaults.colors()
    }
    val unread = stringResource(R.string.unread)
    NavigationDrawerItem(
        icon = { Icon(icon, contentDescription = null) },
        label = {
            Text(
                text = label,
                fontWeight = if (isChat) FontWeight.Normal else null,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        badge = {
            if (isUnread && !isSelected) {
                Dot(
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.semantics { contentDescription = unread },
                )
            }
        },
        selected = isSelected,
        onClick = onClick,
        colors = colors,
        modifier = modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
    )
}

@Preview
@Preview(uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun HomeDrawerPreview() {
    val now = Instant.now()
    BellaClawTheme {
        HomeDrawer(
            state = HomeUiState(
                bellaClaw = BellaClawSummary("bellaclaw", "Reminder set for 18:00", now),
                chats = listOf(
                    PlainChatSummary("a", "Kotlin flow vs channel", ChatIcon.CODE, "Use a SharedFlow when…", now, isUnread = true),
                    PlainChatSummary("b", null, ChatIcon.ROCKET, "Launch checklist for Friday", now.minusSeconds(86_400)),
                ),
            ),
            frontChatId = "bellaclaw",
            onOpenChat = {},
            onNewChat = {},
            onOpenSettings = {},
            onClose = {},
        )
    }
}
