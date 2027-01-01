package one.scary.bellaclaw.ui.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemGestures
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModelProvider
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import kotlinx.coroutines.launch
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.newChatId
import one.scary.bellaclaw.ui.chat.ChatRoute
import one.scary.bellaclaw.ui.chat.ChatViewModel
import one.scary.bellaclaw.ui.home.HomeRoute

/**
 * The main screen: the chat in front, the drawer underneath. Opening pushes the chat off to the end while the
 * drawer grows to full size and fades in; closing runs it back. The chats have their own graph, BellaClaw at its start and
 * at most one plain chat above it, so Back from a plain chat lands on BellaClaw. [chatToOpen] is put in front
 * with the drawer closed, and is then reported opened. Both layers draw behind the status bar.
 * A horizontal drag nothing inside took moves both layers with the finger, unless it starts in a system
 * gesture zone, which belongs to Back; on release the drawer settles by fling or by passing halfway. A touch on the
 * moving chat page holds both layers, and a drag takes them on from there; the drawer's own taps and scrolling
 * work while it moves.
 */
@Composable
internal fun DrawerHost(
    chatToOpen: String?,
    onChatOpened: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenList: (String) -> Unit,
    onNewBot: () -> Unit,
    onOpenBotSettings: (String) -> Unit,
) {
    val chatNavController = rememberNavController()
    var isDrawerOpen by rememberSaveable { mutableStateOf(false) }
    val progress = remember { Animatable(if (isDrawerOpen) 1f else 0f).apply { updateBounds(0f, 1f) } }
    val scope = rememberCoroutineScope()
    // The design's push: the page covers the screen, so it never bounces, which would show what is behind its edge.
    val spec = spring<Float>(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = 260f)
    val width = LocalWindowInfo.current.containerSize.width.toFloat()
    val density = LocalDensity.current
    val layoutDirection = LocalLayoutDirection.current
    val gestureInsets = WindowInsets.systemGestures
    val flingVelocity = with(density) { 125.dp.toPx() }
    var isDragIgnored by remember { mutableStateOf(false) }
    var isCaught by remember { mutableStateOf(false) }
    val isDrawerShown by remember { derivedStateOf { isDrawerOpen || progress.value > 0f } }
    val settle: (Boolean, Float) -> Unit = { open, velocity ->
        isDrawerOpen = open
        scope.launch { progress.animateTo(if (open) 1f else 0f, spec, velocity / width) }
    }
    // The id the front chat's screen resolved: a new chat's route keeps its temporary id after the chat is created.
    val front by chatNavController.currentBackStackEntryAsState()
    val frontChatId = front?.let { ViewModelProvider.create(it, ChatViewModel.Factory)[ChatViewModel::class].chatId.collectAsState().value }
    val openChat: (String) -> Unit = { chatId ->
        val currentChatId = chatNavController.currentBackStackEntry?.let {
            ViewModelProvider.create(it, ChatViewModel.Factory)[ChatViewModel::class].chatId.value
        }
        if (chatId == BELLACLAW_CHAT_ID) {
            chatNavController.popBackStack(ChatDestination(BELLACLAW_CHAT_ID), inclusive = false)
        } else if (chatId != currentChatId) {
            chatNavController.navigate(ChatDestination(chatId)) { popUpTo(ChatDestination(BELLACLAW_CHAT_ID)) }
        }
        settle(false, 0f)
    }
    LaunchedEffect(chatToOpen) {
        if (chatToOpen != null) {
            openChat(chatToOpen)
            onChatOpened()
        }
    }
    // The offscreen composer lets go of focus, and the keyboard goes, as soon as the drawer starts opening.
    val focusManager = LocalFocusManager.current
    LaunchedEffect(Unit) {
        snapshotFlow { progress.value > 0f }.collect { isOpening ->
            if (isOpening) {
                focusManager.clearFocus()
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .draggable(
                state = rememberDraggableState { delta ->
                    if (!isDragIgnored) {
                        scope.launch { progress.snapTo((progress.value + delta / width).coerceIn(0f, 1f)) }
                    }
                },
                orientation = Orientation.Horizontal,
                onDragStarted = { start ->
                    isDragIgnored = start.x < gestureInsets.getLeft(density, layoutDirection) ||
                        start.x > width - gestureInsets.getRight(density, layoutDirection)
                    if (!isDragIgnored) {
                        isCaught = false
                        progress.stop()
                    }
                },
                onDragStopped = { velocity ->
                    if (!isDragIgnored) {
                        if (velocity > flingVelocity) {
                            settle(true, velocity)
                        } else if (velocity < -flingVelocity) {
                            settle(false, velocity)
                        } else {
                            settle(progress.value > 0.5f, velocity)
                        }
                    }
                },
            ),
    ) {
        // Composed only while it shows, so the closed drawer takes no taps through the chat.
        if (isDrawerShown) {
            HomeRoute(
                frontChatId = frontChatId,
                onOpenChat = openChat,
                onNewChat = { openChat(newChatId()) },
                onNewBot = onNewBot,
                onOpenSettings = onOpenSettings,
                onClose = { settle(false, 0f) },
                modifier = Modifier
                    .graphicsLayer {
                        val scale = 0.94f + 0.06f * progress.value
                        scaleX = scale
                        scaleY = scale
                        alpha = progress.value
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
                .graphicsLayer { translationX = size.width * progress.value }
                // A touch on the moving page holds it at once; lifted without a drag, it goes on where it was going.
                .pointerInput(width) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        if (progress.isRunning) {
                            isCaught = true
                            scope.launch { progress.stop() }
                        }
                        do {
                            val event = awaitPointerEvent()
                        } while (event.changes.any { it.pressed })
                        if (isCaught) {
                            isCaught = false
                            settle(isDrawerOpen, 0f)
                        }
                    }
                },
        ) {
            composable<ChatDestination> {
                ChatRoute(
                    onOpenMenu = { settle(true, 0f) },
                    // Not gated on resumed: a restored entry reports this before it resumes, and the pop is idempotent.
                    onChatMissing = { chatNavController.popBackStack(ChatDestination(BELLACLAW_CHAT_ID), inclusive = false) },
                    onOpenList = onOpenList,
                    onOpenBotSettings = onOpenBotSettings,
                )
            }
        }
        BackHandler(enabled = isDrawerOpen) {
            settle(false, 0f)
        }
    }
}
