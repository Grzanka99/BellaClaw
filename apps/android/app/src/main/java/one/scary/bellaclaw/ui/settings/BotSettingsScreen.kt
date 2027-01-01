package one.scary.bellaclaw.ui.settings

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AiModel
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.ui.components.BotAvatar
import one.scary.bellaclaw.ui.components.InnerScreenHead
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.components.OptionList
import one.scary.bellaclaw.ui.components.SegmentedChoice
import one.scary.bellaclaw.ui.components.UnfoldingRow
import one.scary.bellaclaw.ui.components.groupedRowShape
import one.scary.bellaclaw.ui.components.label
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.settings.models.MODEL_LIST_HEIGHT
import one.scary.bellaclaw.ui.theme.BellaClawTheme
import one.scary.bellaclaw.ui.theme.emph
import one.scary.bellaclaw.ui.theme.loud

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

/** A name this long takes the smaller size, so it stays on one line. */
private const val LONG_NAME = 15

/** The main button's fade reaches this far up over the fields. */
private val FADE = 36.dp

/** Brings what a focused field asks for into view clear of the main button's [fade], not only of the button. */
private class ClearOfFade(private val fade: Float) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float =
        super.calculateScrollDistance(offset, size, containerSize - fade)
}

/**
 * New bot, or a bot's settings: its shape large, the name under it, the icons, instructions, description and the model
 * row that unfolds; Create bot or Save fixed at the bottom, above the keyboard. A stored bot also has Delete.
 */
@Composable
fun BotSettingsScreen(state: BotSettingsUiState, events: BotSettingsEvents, modifier: Modifier = Modifier) {
    Scaffold(
        modifier = modifier,
        topBar = { InnerScreenHead(events.onBack) },
    ) { padding ->
        val loadError = state.loadError
        if (state.isLoading || state.isMissing) {
            LoadingContent(Modifier.padding(padding))
        } else if (loadError != null) {
            LoadFailedContent(loadError, events.onRetry, Modifier.padding(padding))
        } else {
            // The fields end above the main button, so a field's cursor never scrolls behind it; its fade lies over them.
            Column(modifier = Modifier.padding(padding).consumeWindowInsets(padding).imePadding().fillMaxSize()) {
                BotFields(state, events, Modifier.weight(1f))
                MainButton(state, events.onSave)
            }
        }
    }
}

/** A scrolling column whose focused fields keep clear of the main button's fade; the lists and fields in it scroll as usual. */
@Composable
private fun FieldsScroll(modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    val inner = LocalBringIntoViewSpec.current
    val fade = with(LocalDensity.current) { FADE.toPx() }
    CompositionLocalProvider(LocalBringIntoViewSpec provides remember(fade) { ClearOfFade(fade) }) {
        Column(modifier = modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            CompositionLocalProvider(LocalBringIntoViewSpec provides inner) {
                content()
            }
        }
    }
}

