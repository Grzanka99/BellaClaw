package one.scary.bellaclaw.ui.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.LocalOwnersProvider
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import one.scary.bellaclaw.ui.lists.ListsRoute
import one.scary.bellaclaw.ui.settings.BotSettingsRoute
import one.scary.bellaclaw.ui.settings.SettingsRoute
import one.scary.bellaclaw.ui.settings.memories.MemoriesRoute
import one.scary.bellaclaw.ui.settings.models.ModelsRoute
import one.scary.bellaclaw.ui.settings.personality.PersonalityRoute
import one.scary.bellaclaw.ui.signin.LinkRoute

/**
 * The app's graph while signed in. Home, the chat with the drawer underneath, is its start, drawn under the graph
 * ([HomeUnderScreens]); [chatToOpen],
 * from a tapped notification or [onOpenChat], pops whatever is above Home, which puts that chat in front, and the
 * screen it pops fades. Every other screen grows out of the thing that was tapped and shrinks back into it
 * ([GrowingScreen]). A screen navigates only while its entry is on top, so repeated taps push or pop once, while
 * Back during an opening, or a tap during a closing, turns the motion round.
 */
@Composable
fun BellaClawNavHost(hasPendingLink: Boolean, chatToOpen: String?, onOpenChat: (String) -> Unit, onChatOpened: () -> Unit) {
    val navController = rememberNavController()
    val origins = remember { ScreenOrigins() }
    LaunchedEffect(chatToOpen) {
        if (chatToOpen != null) {
            origins.fadeNextClose()
            navController.popBackStack(HomeDestination, inclusive = false)
        }
    }
    val onBack: NavBackStackEntry.() -> Unit = { navController.ifOnTop(this) { navController.popBackStack() } }

    CompositionLocalProvider(LocalScreenOrigins provides origins) {
        val backStack by navController.currentBackStack.collectAsState()
        val home = backStack.firstOrNull { it.destination.hasRoute<HomeDestination>() }
        if (home != null) {
            HomeUnderScreens(home, backStack.last()) {
                DrawerHost(
                    chatToOpen = chatToOpen,
                    onChatOpened = onChatOpened,
                    onOpenSettings = { navController.ifOnTop(home) { navController.navigate(SettingsDestination) } },
                    onOpenList = { listId -> navController.ifOnTop(home) { navController.navigate(ListsDestination(listId)) } },
                    onNewBot = { navController.ifOnTop(home) { navController.navigate(BotSettingsDestination()) } },
                    onOpenBotSettings = { chatId -> navController.ifOnTop(home) { navController.navigate(BotSettingsDestination(chatId)) } },
                )
            }
        }
        NavHost(
            navController = navController,
            startDestination = HomeDestination,
            enterTransition = screenEnter,
            exitTransition = screenExit,
            predictivePopEnterTransition = { screenEnter() },
            predictivePopExitTransition = { screenExit() },
        ) {
            composable<HomeDestination> {}
            composable<BotSettingsDestination> { entry ->
                val from = if (entry.toRoute<BotSettingsDestination>().chatId == null) OpenedFrom.NEW_BOT else OpenedFrom.BOT
                GrowingScreen(from, isUnderTop = { navController.isUnderTop(entry) }) {
                    BotSettingsRoute(onBack = { entry.onBack() }, onOpenChat = onOpenChat)
                }
            }
            composable<ListsDestination> { entry ->
                GrowingScreen(OpenedFrom.LIST, isUnderTop = { navController.isUnderTop(entry) }) {
                    ListsRoute(
                        onBack = { entry.onBack() },
                        // Not gated, like a missing chat: the pop is idempotent. The app closes it, so it fades.
                        onGone = {
                            origins.fadeNextClose()
                            navController.popBackStack<ListsDestination>(inclusive = true)
                        },
                    )
                }
            }
            composable<SettingsDestination> { entry ->
                GrowingScreen(OpenedFrom.SETTINGS, isUnderTop = { navController.isUnderTop(entry) }) {
                    SettingsRoute(
                        onBack = { entry.onBack() },
                        onOpenModels = { navController.ifOnTop(entry) { navController.navigate(ModelSettingsDestination) } },
                        onOpenPersonality = { navController.ifOnTop(entry) { navController.navigate(PersonalityDestination) } },
                        onOpenMemories = { navController.ifOnTop(entry) { navController.navigate(MemoriesDestination) } },
                    )
                }
            }
            composable<ModelSettingsDestination> { entry ->
                GrowingScreen(OpenedFrom.MODELS, isUnderTop = { navController.isUnderTop(entry) }) {
                    ModelsRoute(onBack = { entry.onBack() })
                }
            }
            composable<PersonalityDestination> { entry ->
                GrowingScreen(OpenedFrom.PERSONALITY, isUnderTop = { navController.isUnderTop(entry) }) {
                    PersonalityRoute(onBack = { entry.onBack() })
                }
            }
            composable<MemoriesDestination> { entry ->
                GrowingScreen(OpenedFrom.MEMORIES, isUnderTop = { navController.isUnderTop(entry) }) {
                    MemoriesRoute(onBack = { entry.onBack() })
                }
            }
            composable<LinkDestination> {
                LinkRoute(onClose = { navController.popBackStack<LinkDestination>(inclusive = true) })
            }
        }
    }
    PendingLinkEffect(navController, hasPendingLink)
}

