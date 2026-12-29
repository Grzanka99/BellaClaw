package one.scary.bellaclaw.ui.settings.memories

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun MemoriesRoute(
    onBack: () -> Unit,
    viewModel: MemoriesViewModel = viewModel(factory = MemoriesViewModel.Factory),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    // The dialog takes Back first itself; then Back closes the sheet, then the screen.
    BackHandler(enabled = state.selected != null) {
        viewModel.close()
    }
    MemoriesScreen(
        state = state,
        onBack = onBack,
        onRetry = viewModel::retry,
        onSelect = viewModel::select,
        onStep = viewModel::step,
        onClose = viewModel::close,
        onForget = viewModel::openForget,
        onConfirmForget = viewModel::confirmForget,
        onDismissForget = viewModel::dismissForget,
    )
}
