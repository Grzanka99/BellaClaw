package one.scary.bellaclaw.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R

/** Roboto Flex at [width] percent, one entry per weight drawn, so each draws from the axis at its exact value. */
private fun robotoFlex(width: Float, weights: List<Int>): FontFamily = FontFamily(
    weights.map { weight ->
        Font(
            R.font.roboto_flex,
            weight = FontWeight(weight),
            variationSettings = FontVariation.Settings(FontVariation.weight(weight), FontVariation.width(width)),
        )
    },
)

/** The bundled Roboto Flex, cut to its weight and width axes, Latin and Latin Extended. */
private val RobotoFlex = robotoFlex(100f, ((100..1000 step 100) + 550 + 650).sorted())
private val RobotoFlexLoud = robotoFlex(122f, listOf(680))
private val RobotoFlexEmph = robotoFlex(108f, listOf(620))

private val LoudStyle = TextStyle(fontFamily = RobotoFlexLoud, fontWeight = FontWeight(680), letterSpacing = (-0.02).em)
private val EmphStyle = TextStyle(fontFamily = RobotoFlexEmph, fontWeight = FontWeight(620), letterSpacing = (-0.005).em)

/** Large titles: 122 wide at weight 680, on any size, as `typography.displaySmall.loud()`. */
fun TextStyle.loud(): TextStyle = merge(LoudStyle)

/** Names and main actions: 108 wide at weight 620, on any size. */
fun TextStyle.emph(): TextStyle = merge(EmphStyle)

private val Material = Typography()

private fun TextStyle.flex(): TextStyle = copy(fontFamily = RobotoFlex)

/** Material 3 type scale in Roboto Flex, with body text at normal letter spacing. */
internal val BellaClawTypography = Typography(
    displayLarge = Material.displayLarge.flex(),
    displayMedium = Material.displayMedium.flex(),
    displaySmall = Material.displaySmall.flex(),
    headlineLarge = Material.headlineLarge.flex(),
    headlineMedium = Material.headlineMedium.flex(),
    headlineSmall = Material.headlineSmall.flex(),
    titleLarge = Material.titleLarge.flex(),
    titleMedium = Material.titleMedium.flex(),
    titleSmall = Material.titleSmall.flex(),
    bodyLarge = Material.bodyLarge.flex().copy(letterSpacing = 0.sp),
    bodyMedium = Material.bodyMedium.flex().copy(letterSpacing = 0.sp),
    bodySmall = Material.bodySmall.flex().copy(letterSpacing = 0.sp),
    labelLarge = Material.labelLarge.flex(),
    labelMedium = Material.labelMedium.flex(),
    labelSmall = Material.labelSmall.flex(),
)