@Composable
private fun BotFields(state: BotSettingsUiState, events: BotSettingsEvents, modifier: Modifier = Modifier) {
    val enabled = state.isEditable
    val draft = state.draft
    var isDeleteConfirmOpen by rememberSaveable { mutableStateOf(false) }
    var isModelOpen by rememberSaveable { mutableStateOf(false) }
    FieldsScroll(modifier) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BotAvatar(draft.icon, 172.dp)
            NameField(draft.name, events.onNameChange, enabled)
        }
        Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = FADE)) {
            BotIconGrid(
                selected = draft.icon,
                enabled = enabled,
                onSelect = events.onIconChange,
                modifier = Modifier.padding(bottom = 18.dp),
            )
            Column(modifier = Modifier.padding(bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                FieldBox(
                    index = 0,
                    count = 3,
                    label = stringResource(R.string.bot_instructions_label),
                    value = draft.instructions,
                    onValueChange = events.onInstructionsChange,
                    enabled = enabled,
                    placeholder = stringResource(R.string.bot_instructions_placeholder),
                    minLines = 3,
                )
                FieldBox(
                    index = 1,
                    count = 3,
                    label = stringResource(R.string.bot_description_label),
                    value = draft.description,
                    onValueChange = events.onDescriptionChange,
                    enabled = enabled,
                    placeholder = stringResource(R.string.bot_description_help),
                    minLines = 1,
                )
                // A stored bot's model the provider no longer lists still shows, by its id.
                val modelName = state.models.firstOrNull { it.id == draft.model }?.name ?: draft.model
                UnfoldingRow(
                    index = 2,
                    count = 3,
                    title = stringResource(R.string.label_model),
                    value = stringResource(R.string.model_and_effort, modelName, stringResource(draft.effort.label)),
                    expanded = isModelOpen,
                    onExpandedChange = { isModelOpen = it },
                ) {
                    OptionList(
                        options = state.models.map { it.id },
                        selected = draft.model,
                        label = { id -> state.models.firstOrNull { it.id == id }?.name ?: id },
                        onSelect = events.onModelChange,
                        enabled = enabled,
                        modifier = Modifier.heightIn(max = MODEL_LIST_HEIGHT).verticalScroll(rememberScrollState()),
                    )
                    if (state.efforts.isNotEmpty()) {
                        SegmentedChoice(
                            options = state.efforts,
                            selected = draft.effort,
                            name = stringResource(R.string.label_effort),
                            label = { stringResource(it.label) },
                            onSelect = events.onEffortChange,
                            enabled = enabled,
                        )
                    }
                }
            }
            if (!state.isNew) {
                OutlinedButton(
                    onClick = { isDeleteConfirmOpen = true },
                    enabled = enabled,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                ) {
                    Text(stringResource(R.string.bot_delete))
                }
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

/** The name, large and centred under the shape; a long one takes a smaller size. */
@Composable
private fun NameField(name: String, onNameChange: (String) -> Unit, enabled: Boolean) {
    val colors = MaterialTheme.colorScheme
    var size = 34.sp
    if (name.trim().length > LONG_NAME) {
        size = 20.sp
    }
    val style = MaterialTheme.typography.displaySmall.copy(fontSize = size, lineHeight = 44.sp, textAlign = TextAlign.Center, color = colors.onSurface).loud()
    BasicTextField(
        value = name,
        onValueChange = onNameChange,
        enabled = enabled,
        singleLine = true,
        textStyle = style,
        cursorBrush = SolidColor(colors.primary),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        decorationBox = { field ->
            Box(contentAlignment = Alignment.Center) {
                if (name.isEmpty()) {
                    Text(stringResource(R.string.label_name), style = style.copy(color = colors.outline), maxLines = 1)
                }
                field()
            }
        },
    )
}

/** A text field in a group's row, with its [label] above it and the [placeholder] while it is empty. */
@Composable
private fun FieldBox(
    index: Int,
    count: Int,
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    enabled: Boolean,
    placeholder: String,
    minLines: Int,
) {
    val colors = MaterialTheme.colorScheme
    val style = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface, lineHeight = 24.sp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(groupedRowShape(index, count))
            .background(colors.surfaceContainer)
            .padding(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 14.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            label,
            style = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold),
            color = colors.onSurfaceVariant,
        )
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            textStyle = style,
            minLines = minLines,
            cursorBrush = SolidColor(colors.primary),
            modifier = Modifier.fillMaxWidth(),
            decorationBox = { field ->
                Box {
                    if (value.isEmpty()) {
                        Text(placeholder, style = style.copy(color = colors.onSurfaceVariant.copy(alpha = 0.8f)))
                    }
                    field()
                }
            },
        )
    }
}

/** Create bot or Save over a fade of the screen's colour, with why the last try was refused above it. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun MainButton(state: BotSettingsUiState, onSave: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    Column(
        modifier = modifier
            .fillMaxWidth()
            .drawBehind {
                // the fade reaches up over the fields' last FADE
                val fade = FADE.toPx()
                drawRect(
                    Brush.verticalGradient(0f to Color.Transparent, 1f to colors.surface, startY = -fade, endY = 0f),
                    topLeft = Offset(0f, -fade),
                    size = Size(size.width, fade),
                )
                drawRect(colors.surface)
            }
            .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
    ) {
        val error = state.saveError
        AnimatedVisibility(
            visible = error != null,
            enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
            exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
        ) {
            Text(
                error?.text().orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = colors.error,
                modifier = Modifier.padding(start = 8.dp, end = 8.dp, bottom = 12.dp),
            )
        }
        Button(
            onClick = onSave,
            enabled = state.canSave,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier.fillMaxWidth().height(64.dp),
        ) {
            if (state.isSaving) {
                CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.5.dp, color = colors.onSurfaceVariant)
            } else if (state.isNew) {
                Text(stringResource(R.string.bot_create), style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp).emph())
            } else {
                Text(stringResource(R.string.action_save), style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp).emph())
            }
        }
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
                models = previewModels,
                efforts = listOf(Effort.LOW, Effort.MEDIUM, Effort.HIGH),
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
                efforts = listOf(Effort.LOW, Effort.MEDIUM, Effort.HIGH),
                canSave = true,
            ),
            events = previewEvents,
        )
    }
}
