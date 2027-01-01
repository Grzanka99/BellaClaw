package one.scary.bellaclaw.ui.navigation

import androidx.compose.runtime.Composable
import androidx.lifecycle.Lifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import one.scary.bellaclaw.ui.signin.LinkRoute
import one.scary.bellaclaw.ui.signin.RegisterRoute
import one.scary.bellaclaw.ui.signin.SignInRoute

/** The whole app while signed out: sign-in, account creation and the login link confirmation. */
@Composable
fun SignInNavHost(hasPendingLink: Boolean) {
    val navController = rememberNavController()

    NavHost(
        navController = navController,
        startDestination = SignInDestination,
        enterTransition = enterSlide,
        exitTransition = exitSlide,
        popEnterTransition = popEnterSlide,
        popExitTransition = popExitSlide,
        predictivePopEnterTransition = predictivePopEnterSlide,
        predictivePopExitTransition = predictivePopExitSlide,
    ) {
        composable<SignInDestination> { entry ->
            SignInRoute(
                onCreateAccount = { serverUrl ->
                    entry.ifResumed { navController.navigate(RegisterDestination(serverUrl)) }
                },
            )
        }
        composable<RegisterDestination> { entry ->
            RegisterRoute(onBack = { entry.ifResumed { navController.popBackStack() } })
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
