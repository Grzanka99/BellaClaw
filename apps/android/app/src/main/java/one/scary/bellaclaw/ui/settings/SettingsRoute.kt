package one.scary.bellaclaw.ui.settings

import android.content.Intent
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun SettingsRoute(
    onBack: () -> Unit,
    onOpenModels: () -> Unit,
    onOpenPersonality: () -> Unit,
    onOpenMemories: () -> Unit,
    viewModel: SettingsViewModel = viewModel(factory = SettingsViewModel.Factory),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    SettingsScreen(
        state = state,
        events = SettingsEvents(
            onBack = onBack,
            onOpenModels = onOpenModels,
            onOpenPersonality = onOpenPersonality,
            onOpenMemories = onOpenMemories,
            onSelectThemeMode = viewModel::selectThemeMode,
            onDynamicColorChange = viewModel::setDynamicColor,
            onOpenNotifications = {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                context.startActivity(intent)
            },
            onSignOut = viewModel::signOut,
            onUpdate = viewModel::update,
            onRetryUpdate = viewModel::retryUpdate,
            onUpdateServer = viewModel::updateServer,
        ),
    )
}
