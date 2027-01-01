package one.scary.bellaclaw.ui.settings.personality

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.components.GroupedRow
import one.scary.bellaclaw.ui.components.GroupedRows
import one.scary.bellaclaw.ui.components.InnerScreenHead
import one.scary.bellaclaw.ui.components.InnerScreenTitle
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.components.SectionHeader
import one.scary.bellaclaw.ui.components.ToggleSwitch
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.theme.BellaClawTheme

@Composable
fun PersonalityScreen(
    state: PersonalityUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onSave: () -> Unit,
    onBellaClawChange: (String) -> Unit,
    onUseInChatsChange: (Boolean) -> Unit,
    onChatsChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Scaffold(
        modifier = modifier,
        topBar = {
            InnerScreenHead(onBack) {
                if (state.isSaving) {
                    CircularProgressIndicator(modifier = Modifier.padding(horizontal = 16.dp).size(20.dp), strokeWidth = 2.dp)
                } else {
                    TextButton(onClick = onSave, enabled = state.canSave) {
                        Text(stringResource(R.string.action_save))
                    }
                }
            }
        },
    ) { padding ->
        val loadError = state.loadError
        if (state.isLoading) {
            LoadingContent(Modifier.padding(padding))
        } else if (loadError != null) {
            LoadFailedContent(loadError, onRetry, Modifier.padding(padding))
        } else {
            PersonalityFields(
                state = state,
                onBellaClawChange = onBellaClawChange,
                onUseInChatsChange = onUseInChatsChange,
                onChatsChange = onChatsChange,
                // Only the head's height: the fields scroll under the navigation bar, and above the keyboard.
                modifier = Modifier
                    .padding(top = padding.calculateTopPadding())
                    .consumeWindowInsets(PaddingValues(top = padding.calculateTopPadding())),
            )
        }
    }
}

@Composable
private fun PersonalityFields(
    state: PersonalityUiState,
    onBellaClawChange: (String) -> Unit,
    onUseInChatsChange: (Boolean) -> Unit,
    onChatsChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val enabled = !state.isSaving && !state.isSaved
    Column(
        modifier = modifier
            .imePadding()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding(),
    ) {
        InnerScreenTitle(stringResource(R.string.personality_title))
        state.saveError?.let { error ->
            Text(
                error.text(),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
        SectionHeader(stringResource(R.string.bellaclaw_name))
        OutlinedTextField(
            value = state.bellaClaw,
            onValueChange = onBellaClawChange,
            enabled = enabled,
            label = { Text(stringResource(R.string.personality_bellaclaw_label)) },
            minLines = 4,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        SectionHeader(stringResource(R.string.home_chats))
        GroupedRows(modifier = Modifier.padding(horizontal = 16.dp)) {
            GroupedRow(
                index = 0,
                count = 1,
                title = stringResource(R.string.personality_use_in_chats),
                supporting = {
                    if (state.useInChats) {
                        Text(stringResource(R.string.personality_use_in_chats_on))
                    } else {
                        Text(stringResource(R.string.personality_use_in_chats_off))
                    }
                },
                trailing = { ToggleSwitch(checked = state.useInChats, onCheckedChange = null, enabled = enabled) },
                action = Modifier.toggleable(
                    value = state.useInChats,
                    onValueChange = onUseInChatsChange,
                    enabled = enabled,
                    role = Role.Switch,
                ),
            )
        }
        OutlinedTextField(
            value = state.chats,
            onValueChange = onChatsChange,
            enabled = enabled,
            label = { Text(stringResource(R.string.personality_chats_label)) },
            placeholder = {
                Text(stringResource(R.string.personality_chats_placeholder), fontStyle = FontStyle.Italic)
            },
            supportingText = {
                if (state.useInChats) {
                    Text(stringResource(R.string.personality_chats_help_on))
                } else {
                    Text(stringResource(R.string.personality_chats_help_off))
                }
            },
            minLines = 3,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
    }
}

@Preview
@Composable
private fun PersonalityScreenPreview() {
    BellaClawTheme {
        PersonalityScreen(
            state = PersonalityUiState(isLoading = false, bellaClaw = "You are BellaClaw.", useInChats = false, canSave = true),
            onBack = {},
            onRetry = {},
            onSave = {},
            onBellaClawChange = {},
            onUseInChatsChange = {},
            onChatsChange = {},
        )
    }
}
