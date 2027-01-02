package one.scary.bellaclaw.ui.chat

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.toRoute
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.scan
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.transformLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import one.scary.bellaclaw.data.ChatRepository
import one.scary.bellaclaw.data.ListsRepository
import one.scary.bellaclaw.data.RemindersRepository
import one.scary.bellaclaw.data.ResearchRepository
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.model.ActivityStep
import one.scary.bellaclaw.model.Author
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.BellaClawChat
import one.scary.bellaclaw.model.Bot
import one.scary.bellaclaw.model.ChatKind
import one.scary.bellaclaw.model.ChatProvider
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.ImageCheck
import one.scary.bellaclaw.model.ImageRefusal
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.MAX_PICKED_IMAGES
import one.scary.bellaclaw.model.Message
import one.scary.bellaclaw.model.MessageImage
import one.scary.bellaclaw.model.ModelChoice
import one.scary.bellaclaw.model.PickedImage
import one.scary.bellaclaw.model.PlainChat
import one.scary.bellaclaw.model.Research
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.model.isNewChatId
import one.scary.bellaclaw.ui.appContainer
import one.scary.bellaclaw.ui.navigation.ChatDestination
import java.io.File
import java.time.Instant
import java.time.ZoneId
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * One chat's screen. A new chat's id (`newChatId`) moves to the created chat's once its first send created
 * it, kept in [savedStateHandle], so the screen comes back as that chat.
 */