/**
 * Whether another entry is on top of [entry]: its screen, leaving, goes under that one rather than closing. During a
 * back gesture the entry is still on top.
 */
internal fun NavController.isUnderTop(entry: NavBackStackEntry): Boolean {
    val stack = currentBackStack.value
    return stack.lastOrNull()?.id != entry.id && stack.any { it.id == entry.id }
}

/** Runs [action] only while [entry] is the top of the back stack, also during its motion. */
internal fun NavController.ifOnTop(entry: NavBackStackEntry, action: () -> Unit) {
    if (currentBackStackEntry?.id == entry.id) {
        action()
    }
}

/**
 * Home, kept composed under the screens over it, so it is ready the moment one closes: its first frame takes longer
 * than a screen's motion. It has its back stack entry's view models and saved state. While a screen is over it, its
 * lifecycle stays at most created, as a screen that does not show, it loses focus and takes no taps, and it tells
 * screen readers nothing; once the screen's motion has ended it is not drawn.
 */
@Composable
private fun HomeUnderScreens(entry: NavBackStackEntry, top: NavBackStackEntry, content: @Composable () -> Unit) {
    val isOnTop = top.id == entry.id
    val holder = rememberSaveableStateHolder()
    val lifecycle = remember(entry) { HomeLifecycle(entry) }
    SideEffect { lifecycle.isOnTop = isOnTop }
    DisposableEffect(lifecycle) {
        lifecycle.start()
        onDispose { lifecycle.stop() }
    }
    // The screen on top is resumed once its motion ends.
    val topState by top.lifecycle.currentStateAsState()
    val isShown = isOnTop || !topState.isAtLeast(Lifecycle.State.RESUMED)
    // A screen opened over a focused composer takes the keyboard from it.
    val focusManager = LocalFocusManager.current
    var hasFocus by remember { mutableStateOf(false) }
    LaunchedEffect(isOnTop) {
        if (!isOnTop && hasFocus) {
            focusManager.clearFocus(force = true)
        }
    }
    entry.LocalOwnersProvider(holder) {
        CompositionLocalProvider(LocalLifecycleOwner provides lifecycle) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { alpha = if (isShown) 1f else 0f }
                    .then(if (isOnTop) Modifier else Modifier.clearAndSetSemantics {})
                    .onFocusChanged { hasFocus = it.hasFocus },
            ) {
                content()
                if (!isOnTop) {
                    Box(modifier = Modifier.fillMaxSize().pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } })
                }
            }
        }
    }
}

/** [entry]'s lifecycle, held at created while a screen is over Home. */
private class HomeLifecycle(private val entry: NavBackStackEntry) : LifecycleOwner {
    private val registry = LifecycleRegistry(this)
    private val observer = LifecycleEventObserver { _, _ -> update() }
    override val lifecycle: Lifecycle get() = registry

    var isOnTop = true
        set(value) {
            field = value
            update()
        }

    fun start() {
        entry.lifecycle.addObserver(observer)
    }

    fun stop() {
        entry.lifecycle.removeObserver(observer)
        registry.currentState = Lifecycle.State.DESTROYED
    }

    private fun update() {
        if (registry.currentState == Lifecycle.State.DESTROYED) {
            return
        }
        val state = entry.lifecycle.currentState
        registry.currentState = if (isOnTop) state else minOf(state, Lifecycle.State.CREATED)
    }
}
