package one.scary.bellaclaw.ui.components

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BakeryDining
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.FitnessCenter
import androidx.compose.material.icons.filled.Flight
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material.icons.filled.LocalFlorist
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Pets
import androidx.compose.material.icons.filled.Savings
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Science
import androidx.compose.material.icons.filled.Sell
import androidx.compose.material.icons.outlined.BakeryDining
import androidx.compose.material.icons.outlined.Code
import androidx.compose.material.icons.outlined.FitnessCenter
import androidx.compose.material.icons.outlined.Flight
import androidx.compose.material.icons.outlined.Lightbulb
import androidx.compose.material.icons.outlined.LocalFlorist
import androidx.compose.material.icons.outlined.MusicNote
import androidx.compose.material.icons.outlined.Pets
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Science
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.ui.graphics.vector.ImageVector
import one.scary.bellaclaw.model.BotIcon

/** Filled: on an avatar, and the picked icon of the grid. */
val BotIcon.imageVector: ImageVector
    get() = when (this) {
        BotIcon.BAKERY_DINING -> Icons.Filled.BakeryDining
        BotIcon.SELL -> Icons.Filled.Sell
        BotIcon.FITNESS_CENTER -> Icons.Filled.FitnessCenter
        BotIcon.SAVINGS -> Icons.Filled.Savings
        BotIcon.SCHOOL -> Icons.Filled.School
        BotIcon.PETS -> Icons.Filled.Pets
        BotIcon.MUSIC_NOTE -> Icons.Filled.MusicNote
        BotIcon.LIGHTBULB -> Icons.Filled.Lightbulb
        BotIcon.CODE -> Icons.Filled.Code
        BotIcon.FLIGHT -> Icons.Filled.Flight
        BotIcon.SCIENCE -> Icons.Filled.Science
        BotIcon.LOCAL_FLORIST -> Icons.Filled.LocalFlorist
    }

/** Outlined: an icon of the grid that is not picked. */
val BotIcon.outlinedImageVector: ImageVector
    get() = when (this) {
        BotIcon.BAKERY_DINING -> Icons.Outlined.BakeryDining
        BotIcon.SELL -> Icons.Outlined.Sell
        BotIcon.FITNESS_CENTER -> Icons.Outlined.FitnessCenter
        BotIcon.SAVINGS -> Icons.Outlined.Savings
        BotIcon.SCHOOL -> Icons.Outlined.School
        BotIcon.PETS -> Icons.Outlined.Pets
        BotIcon.MUSIC_NOTE -> Icons.Outlined.MusicNote
        BotIcon.LIGHTBULB -> Icons.Outlined.Lightbulb
        BotIcon.CODE -> Icons.Outlined.Code
        BotIcon.FLIGHT -> Icons.Outlined.Flight
        BotIcon.SCIENCE -> Icons.Outlined.Science
        BotIcon.LOCAL_FLORIST -> Icons.Outlined.LocalFlorist
    }
