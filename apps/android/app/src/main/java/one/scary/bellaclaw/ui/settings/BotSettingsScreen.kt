package one.scary.bellaclaw.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AiModel
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.ui.components.BackTopBar
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.components.OptionDropdown
import one.scary.bellaclaw.ui.components.label
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.theme.BellaClawTheme

class BotSettingsEvents(
    val onBack: () -> Unit,
    val onRetry: () -> Unit,
    val onSave: () -> Unit,
    val onDelete: () -> Unit,
    val onNameChange: (String) -> Unit,
    val onIconChange: (BotIcon) -> Unit,
    val onModelChange: (String) -> Unit,
    val onEffortChange: (Effort) -> Unit,
    val onInstructionsChange: (String) -> Unit,
    val onDescriptionChange: (String) -> Unit,
)

/** New bot, with Create in the bar, or a bot's settings, with Save in the bar and Delete at the bottom. */
@Composable
fun BotSettingsScreen(state: BotSettingsUiState, events: BotSettingsEvents, modifier: Modifier = Modifier) {
    Scaffold(
        modifier = modifier,
        topBar = {
            val title = if (state.isNew) stringResource(R.string.action_new_bot) else state.title
            BackTopBar(title, events.onBack) {
                if (state.isSaving) {
                    CircularProgressIndicator(modifier = Modifier.padding(horizontal = 16.dp).size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = events.onSave, enabled = state.canSave) {
                        if (state.isNew) {
                            Text(stringResource(R.string.action_create))
                        } else {
                            Text(stringResource(R.string.action_save))
                        }
                    }
                }
            }
        },
    ) { padding ->
        val loadError = state.loadError
        if (state.isLoading || state.isMissing) {
            LoadingContent(Modifier.padding(padding))
        } else if (loadError != null) {
            LoadFailedContent(loadError, events.onRetry, Modifier.padding(padding))
        } else {
            BotFields(state, events, Modifier.padding(padding).consumeWindowInsets(padding))
        }
    }
}

@Composable
private fun BotFields(state: BotSettingsUiState, events: BotSettingsEvents, modifier: Modifier = Modifier) {
    val enabled = state.isEditable
    val draft = state.draft
    var isDeleteConfirmOpen by rememberSaveable { mutableStateOf(false) }
    Column(
        modifier = modifier
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        state.saveError?.let { error ->
            Text(error.text(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
        }
        OutlinedTextField(
            value = draft.name,
            onValueChange = events.onNameChange,
            enabled = enabled,
            label = { Text(stringResource(R.string.label_name)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        BotIconGrid(selected = draft.icon, position = state.position, enabled = enabled, onSelect = events.onIconChange)
        // A stored bot's model the provider no longer lists still shows, by its id.
        OptionDropdown(
            label = stringResource(R.string.label_model),
            options = state.models.map { it.id },
            selected = draft.model,
            optionText = { id -> state.models.firstOrNull { it.id == id }?.name ?: id },
            onSelect = events.onModelChange,
            enabled = enabled,
        )
        val effortLabels = Effort.entries.associateWith { stringResource(it.label) }
        OptionDropdown(
            label = stringResource(R.string.label_effort),
            options = state.efforts,
            selected = draft.effort,
            optionText = { effortLabels.getValue(it) },
            onSelect = events.onEffortChange,
            enabled = enabled,
        )
        OutlinedTextField(
            value = draft.instructions,
            onValueChange = events.onInstructionsChange,
            enabled = enabled,
            label = { Text(stringResource(R.string.bot_instructions_label)) },
            placeholder = { Text(stringResource(R.string.bot_instructions_placeholder)) },
            minLines = 5,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = draft.description,
            onValueChange = events.onDescriptionChange,
            enabled = enabled,
            label = { Text(stringResource(R.string.bot_description_label)) },
            supportingText = { Text(stringResource(R.string.bot_description_help)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (!state.isNew) {
            OutlinedButton(
                onClick = { isDeleteConfirmOpen = true },
                enabled = enabled,
                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(stringResource(R.string.bot_delete))
            }
        }
    }
    if (isDeleteConfirmOpen) {
        AlertDialog(
            onDismissRequest = { isDeleteConfirmOpen = false },
            title = { Text(stringResource(R.string.list_delete_title, state.title)) },
            text = { Text(stringResource(R.string.bot_delete_text)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        isDeleteConfirmOpen = false
                        events.onDelete()
                    },
                ) {
                    Text(stringResource(R.string.bot_delete))
                }
            },
            dismissButton = { TextButton(onClick = { isDeleteConfirmOpen = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

private val previewEvents = BotSettingsEvents({}, {}, {}, {}, {}, {}, {}, {}, {}, {})
private val previewModels = listOf(
    AiModel("kimi-k3.1-pro", "Kimi K3.1 Pro", listOf(Effort.LOW, Effort.MEDIUM, Effort.HIGH)),
    AiModel("glm-5", "GLM 5", listOf(Effort.LOW, Effort.HIGH)),
)

@Preview
@Composable
private fun NewBotPreview() {
    BellaClawTheme {
        BotSettingsScreen(
            state = BotSettingsUiState(
                isLoading = false,
                draft = BotDraft(name = "Fitness coach", icon = BotIcon.FITNESS_CENTER, model = "kimi-k3.1-pro"),
                position = 2,
                models = previewModels,
            ),
            events = previewEvents,
        )
    }
}

@Preview
@Composable
private fun BotSettingsPreview() {
    BellaClawTheme {
        BotSettingsScreen(
            state = BotSettingsUiState(
                isNew = false,
                isLoading = false,
                title = "Cook",
                draft = BotDraft(
                    name = "Cook",
                    model = "kimi-k3.1-pro",
                    instructions = "You help me cook at home. Suggest recipes from what I have in the fridge.",
                    description = "Recipes and meal plans.",
                ),
                models = previewModels,
                canSave = true,
            ),
            events = previewEvents,
        )
    }
}
