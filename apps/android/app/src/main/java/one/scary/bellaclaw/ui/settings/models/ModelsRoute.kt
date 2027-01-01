package one.scary.bellaclaw.ui.settings.models

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun ModelsRoute(
    onBack: () -> Unit,
    viewModel: ModelsViewModel = viewModel(factory = ModelsViewModel.Factory),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    ModelsScreen(
        state = state,
        events = ModelsEvents(
            onBack = onBack,
            onRetry = viewModel::retry,
            onSelectProvider = viewModel::selectProvider,
            onModel = viewModel::selectModel,
            onEffort = viewModel::selectEffort,
            onServiceTier = viewModel::selectServiceTier,
            onReset = viewModel::resetRole,
        ),
    )
}
