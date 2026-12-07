package one.scary.bellaclaw.ui.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.newChatId
import one.scary.bellaclaw.ui.chat.ChatRoute
import one.scary.bellaclaw.ui.home.HomeRoute

/**
 * The main screen: the chat in front, the drawer underneath. Opening slides the chat off to the end while the
 * drawer grows to full size; closing runs it back. The chats have their own graph, BellaClaw at its start and
 * at most one plain chat above it, so Back from a plain chat lands on BellaClaw. [chatToOpen] is put in front
 * with the drawer closed, and is then reported opened. Both layers sit under the status bar, which stays put.
 */
@Composable
internal fun DrawerHost(
    chatToOpen: String?,
    onChatOpened: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenList: (String) -> Unit,
) {
    val chatNavController = rememberNavController()
    var isDrawerOpen by rememberSaveable { mutableStateOf(false) }
    val front by chatNavController.currentBackStackEntryAsState()
    val frontChatId = front?.toRoute<ChatDestination>()?.chatId
    val openChat: (String) -> Unit = { chatId ->
        if (chatId == BELLACLAW_CHAT_ID) {
            chatNavController.popBackStack(ChatDestination(BELLACLAW_CHAT_ID), inclusive = false)
        } else if (chatId != frontChatId) {
            chatNavController.navigate(ChatDestination(chatId)) { popUpTo(ChatDestination(BELLACLAW_CHAT_ID)) }
        }
        isDrawerOpen = false
    }
    LaunchedEffect(chatToOpen) {
        if (chatToOpen != null) {
            openChat(chatToOpen)
            onChatOpened()
        }
    }
    val progress by animateFloatAsState(
        targetValue = if (isDrawerOpen) 1f else 0f,
        // Material's slow spatial spring: MaterialTheme.motionScheme is internal in this Material 3.
        animationSpec = spring(dampingRatio = 0.9f, stiffness = 300f),
    )

    Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerLow)) {
        // Composed only while it shows, so the closed drawer takes no taps through the chat.
        if (isDrawerOpen || progress > 0f) {
            HomeRoute(
                frontChatId = frontChatId,
                onOpenChat = openChat,
                onNewChat = { openChat(newChatId()) },
                onOpenSettings = onOpenSettings,
                onClose = { isDrawerOpen = false },
                modifier = Modifier
                    .graphicsLayer {
                        val scale = 0.96f + 0.04f * progress
                        scaleX = scale
                        scaleY = scale
                    }
                    .background(MaterialTheme.colorScheme.surfaceContainerLow)
                    .windowInsetsPadding(WindowInsets.statusBars),
            )
        }
        NavHost(
            navController = chatNavController,
            startDestination = ChatDestination(BELLACLAW_CHAT_ID),
            enterTransition = { EnterTransition.None },
            exitTransition = { ExitTransition.None },
            modifier = Modifier
                .graphicsLayer { translationX = size.width * progress }
                .background(MaterialTheme.colorScheme.surface)
                .windowInsetsPadding(WindowInsets.statusBars),
        ) {
            composable<ChatDestination> {
                ChatRoute(
                    onOpenMenu = { isDrawerOpen = true },
                    // Not gated on resumed: a restored entry reports this before it resumes, and the pop is idempotent.
                    onChatMissing = { chatNavController.popBackStack(ChatDestination(BELLACLAW_CHAT_ID), inclusive = false) },
                    onOpenList = onOpenList,
                )
            }
        }
        BackHandler(enabled = isDrawerOpen) {
            isDrawerOpen = false
        }
    }
}
