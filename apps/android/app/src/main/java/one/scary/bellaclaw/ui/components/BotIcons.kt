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
import androidx.compose.ui.graphics.vector.ImageVector
import one.scary.bellaclaw.model.BotIcon

/** Filled, as on an avatar and in the icon grid. */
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
