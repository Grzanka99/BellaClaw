package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ChatProvider
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.components.OptionList
import one.scary.bellaclaw.ui.components.SegmentedChoice
import one.scary.bellaclaw.ui.components.label

class ModelPickerEvents(
    val onModel: (providerId: String, model: String) -> Unit,
    val onEffort: (Effort) -> Unit,
    val onRetry: () -> Unit,
    val onDismiss: () -> Unit,
)

/**
 * The model line under a plain chat's title: the chat's model and effort, or "Choose model" while the picker is open
 * or no model is known yet. A tap opens or closes the picker with [onToggle].
 */
@Composable
fun ModelLine(picker: ModelPickerState, isOpen: Boolean, onToggle: () -> Unit) {
    val selection = picker.selection
    val model = selection?.let { picked ->
        picker.providers.valueOrNull?.firstOrNull { it.id == picked.providerId }?.models?.firstOrNull { it.id == picked.model }?.name
    }
    val line = if (isOpen || selection == null || model == null) {
        stringResource(R.string.picker_choose)
    } else {
        stringResource(R.string.picker_line, model, stringResource(selection.effort.label))
    }
    val turn by animateFloatAsState(if (isOpen) HALF_TURN else 0f, MaterialTheme.motionScheme.defaultSpatialSpec(), label = "model chevron")
    val description = stringResource(R.string.action_choose_model)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable(role = Role.Button, onClickLabel = description, onClick = onToggle),
    ) {
        val motion = MaterialTheme.motionScheme
        AnimatedContent(
            targetState = line,
            transitionSpec = { fadeIn(motion.defaultEffectsSpec()) togetherWith fadeOut(motion.fastEffectsSpec()) },
            label = "model line",
            modifier = Modifier.weight(1f, fill = false),
        ) { text ->
            Text(
                text = text,
                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Icon(
            Icons.Outlined.ExpandMore,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(20.dp).rotate(turn),
        )
    }
}

/**
 * The picker that opens under a plain chat's bar: the providers usable now as a connected choice, opening on the
 * chat's model's provider; that provider's models; the model's efforts. A tap applies at once. Loading, or the error
 * with Retry, until a list is held; a line says when no provider is connected. Only the models scroll, opening on the
 * picked one.
 */
@Composable
fun ModelPickerPanel(state: ModelPickerState, events: ModelPickerEvents, modifier: Modifier = Modifier) {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp)
            .clip(RoundedCornerShape(28.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(12.dp),
    ) {
        when (val providers = state.providers) {
            Loadable.Loading -> LoadingContent(Modifier.height(160.dp))
            is Loadable.Failed -> LoadFailedContent(providers.error, events.onRetry)
            is Loadable.Loaded -> PickerContent(providers.value, state, events)
        }
    }
}

@Composable
private fun PickerContent(providers: List<ChatProvider>, state: ModelPickerState, events: ModelPickerEvents) {
    // Which provider's models show: the one chosen here, else the picked model's, else the first. Choosing one picks no model.
    var chosenId by rememberSaveable { mutableStateOf<String?>(null) }
    val shownId = chosenId ?: state.selection?.providerId
    val provider = providers.firstOrNull { it.id == shownId } ?: providers.firstOrNull()
    if (provider == null) {
        Text(
            stringResource(R.string.picker_no_provider),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(8.dp),
        )
        return
    }
    val providerName = stringResource(R.string.label_provider)
    SegmentedChoice(
        options = providers,
        selected = provider,
        label = { it.id },
        onSelect = { chosenId = it.id },
        modifier = Modifier.semantics { contentDescription = providerName },
    )
    key(provider.id) {
        ProviderModels(provider, state, events)
    }
    val selection = state.selection
    if (selection != null && state.efforts.isNotEmpty()) {
        val name = stringResource(R.string.label_effort)
        SegmentedChoice(
            options = state.efforts,
            selected = selection.effort,
            label = { stringResource(it.label) },
            onSelect = events.onEffort,
            modifier = Modifier.semantics { contentDescription = name },
        )
    }
}

/** The [provider]'s models, opening on the picked model when it is one of them; only this list scrolls. */
@Composable
private fun ProviderModels(provider: ChatProvider, state: ModelPickerState, events: ModelPickerEvents) {
    val picked = provider.models.firstOrNull { provider.id == state.selection?.providerId && it.id == state.selection.model }
    val scroll = rememberScrollState()
    val row = with(LocalDensity.current) { (MODEL_ROW + 3.dp).roundToPx() }
    val room = with(LocalDensity.current) { MODELS_HEIGHT.roundToPx() }
    // Once: the picked row in the middle. Later picks leave the scroll alone.
    LaunchedEffect(scroll) {
        val index = provider.models.indexOf(picked)
        if (index > 0) {
            scroll.scrollTo(index * row - (room - row) / 2)
        }
    }
    OptionList(
        options = provider.models,
        selected = picked,
        label = { it.name },
        onSelect = { events.onModel(provider.id, it.id) },
        modifier = Modifier
            .heightIn(max = MODELS_HEIGHT)
            .clip(RoundedCornerShape(20.dp))
            .verticalScroll(scroll),
    )
}

private val MODEL_ROW = 50.dp
private val MODELS_HEIGHT = 234.dp
private const val HALF_TURN = 180f
