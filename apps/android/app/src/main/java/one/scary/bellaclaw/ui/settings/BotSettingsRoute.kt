package one.scary.bellaclaw.ui.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.withResumed
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID

/** [onOpenChat] puts a chat in front of everything: the bot just created, or BellaClaw's once the bot is gone. */
@Composable
fun BotSettingsRoute(
    onBack: () -> Unit,
    onOpenChat: (String) -> Unit,
    viewModel: BotSettingsViewModel = viewModel(factory = BotSettingsViewModel.Factory),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    // Acts once this entry is resumed, so the navigation is not dropped, and acknowledges it in the same step.
    LaunchedEffect(state.isSaved, state.createdChatId) {
        val created = state.createdChatId
        if (state.isSaved || created != null) {
            lifecycle.withResumed {
                if (created == null) {
                    onBack()
                } else {
                    onOpenChat(created)
                }
                viewModel.onDoneHandled()
            }
        }
    }
    LaunchedEffect(state.isMissing) {
        if (state.isMissing) {
            onOpenChat(BELLACLAW_CHAT_ID)
        }
    }
    BotSettingsScreen(
        state = state,
        events = BotSettingsEvents(
            onBack = onBack,
            onRetry = viewModel::retry,
            onSave = viewModel::save,
            onDelete = viewModel::delete,
            onNameChange = viewModel::onNameChange,
            onIconChange = viewModel::onIconChange,
            onModelChange = viewModel::onModelChange,
            onEffortChange = viewModel::onEffortChange,
            onInstructionsChange = viewModel::onInstructionsChange,
            onDescriptionChange = viewModel::onDescriptionChange,
        ),
    )
}
