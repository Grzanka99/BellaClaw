package one.scary.bellaclaw.ui.settings.models

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.AiModel
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.ServiceTier
import one.scary.bellaclaw.ui.components.GroupedRows
import one.scary.bellaclaw.ui.components.InnerScreenHead
import one.scary.bellaclaw.ui.components.InnerScreenTitle
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.components.OptionList
import one.scary.bellaclaw.ui.components.SegmentedChoice
import one.scary.bellaclaw.ui.components.TonalButton
import one.scary.bellaclaw.ui.components.UnfoldingRow
import one.scary.bellaclaw.ui.components.label
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.theme.BellaClawTheme

class ModelsEvents(
    val onBack: () -> Unit,
    val onRetry: () -> Unit,
    val onSelectProvider: (String) -> Unit,
    val onModel: (ModelRole, String) -> Unit,
    val onEffort: (ModelRole, Effort?) -> Unit,
    val onServiceTier: (ModelRole, ServiceTier) -> Unit,
    val onReset: (ModelRole) -> Unit,
)

/** A role's effort label; null is the model's own default. */
@StringRes
private fun effortLabel(effort: Effort?): Int = effort?.label ?: R.string.effort_default

/** An option list this tall at most scrolls within itself. */
internal val MODEL_LIST_HEIGHT = 262.dp

/** The provider as a segmented choice, then a row per role that unfolds in place to choose its model, effort and tier. */
@Composable
fun ModelsScreen(state: ModelsUiState, events: ModelsEvents, modifier: Modifier = Modifier) {
    Scaffold(
        modifier = modifier,
        topBar = { InnerScreenHead(events.onBack) },
    ) { padding ->
        val loadError = state.loadError
        if (state.isLoading) {
            LoadingContent(Modifier.padding(padding))
        } else if (loadError != null) {
            LoadFailedContent(loadError, events.onRetry, Modifier.padding(padding))
        } else {
            // The roles open by name, kept across a configuration change.
            var open by rememberSaveable { mutableStateOf(listOf<String>()) }
            // The rows scroll under the navigation bar, edge to edge.
            Column(modifier = Modifier.padding(top = padding.calculateTopPadding()).verticalScroll(rememberScrollState())) {
                InnerScreenTitle(stringResource(R.string.models_title))
                Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 22.dp).navigationBarsPadding()) {
                    SegmentedChoice(
                        options = state.providers,
                        selected = state.providerId,
                        name = stringResource(R.string.label_provider),
                        label = { it },
                        onSelect = events.onSelectProvider,
                        enabled = !state.isChanging,
                        modifier = Modifier.padding(bottom = 18.dp),
                    )
                    ChangeStatus(state.isChanging, state.changeError)
                    GroupedRows {
                        state.roles.forEachIndexed { index, row ->
                            RoleRowView(
                                row = row,
                                index = index,
                                count = state.roles.size,
                                models = state.models,
                                enabled = !state.isChanging,
                                expanded = row.role.name in open,
                                onExpandedChange = { expanded ->
                                    if (expanded) {
                                        open = open + row.role.name
                                    } else {
                                        open = open - row.role.name
                                    }
                                },
                                events = events,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoleRowView(
    row: RoleRow,
    index: Int,
    count: Int,
    models: List<AiModel>,
    enabled: Boolean,
    expanded: Boolean,
    onExpandedChange: (Boolean) -> Unit,
    events: ModelsEvents,
) {
    val effort = stringResource(effortLabel(row.effort))
    // The default tier is left out, as most models take none.
    var value = stringResource(R.string.model_and_effort, row.modelName, effort)
    if (row.serviceTier != ServiceTier.DEFAULT) {
        value = stringResource(R.string.model_effort_and_tier, row.modelName, effort, stringResource(row.serviceTier.label))
    }
    UnfoldingRow(
        index = index,
        count = count,
        title = stringResource(row.role.label),
        value = value,
        expanded = expanded,
        onExpandedChange = onExpandedChange,
    ) {
        // A model the provider no longer lists is picked nowhere; the row's value still names it.
        OptionList(
            options = models.map { it.id },
            selected = row.model,
            label = { id -> models.firstOrNull { it.id == id }?.name ?: id },
            onSelect = { events.onModel(row.role, it) },
            enabled = enabled,
            modifier = Modifier.heightIn(max = MODEL_LIST_HEIGHT).verticalScroll(rememberScrollState()),
        )
        SegmentedChoice(
            options = row.efforts,
            selected = row.effort,
            name = stringResource(R.string.label_effort),
            label = { stringResource(effortLabel(it)) },
            onSelect = { events.onEffort(row.role, it) },
            enabled = enabled,
        )
        if (row.showsServiceTier) {
            SegmentedChoice(
                options = ServiceTier.entries,
                selected = row.serviceTier,
                name = stringResource(R.string.label_service_tier),
                label = { stringResource(it.label) },
                onSelect = { events.onServiceTier(row.role, it) },
                enabled = enabled,
            )
        }
        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            TonalButton(stringResource(R.string.action_reset_default), { events.onReset(row.role) }, enabled = enabled)
        }
    }
}

/** A change the server is verifying, or why it refused the last one; the roles under it slide as it comes and goes. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ChangeStatus(isChanging: Boolean, error: AccountError?) {
    val motion = MaterialTheme.motionScheme
    AnimatedVisibility(
        visible = isChanging || error != null,
        enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
        exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
    ) {
        Column(modifier = Modifier.padding(start = 4.dp, end = 4.dp, bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (isChanging) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                Text(
                    stringResource(R.string.models_verifying),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else if (error != null) {
                Text(error.text(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            }
        }
    }
}

@Preview
@Composable
private fun ModelsScreenPreview() {
    BellaClawTheme {
        ModelsScreen(
            state = ModelsUiState(
                isLoading = false,
                providers = listOf("opencode-go", "openai-codex"),
                providerId = "opencode-go",
                models = listOf(AiModel("haiku", "Claude Haiku 5.5", listOf(Effort.LOW, Effort.HIGH)), AiModel("gpt", "GPT 5.5", listOf(Effort.HIGH), true)),
                roles = listOf(
                    RoleRow(ModelRole.UTILITY, "haiku", "Claude Haiku 5.5", null, ServiceTier.DEFAULT, listOf(null, Effort.LOW, Effort.HIGH), false),
                    RoleRow(ModelRole.SPECIALIST_ACCURATE, "gpt", "GPT 5.5", Effort.HIGH, ServiceTier.FLEX, listOf(null, Effort.HIGH), true),
                ),
                isChanging = true,
            ),
            events = ModelsEvents({}, {}, {}, { _, _ -> }, { _, _ -> }, { _, _ -> }, {}),
        )
    }
}
