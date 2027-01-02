package one.scary.bellaclaw.ui.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import one.scary.bellaclaw.ui.signin.LinkRoute
import one.scary.bellaclaw.ui.signin.RegisterRoute
import one.scary.bellaclaw.ui.signin.SignInRoute

/**
 * The whole app while signed out: sign-in, account creation and the login link confirmation. Account creation grows
 * out of its button and shrinks back into it ([GrowingScreen]); the login link's screen fades.
 */
@Composable
fun SignInNavHost(hasPendingLink: Boolean) {
    val navController = rememberNavController()
    val origins = remember { ScreenOrigins() }

    CompositionLocalProvider(LocalScreenOrigins provides origins) {
        NavHost(
            navController = navController,
            startDestination = SignInDestination,
            enterTransition = screenEnter,
            exitTransition = screenExit,
            predictivePopEnterTransition = { screenEnter() },
            predictivePopExitTransition = { screenExit() },
        ) {
            composable<SignInDestination> { entry ->
                SignInRoute(
                    onCreateAccount = { serverUrl ->
                        navController.ifOnTop(entry) { navController.navigate(RegisterDestination(serverUrl)) }
                    },
                )
            }
            composable<RegisterDestination> { entry ->
                GrowingScreen(OpenedFrom.CREATE_ACCOUNT, isUnderTop = { navController.isUnderTop(entry) }) {
                    RegisterRoute(onBack = { navController.ifOnTop(entry) { navController.popBackStack() } })
                }
            }
            composable<LinkDestination> {
                LinkRoute(onClose = { navController.popBackStack<LinkDestination>(inclusive = true) })
            }
        }
    }
    PendingLinkEffect(navController, hasPendingLink)
}