class ChatViewModel(
    chatId: String,
    private val chatRepository: ChatRepository,
    private val settingsRepository: SettingsRepository,
    private val listsRepository: ListsRepository,
    private val researchRepository: ResearchRepository,
    private val remindersRepository: RemindersRepository,
    private val savedStateHandle: SavedStateHandle,
    private val zone: ZoneId = ZoneId.systemDefault(),
    /** How long an ended turn waits for its reply. Tests pass [Duration.INFINITE]: their virtual clock skips ahead while they wait for the stream. */
    private val settle: Duration = 10.seconds,
) : ViewModel() {
    /**
     * What only this screen knows besides the draft: the picked images and why the last pick was refused,
     * the image open full screen, whether the picker is open and
     * its selection as last set; the picker shows it made valid for the model list. [cardFolds] holds,
     * by row key, whether each command card the reader tapped is folded. [openResearch] is the research run whose
     * pill is unwrapped. [isRemindersOpen]: the reader opened the reminders' stack.
     */
    private data class LocalState(
        /** In pick order; one being checked shows meanwhile so it can be removed. */
        val attachments: List<Attachment> = emptyList(),
        val attachmentRefusal: ImageRefusal? = null,
        val viewedImage: MessageImage? = null,
        val isPickerOpen: Boolean = false,
        val pickerSelection: ModelChoice? = null,
        val cardFolds: Map<String, Boolean> = emptyMap(),
        val openResearch: String? = null,
        val isRemindersOpen: Boolean = false,
    )

    /** A picked image at [uri]; [image] is null while it is checked. */
    private data class Attachment(val uri: String, val image: PickedImage? = null)

    /** The composer's text, kept in [savedStateHandle] across process death. */
    private val draft = savedStateHandle.getMutableStateFlow(DRAFT_KEY, "")
    /** The chat on screen: a new chat's temporary id until the chat is created, then its real id. */
    val chatId = savedStateHandle.getStateFlow(CHAT_ID_KEY, chatId)
    private val local = MutableStateFlow(LocalState())

    init {
        if (chatId != BELLACLAW_CHAT_ID) {
            settingsRepository.reloadChatModels(refresh = false)
        }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    private val chatState = this.chatId.flatMapLatest { id ->
        // One subscription: each opens the chat and reads its history.
        val messages = chatRepository.messages(id).shareIn(viewModelScope, SharingStarted.WhileSubscribed(), replay = 1)
        combine(
            combine(chatRepository.chat(id), chatRepository.bots, ::Pair),
            messages,
            turns(id, messages),
            chatRepository.isStreamOpen,
            chatRepository.canSend(id),
        ) { (chat, bots), messages, turns, streamOpen, isReadyToSend ->
            val (kind, title) = when (chat) {
                null -> return@combine ChatUiState(isMissing = true)
                is BellaClawChat -> ChatKind.BELLACLAW to null
                is PlainChat -> ChatKind.PLAIN to chat.title
                is Bot -> ChatKind.BOT to chat.name
            }
            // A new chat was created: the screen follows it to its id.
            if (chat.id != id) {
                savedStateHandle[CHAT_ID_KEY] = chat.id
            }
            val rows = chatRows(messages, zone, turns.keys)
            val turn = turns.current
            // Once the reply holds the turn's card, the card shows there only.
            val live = if (turn == null || rows.any { it.key == turn.key }) {
                emptyList()
            } else {
                listOf(ChatRow.Activity(turn.key, activityRows(turn.steps, isThinking = turn.isTyping), isLive = true))
            }
            ChatUiState(
                kind = kind,
                title = title,
                botIcon = if (chat is Bot) chat.icon else null,
                botPosition = bots.indexOfFirst { it.id == chat.id }.coerceAtLeast(0),
                rows = live + rows,
                isStreamOpen = streamOpen,
                isReadyToSend = isReadyToSend,
            )
        }
    }

    /** The conversation key of the chat on screen, once the list names it. */
    @OptIn(ExperimentalCoroutinesApi::class)
    private val conversationKey = this.chatId.flatMapLatest { chatRepository.conversationKey(it) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** The research of the chat on screen; none while its key is not known. */
    @OptIn(ExperimentalCoroutinesApi::class)
    private val research = conversationKey.flatMapLatest { key ->
        if (key == null) flowOf(Research()) else researchRepository.research(key)
    }

    /**
     * The due reminders of the chat on screen, by first fire; none while its key is not known. One due or none
     * closes the stack, so reminders due later show it folded.
     */
    @OptIn(ExperimentalCoroutinesApi::class)
    private val reminders = conversationKey.flatMapLatest { key ->
        remindersRepository.reminders.map { all -> all.filter { it.conversationKey == key } }
    }.onEach { reminders ->
        if (reminders.count { !it.isSnoozed } <= 1) {
            local.update { it.copy(isRemindersOpen = false) }
        }
    }

    /**
     * The turn of [chatId]: from typing on, or a step, to its reply, which typing off comes before. An ended
     * turn waits [settle] at most for another newest reply in [messages].
     */
    @OptIn(ExperimentalCoroutinesApi::class)
    private fun turns(chatId: String, messages: Flow<List<Message>>): Flow<Turns> = combine(
        chatRepository.isTyping(chatId),
        chatRepository.liveSteps(chatId),
        messages,
    ) { typing, steps, messages -> Triple(typing, steps, messages) }
        .scan(Turns()) { turns, (typing, steps, messages) ->
            turns.next(typing, steps, messages.lastOrNull { it.author == Author.ASSISTANT }?.id, messages.lastOrNull()?.id)
        }
        .distinctUntilChanged()
        .transformLatest { turns ->
            emit(turns)
            if (turns.current?.isTyping == false) {
                delay(settle)
                emit(turns.copy(current = null))
            }
        }

    val uiState: StateFlow<ChatUiState> = combine(
        chatState,
        draft,
        local,
        settingsRepository.settings,
        combine(
            chatRepository.dictationLanguage,
            combine(listsRepository.lists, research, reminders, ::Triple),
            combine(chatRepository.commands, chatRepository.mentions, ::Pair),
            ::Triple,
        ),
    ) { chat, draft, local, settings, (dictationLanguage, pills, catalogs) ->
        val (lists, research, reminders) = pills
        val due = reminders.filter { !it.isSnoozed }
        val snoozed = reminders.filter { it.isSnoozed }.reversed().map { ChatRow.Snoozed(it) }
        val pill = if (chat.kind == ChatKind.PLAIN) null else researchPill(research)
        val (commands, mentions) = catalogs
        val picker = if (local.isPickerOpen) {
            val usable = settings.chatModels.map { providers -> providers.filter { it.isUsable } }
            ModelPickerState(usable, validSelection(local.pickerSelection, settings.chatModels))
        } else {
            null
        }
        // A card the reader tapped keeps their choice; any other folds once its run finishes.
        val rows = chat.rows.map { row ->
            if (row is ChatRow.Command) {
                row.copy(isFolded = local.cardFolds[row.key] ?: row.isFolded)
            } else {
                row
            }
        }
        chat.copy(
            rows = snoozed + rows,
            draft = draft,
            attachmentUris = local.attachments.map { it.uri },
            attachmentRefusal = local.attachmentRefusal,
            isCheckingAttachment = local.attachments.any { it.image == null },
            viewedImage = local.viewedImage,
            picker = picker,
            dictationLanguage = dictationLanguage,
            lists = lists.orEmpty(),
            research = pill,
            isResearchOpen = pill != null && pill.runId == local.openResearch,
            reminders = due,
            isRemindersOpen = local.isRemindersOpen && due.size > 1,
            commands = if (chat.kind == ChatKind.PLAIN) emptyList() else commands,
            mentions = if (chat.kind == ChatKind.BELLACLAW) mentions else emptyList(),
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ChatUiState())

    fun onDraftChange(text: String) {
        draft.value = text
    }

    fun onDictationLanguage(languageTag: String) {
        viewModelScope.launch { chatRepository.setDictationLanguage(languageTag) }
    }

    /**
     * Attaches the picked images at [uris] the server takes after those attached, up to [MAX_PICKED_IMAGES]; the
     * ones past it are dropped. Says why the last one not attached was not. Nothing is sent while one is checked.
     */
    fun onAttach(uris: List<String>) = attach(uris) { it }

    /** Attaches the pasted images at [uris] as [onAttach] does, from copies of them. */
    fun onPasteImages(uris: List<String>) = attach(uris, chatRepository::copyPastedImage)

    /** Attaches the images at [uris], each checked and kept at the address [prepare] answers for it. */
    private fun attach(uris: List<String>, prepare: suspend (String) -> String) {
        val kept = uris.take(MAX_PICKED_IMAGES - local.value.attachments.size)
        val tooMany = if (kept.size < uris.size) ImageRefusal.TOO_MANY else null
        local.update { state -> state.copy(attachments = state.attachments + kept.map { Attachment(it) }, attachmentRefusal = tooMany) }
        viewModelScope.launch {
            kept.forEach { uri ->
                val address = prepare(uri)
                val check = chatRepository.checkImage(address)
                local.update { state ->
                    // A removed image's check is dropped.
                    val index = state.attachments.indexOfFirst { it.uri == uri && it.image == null }
                    if (index < 0) {
                        state
                    } else {
                        when (check) {
                            is ImageCheck.Ready -> state.copy(
                                attachments = state.attachments.toMutableList().apply { set(index, Attachment(address, check.image)) },
                            )
                            is ImageCheck.Refused -> state.copy(
                                attachments = state.attachments.filterIndexed { position, _ -> position != index },
                                attachmentRefusal = tooMany ?: check.reason,
                            )
                        }
                    }
                }
            }
        }
    }

    /** Removes the picked image at [index], checked or not. */
    fun onRemoveAttachment(index: Int) {
        local.update { state ->
            state.copy(attachments = state.attachments.filterIndexed { position, _ -> position != index }, attachmentRefusal = null)
        }
    }

    /** Sends the draft's text and the attached images; one of them is enough. */
    fun send() {
        val text = draft.value
        val attachments = local.value.attachments
        if (attachments.any { it.image == null } || (text.isBlank() && attachments.isEmpty())) {
            return
        }
        if (chatRepository.send(chatId.value, text.trim(), attachments.mapNotNull { it.image })) {
            draft.value = ""
            local.update { it.copy(attachments = emptyList(), attachmentRefusal = null) }
        }
    }

    /** The image [mediaId] of this chat as a file on the phone, or null when there is none to show now. */
    suspend fun imageFile(mediaId: String): File? = chatRepository.imageFile(chatId.value, mediaId)

    fun openImage(image: MessageImage) {
        local.update { it.copy(viewedImage = image) }
    }

    fun closeImage() {
        local.update { it.copy(viewedImage = null) }
    }

    /** Hides the finished list [list] until it changes again. */
    fun dismissList(list: TodoList) {
        listsRepository.dismiss(list)
    }

    /** Unwraps the research pill into its card, or folds it back. */
    fun toggleResearch() {
        val runId = uiState.value.research?.runId ?: return
        local.update { it.copy(openResearch = if (it.openResearch == runId) null else runId) }
    }

    /** Asks the server to stop the running research. */
    fun cancelResearch() {
        conversationKey.value?.let(researchRepository::cancel)
    }

    /** Hides the research run [runId]'s Done pill on this phone. */
    fun dismissResearch(runId: String) {
        conversationKey.value?.let { researchRepository.dismiss(it, runId) }
    }

    /** Shows the cards of the reminders after the first, or folds them back under it. */
    fun toggleReminders() {
        val isOpen = uiState.value.isRemindersOpen
        local.update { it.copy(isRemindersOpen = !isOpen) }
    }

    /** Marks the reminder [id] done: its repeats stop. */
    fun markReminderDone(id: Long) {
        remindersRepository.done(id)
    }

    /** Hides the reminder [id]'s card until its next fire. */
    fun snoozeReminder(id: Long) {
        remindersRepository.snooze(id)
    }

    /** Sends the failed message [messageId] again. */
    fun retry(messageId: String) {
        chatRepository.retry(chatId.value, messageId)
    }

    /** Folds or unfolds the command card [key], for as long as this screen lives. */
    fun toggleCard(key: String) {
        val card = uiState.value.rows.filterIsInstance<ChatRow.Command>().firstOrNull { it.key == key } ?: return
        local.update { it.copy(cardFolds = it.cardFolds + (key to !card.isFolded)) }
    }

    /** The reader reached the oldest loaded row. */
    fun loadOlder() {
        chatRepository.loadOlder(chatId.value)
    }

    /** Opens the picker on the chat's model and reads the model list again, and the account's models if they failed. */
    fun openModelPicker() {
        settingsRepository.reloadChatModels(refresh = true)
        viewModelScope.launch {
            val chat = chatRepository.chat(chatId.value).first()
            if (chat is PlainChat) {
                local.update { it.copy(isPickerOpen = true, pickerSelection = chat.model) }
            }
        }
    }

    /** Reads the model list again after it failed. */
    fun retryModelPicker() {
        settingsRepository.reloadChatModels(refresh = true)
    }

    /** Picks [model] of [providerId]; the effort stays if the model supports it. */
    fun onPickerModel(providerId: String, model: String) {
        updatePicker { it.copy(providerId = providerId, model = model) }
    }

    fun onPickerEffort(effort: Effort) {
        updatePicker { it.copy(effort = effort) }
    }

    fun confirmModelPicker() {
        // With no provider connected there is nothing to store: Done just closes.
        val selection = validSelection(local.value.pickerSelection, settingsRepository.settings.value.chatModels)
        if (selection == null) {
            dismissModelPicker()
            return
        }
        viewModelScope.launch {
            chatRepository.setModel(chatId.value, selection)
            local.update { it.copy(isPickerOpen = false, pickerSelection = null) }
        }
    }

    fun dismissModelPicker() {
        local.update { it.copy(isPickerOpen = false, pickerSelection = null) }
    }

    /** A new chat closed for good without a send keeps no pick. */
    override fun onCleared() {
        if (isNewChatId(chatId.value)) {
            chatRepository.forgetNewChat(chatId.value)
        }
    }

    /** Changes the selection the picker shows. */
    private fun updatePicker(change: (ModelChoice) -> ModelChoice) {
        val chatModels = settingsRepository.settings.value.chatModels
        local.update { state -> state.copy(pickerSelection = validSelection(state.pickerSelection, chatModels)?.let(change)) }
    }

    private fun validSelection(selection: ModelChoice?, chatModels: Loadable<List<ChatProvider>>): ModelChoice? =
        chatModels.valueOrNull?.let { pickerSelection(selection, it) }

    companion object {
        private const val DRAFT_KEY = "draft"
        private const val CHAT_ID_KEY = "currentChatId"

        val Factory = viewModelFactory {
            initializer {
                val container = appContainer()
                val savedStateHandle = createSavedStateHandle()
                ChatViewModel(
                    chatId = savedStateHandle.toRoute<ChatDestination>().chatId,
                    chatRepository = container.chatRepository,
                    settingsRepository = container.settingsRepository,
                    listsRepository = container.listsRepository,
                    researchRepository = container.researchRepository,
                    remindersRepository = container.remindersRepository,
                    savedStateHandle = savedStateHandle,
                )
            }
        }
    }
}

/**
 * A reply in progress, or one whose typing ended and whose reply has not shown yet: its card's [key] and its
 * [steps], kept once typing ends. [newestAtEnd] is the newest reply then; another one is this turn's.
 * [lastAtEnd] is the newest message then.
 */
private data class Turn(
    val key: String,
    val steps: List<ActivityStep>,
    val isTyping: Boolean,
    val newestAtEnd: String? = null,
    val lastAtEnd: String? = null,
)

/** The [current] turn, and the card key of every turn that took steps, by its first step's start; [count] names the next. */
private data class Turns(
    val current: Turn? = null,
    val keys: Map<Instant, String> = emptyMap(),
    val count: Int = 0,
) {
    fun next(typing: Boolean, steps: List<ActivityStep>, newestReply: String?, newest: String?): Turns {
        val ongoing = current?.takeIf { it.isTyping || it.newestAtEnd == newestReply }
        // A reconnect's check ends the turn and its replay types again: with no message since, it is the
        // same turn and keeps its card and steps until they come again. After a message it is a new turn.
        val running = ongoing?.takeIf { it.isTyping || it.lastAtEnd == newest }
        val turn = when {
            typing || steps.isNotEmpty() ->
                Turn(running?.key ?: "activity-live-$count", steps.ifEmpty { running?.steps.orEmpty() }, isTyping = true)
            ongoing == null -> null
            ongoing.isTyping -> ongoing.copy(isTyping = false, newestAtEnd = newestReply, lastAtEnd = newest)
            else -> ongoing
        }
        val first = turn?.steps?.firstOrNull()
        return Turns(
            current = turn,
            keys = if (turn != null && first != null) keys + (first.startedAt to turn.key) else keys,
            count = if (turn?.isTyping == true && running == null) count + 1 else count,
        )
    }
}
