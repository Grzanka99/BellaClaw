package one.scary.bellaclaw.ui.home

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

/** The drawer. [frontChatId] is the chat in front, whose item is highlighted. */
@Composable
fun HomeRoute(
    frontChatId: String?,
    onOpenChat: (String) -> Unit,
    onNewChat: () -> Unit,
    onNewBot: () -> Unit,
    onOpenSettings: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: HomeViewModel = viewModel(factory = HomeViewModel.Factory),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    HomeDrawer(
        state = state,
        frontChatId = frontChatId,
        onOpenChat = onOpenChat,
        onNewChat = onNewChat,
        onNewBot = onNewBot,
        onOpenSettings = onOpenSettings,
        onClose = onClose,
        modifier = modifier,
    )
}
