package one.scary.bellaclaw.ui.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.Lifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import one.scary.bellaclaw.ui.lists.ListsRoute
import one.scary.bellaclaw.ui.settings.BotSettingsRoute
import one.scary.bellaclaw.ui.settings.SettingsRoute
import one.scary.bellaclaw.ui.settings.memories.MemoriesRoute
import one.scary.bellaclaw.ui.settings.models.ModelsRoute
import one.scary.bellaclaw.ui.settings.personality.PersonalityRoute
import one.scary.bellaclaw.ui.settings.theme.ThemeSettingsRoute
import one.scary.bellaclaw.ui.signin.LinkRoute

/**
 * The app's graph while signed in. Home, the chat with the drawer underneath, is its start; [chatToOpen],
 * from a tapped notification or [onOpenChat], pops whatever is above Home, which puts that chat in front.
 * A screen navigates only while its entry is resumed, so repeated taps during a transition push or pop once.
 */
@Composable
fun BellaClawNavHost(hasPendingLink: Boolean, chatToOpen: String?, onOpenChat: (String) -> Unit, onChatOpened: () -> Unit) {
    val navController = rememberNavController()
    LaunchedEffect(chatToOpen) {
        if (chatToOpen != null) {
            navController.popBackStack(HomeDestination, inclusive = false)
        }
    }
    val onBack: NavBackStackEntry.() -> Unit = { ifResumed { navController.popBackStack() } }

    NavHost(
        navController = navController,
        startDestination = HomeDestination,
        enterTransition = enterSlide,
        exitTransition = exitSlide,
        popEnterTransition = popEnterSlide,
        popExitTransition = popExitSlide,
        predictivePopEnterTransition = predictivePopEnterSlide,
        predictivePopExitTransition = predictivePopExitSlide,
    ) {
        composable<HomeDestination> { entry ->
            DrawerHost(
                chatToOpen = chatToOpen,
                onChatOpened = onChatOpened,
                onOpenSettings = { entry.ifResumed { navController.navigate(SettingsDestination) } },
                onOpenList = { listId -> entry.ifResumed { navController.navigate(ListsDestination(listId)) } },
                onNewBot = { entry.ifResumed { navController.navigate(BotSettingsDestination()) } },
                onOpenBotSettings = { chatId -> entry.ifResumed { navController.navigate(BotSettingsDestination(chatId)) } },
            )
        }
        composable<BotSettingsDestination> { entry ->
            BotSettingsRoute(onBack = { entry.onBack() }, onOpenChat = onOpenChat)
        }
        composable<ListsDestination> { entry ->
            ListsRoute(
                onBack = { entry.onBack() },
                // Not gated on resumed, like a missing chat: the pop is idempotent.
                onGone = { navController.popBackStack<ListsDestination>(inclusive = true) },
            )
        }
        composable<SettingsDestination> { entry ->
            SettingsRoute(
                onBack = { entry.onBack() },
                onOpenModels = { entry.ifResumed { navController.navigate(ModelSettingsDestination) } },
                onOpenPersonality = { entry.ifResumed { navController.navigate(PersonalityDestination) } },
                onOpenMemories = { entry.ifResumed { navController.navigate(MemoriesDestination) } },
                onOpenTheme = { entry.ifResumed { navController.navigate(ThemeDestination) } },
            )
        }
        composable<ModelSettingsDestination> { entry ->
            ModelsRoute(onBack = { entry.onBack() })
        }
        composable<PersonalityDestination> { entry ->
            PersonalityRoute(onBack = { entry.onBack() })
        }
        composable<MemoriesDestination> { entry ->
            MemoriesRoute(onBack = { entry.onBack() })
        }
        composable<ThemeDestination> { entry ->
            ThemeSettingsRoute(onBack = { entry.onBack() })
        }
        composable<LinkDestination> {
            LinkRoute(onClose = { navController.popBackStack<LinkDestination>(inclusive = true) })
        }
    }
    PendingLinkEffect(navController, hasPendingLink)
}

/** Runs [action] only while this entry is the resumed, on-screen one. */
internal fun NavBackStackEntry.ifResumed(action: () -> Unit) {
    if (lifecycle.currentState == Lifecycle.State.RESUMED) {
        action()
    }
}
