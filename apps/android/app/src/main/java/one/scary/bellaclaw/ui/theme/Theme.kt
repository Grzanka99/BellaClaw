package one.scary.bellaclaw.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import one.scary.bellaclaw.model.ThemeMode

private val LocalExtraColors = staticCompositionLocalOf { LightExtraColors }
private val LocalStaticColors = staticCompositionLocalOf { LightColors }
private val LocalAccentColors = staticCompositionLocalOf { LightAccentColors }

/**
 * The app's colours, Roboto Flex type and Material 3 Expressive motion: springs fast (0.6, 800) for buttons, switches and
 * ticks, default (0.8, 380) for tiles, rows and what unfolds, slow (0.8, 200) for a screen that opens, as
 * `MaterialTheme.motionScheme`'s spatial specs; colour and opacity take its effects specs, which never bounce.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun BellaClawTheme(
    mode: ThemeMode = ThemeMode.SYSTEM,
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit,
) {
    val dark = mode.isDark()
    val context = LocalContext.current
    val colors = when {
        dynamicColor && dark -> dynamicDarkColorScheme(context)
        dynamicColor -> dynamicLightColorScheme(context)
        dark -> DarkColors
        else -> LightColors
    }
    val extraColors = if (dark) DarkExtraColors else LightExtraColors
    val staticColors = if (dark) DarkColors else LightColors
    val accentColors = when {
        dynamicColor -> AccentColors(amber = colors.primary, lake = colors.primary, iris = colors.primary)
        dark -> DarkAccentColors
        else -> LightAccentColors
    }
    CompositionLocalProvider(
        LocalExtraColors provides extraColors,
        LocalStaticColors provides staticColors,
        LocalAccentColors provides accentColors,
    ) {
        MaterialTheme(
            colorScheme = colors,
            motionScheme = MotionScheme.expressive(),
            typography = BellaClawTypography,
            content = content,
        )
    }
}

/** Whether this mode draws the dark theme on this device now. */
@Composable
fun ThemeMode.isDark(): Boolean = when (this) {
    ThemeMode.SYSTEM -> isSystemInDarkTheme()
    ThemeMode.LIGHT -> false
    ThemeMode.DARK -> true
}

object BellaClawThemeTokens {
    val extraColors: ExtraColors
        @Composable
        @ReadOnlyComposable
        get() = LocalExtraColors.current

    /** The app's own scheme, light or dark, which Dynamic color does not replace. */
    val staticColors: ColorScheme
        @Composable
        @ReadOnlyComposable
        get() = LocalStaticColors.current

    /** Bots' accents by icon; the dynamic primary with Dynamic color. */
    val accentColors: AccentColors
        @Composable
        @ReadOnlyComposable
        get() = LocalAccentColors.current
}
