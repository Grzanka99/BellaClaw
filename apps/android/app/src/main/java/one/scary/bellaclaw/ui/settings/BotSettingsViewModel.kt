package one.scary.bellaclaw.ui.settings

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.toRoute
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import one.scary.bellaclaw.data.ChatRepository
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.Bot
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.CreateBotResult
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.ModelChoice
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.ModelSettings
import one.scary.bellaclaw.ui.appContainer
import one.scary.bellaclaw.ui.navigation.BotSettingsDestination

/**
 * The New bot screen when [chatId] is null, else the settings of the bot [chatId]. Edits a draft kept in
 * [savedStateHandle] across process death; nothing is stored until [save] creates the bot or stores its settings.
 */
class BotSettingsViewModel(
    private val chatId: String?,
    private val chatRepository: ChatRepository,
    private val settingsRepository: SettingsRepository,
    savedStateHandle: SavedStateHandle,
) : ViewModel() {
    private data class Request(
        val isRunning: Boolean = false,
        val error: AccountError? = null,
        val isSaved: Boolean = false,
        val createdChatId: String? = null,
    )

    private val draft = savedStateHandle.getMutableStateFlow<BotDraft?>(DRAFT_KEY, null)
    private val request = MutableStateFlow(Request())

    /** The stored bot, loading until the list is read; null once the list has no such bot, and on New bot. */
    private val bot: Flow<Loadable<Bot?>> = if (chatId == null) {
        flowOf(Loadable.Loaded(null))
    } else {
        chatRepository.chat(chatId)
            .map { chat ->
                val bot: Bot? = if (chat is Bot) chat else null
                Loadable.Loaded(bot)
            }
            .onStart<Loadable<Bot?>> { emit(Loadable.Loading) }
    }

    val uiState: StateFlow<BotSettingsUiState> = combine(
        bot,
        chatRepository.bots,
        settingsRepository.settings,
        draft,
        request,
    ) { bot, bots, settings, draft, request ->
        val isNew = chatId == null
        val models = when (val loaded = settings.models) {
            Loadable.Loading -> return@combine BotSettingsUiState(isNew = isNew)
            is Loadable.Failed -> return@combine BotSettingsUiState(isNew = isNew, isLoading = false, loadError = loaded.error)
            is Loadable.Loaded -> loaded.value
        }
        if (bot == Loadable.Loading) {
            return@combine BotSettingsUiState(isNew = isNew)
        }
        val stored = bot.valueOrNull
        if (!isNew && stored == null) {
            return@combine BotSettingsUiState(isNew = false, isLoading = false, isMissing = true)
        }
        val saved = stored?.toDraft() ?: newDraft(models)
        val shown = draft ?: saved
        val isFilled = shown.name.isNotBlank() && shown.instructions.isNotBlank() && shown.description.isNotBlank()
        BotSettingsUiState(
            isNew = isNew,
            isLoading = false,
            title = stored?.name.orEmpty(),
            draft = shown,
            position = if (stored == null) bots.size else bots.indexOfFirst { it.id == stored.id }.coerceAtLeast(0),
            models = models.models,
            efforts = if (shown.providerId == models.providerId) {
                models.models
            } else {
                settings.chatModels.valueOrNull?.firstOrNull { it.id == shown.providerId }?.models
            }?.firstOrNull { it.id == shown.model }?.efforts.orEmpty(),
            canSave = isFilled && (isNew || shown != saved) && !request.isRunning,
            isSaving = request.isRunning,
            saveError = request.error,
            isSaved = request.isSaved,
            createdChatId = request.createdChatId,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), BotSettingsUiState(isNew = chatId == null))

    fun retry() {
        settingsRepository.reloadModels()
    }

    fun onNameChange(text: String) {
        edit { it.copy(name = text) }
    }

    fun onIconChange(icon: BotIcon) {
        edit { it.copy(icon = icon) }
    }

    /** Picks [model] of the account's provider; the effort stays if the model supports it. */
    fun onModelChange(model: String) {
        val models = settingsRepository.settings.value.models.valueOrNull ?: return
        val efforts = models.models.firstOrNull { it.id == model }?.efforts.orEmpty()
        edit { it.copy(providerId = models.providerId, model = model, effort = effortOf(it.effort, efforts)) }
    }

    fun onEffortChange(effort: Effort) {
        edit { it.copy(effort = effort) }
    }

    fun onInstructionsChange(text: String) {
        edit { it.copy(instructions = text) }
    }

    fun onDescriptionChange(text: String) {
        edit { it.copy(description = text) }
    }

    /** Creates the bot, or stores the bot's settings; a refusal keeps the draft and shows why. */
    fun save() {
        val state = uiState.value
        if (!state.canSave) {
            return
        }
        val shown = state.draft
        val name = shown.name.trim()
        val instructions = shown.instructions.trim()
        val description = shown.description.trim()
        val model = ModelChoice(shown.providerId, shown.model, shown.effort)
        request.value = Request(isRunning = true)
        viewModelScope.launch {
            if (chatId == null) {
                when (val result = chatRepository.createBot(name, shown.icon, description, instructions, model)) {
                    is CreateBotResult.Created -> {
                        draft.value = null
                        request.value = Request(createdChatId = result.chatId)
                    }
                    is CreateBotResult.Failed -> request.value = Request(error = result.error)
                }
            } else {
                val error = chatRepository.changeBot(Bot(chatId, name, shown.icon, description, instructions, model))
                if (error == null) {
                    draft.value = null
                    request.value = Request(isSaved = true)
                } else {
                    request.value = Request(error = error)
                }
            }
        }
    }

    /** Deletes the bot with its history; once the list no longer has it, the screen is [BotSettingsUiState.isMissing]. */
    fun delete() {
        if (chatId == null || request.value.isRunning) {
            return
        }
        request.value = Request(isRunning = true)
        viewModelScope.launch {
            val error = chatRepository.deleteBot(chatId)
            request.value = Request(error = error)
        }
    }

    /** The screen acted on [BotSettingsUiState.isSaved] or [BotSettingsUiState.createdChatId]. */
    fun onDoneHandled() {
        request.value = Request()
    }

    /** Edits start from what the screen shows; none is taken while a request runs or after it succeeded. */
    private fun edit(change: (BotDraft) -> BotDraft) {
        val state = uiState.value
        if (!state.isEditable) {
            return
        }
        draft.value = change(state.draft)
    }

    companion object {
        private const val DRAFT_KEY = "botDraft"

        val Factory = viewModelFactory {
            initializer {
                val container = appContainer()
                val savedStateHandle = createSavedStateHandle()
                BotSettingsViewModel(
                    chatId = savedStateHandle.toRoute<BotSettingsDestination>().chatId,
                    chatRepository = container.chatRepository,
                    settingsRepository = container.settingsRepository,
                    savedStateHandle = savedStateHandle,
                )
            }
        }
    }
}

private fun Bot.toDraft() = BotDraft(name, icon, model.providerId, model.model, model.effort, instructions, description)

/** A new bot starts on the account's provider and Main's model at Main's effort, or for the model's default the effort [effortOf] picks. */
private fun newDraft(models: ModelSettings): BotDraft {
    val main = models.roles.getValue(ModelRole.MAIN)
    val efforts = models.models.firstOrNull { it.id == main.model }?.efforts.orEmpty()
    return BotDraft(providerId = models.providerId, model = main.model, effort = main.effort ?: effortOf(null, efforts))
}

/** [wanted] if [efforts] lists it, else MEDIUM if listed, else the first; a bot always stores a concrete effort. */
private fun effortOf(wanted: Effort?, efforts: List<Effort>): Effort =
    wanted?.takeIf { it in efforts } ?: Effort.MEDIUM.takeIf { it in efforts } ?: efforts.firstOrNull() ?: Effort.MEDIUM
