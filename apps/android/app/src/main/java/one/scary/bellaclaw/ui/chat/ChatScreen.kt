package one.scary.bellaclaw.ui.chat

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.EaseIn
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazeProgressive
import dev.chrisbanes.haze.blur.hazeBlur
import dev.chrisbanes.haze.blur.materials.HazeMaterials
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Author
import one.scary.bellaclaw.model.ChatKind
import one.scary.bellaclaw.model.Message
import one.scary.bellaclaw.model.MessageImage
import one.scary.bellaclaw.model.SendState
import one.scary.bellaclaw.model.TodoItem
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.ui.theme.BellaClawTheme
import java.time.Instant
import java.time.ZoneId

@Composable
fun ChatScreen(
    state: ChatUiState,
    onOpenMenu: () -> Unit,
    onOpenBotSettings: () -> Unit,
    onDraftChange: (String) -> Unit,
    onAttach: () -> Unit,
    onPasteImages: (List<String>) -> Unit,
    onRemoveAttachment: (Int) -> Unit,
    onSend: () -> Unit,
    onOpenModelPicker: () -> Unit,
    onRetry: (String) -> Unit,
    onToggleCard: (String) -> Unit,
    onLoadOlder: () -> Unit,
    pickerEvents: ModelPickerEvents,
    thumbnailLoader: ThumbnailLoader,
    imageLoader: MessageImageLoader,
    onOpenImage: (MessageImage) -> Unit,
    onCloseImage: () -> Unit,
    dictation: Dictation,
    onDictate: () -> Unit,
    onOpenList: (String) -> Unit,
    onDismissList: (TodoList) -> Unit,
    onToggleResearch: () -> Unit,
    onCancelResearch: () -> Unit,
    onDismissResearch: (String) -> Unit,
    onToggleReminders: () -> Unit,
    onSnoozeReminder: (Long) -> Unit,
    onReminderDone: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val isBellaClaw = state.kind == ChatKind.BELLACLAW
    // The conversation scrolls under the header and the composer: the header is frosted glass, the composer floats.
    val hazeState = rememberHazeState()
    // The message the Done research tile was tapped to show, until the list scrolled to it.
    var jumpTo by remember { mutableStateOf<String?>(null) }
    // The header ends above the composer; the live block scrolls within the room it has.
    var composerHeight by remember { mutableIntStateOf(0) }
    BackHandler(enabled = state.isPickerOpen, onBack = pickerEvents.onDismiss)
    Scaffold(
        modifier = modifier,
        topBar = {
            Column(
                modifier = Modifier
                    .layout { measurable, constraints ->
                        val room = (constraints.maxHeight - composerHeight - HEADER_GAP.roundToPx()).coerceAtLeast(0)
                        val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = room))
                        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                    }
                    .hazeBlur(HazeInput.Sources(hazeState), HazeMaterials.thin())
                    .padding(bottom = 8.dp),
            ) {
                val botIcon = state.botIcon
                when {
                    botIcon != null -> BotTopBar(
                        name = state.title.orEmpty(),
                        icon = botIcon,
                        isStreamOpen = state.isStreamOpen,
                        onOpenMenu = onOpenMenu,
                        onOpenSettings = onOpenBotSettings,
                    )
                    isBellaClaw -> BellaClawTopBar(isStreamOpen = state.isStreamOpen, onOpenMenu = onOpenMenu)
                    else -> PlainChatTopBar(
                        title = state.title ?: stringResource(R.string.new_chat_title),
                        picker = state.picker,
                        isPickerOpen = state.isPickerOpen,
                        onOpenMenu = onOpenMenu,
                        onToggleModelPicker = if (state.isPickerOpen) pickerEvents.onDismiss else onOpenModelPicker,
                    )
                }
                Spacer(Modifier.height(4.dp))
                val picker = state.picker
                if (picker != null) {
                    val motion = MaterialTheme.motionScheme
                    // The picker's content stays while it folds away.
                    AnimatedVisibility(
                        visible = state.isPickerOpen,
                        enter = expandVertically(motion.defaultSpatialSpec(), expandFrom = Alignment.Top) + fadeIn(motion.defaultEffectsSpec()),
                        exit = shrinkVertically(motion.defaultSpatialSpec(), shrinkTowards = Alignment.Top),
                        modifier = Modifier.weight(1f, fill = false),
                    ) {
                        ModelPickerPanel(picker, pickerEvents, Modifier.verticalScroll(rememberScrollState()))
                    }
                } else {
                    LiveBlock(
                        lists = if (isBellaClaw) state.lists else emptyList(),
                        reminders = state.reminders,
                        isRemindersOpen = state.isRemindersOpen,
                        research = state.research,
                        isResearchOpen = state.isResearchOpen,
                        events = LiveBlockEvents(
                            onOpenList = onOpenList,
                            onDismissList = onDismissList,
                            onToggleReminders = onToggleReminders,
                            onSnoozeReminder = onSnoozeReminder,
                            onReminderDone = onReminderDone,
                            onToggleResearch = onToggleResearch,
                            onCancelResearch = onCancelResearch,
                            onDismissResearch = onDismissResearch,
                            onOpenAnswer = { jumpTo = it },
                        ),
                        modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    )
                }
            }
        },
        bottomBar = {
            Composer(
                draft = state.draft,
                commands = state.commands,
                mentions = state.mentions,
                placeholder = when (state.kind) {
                    ChatKind.BELLACLAW -> stringResource(R.string.composer_hint_bellaclaw)
                    ChatKind.BOT -> stringResource(R.string.composer_hint_bot, state.title.orEmpty())
                    ChatKind.PLAIN -> stringResource(R.string.composer_hint_chat)
                },
                attachmentUris = state.attachmentUris,
                attachmentRefusal = state.attachmentRefusal,
                canSend = state.canSend,
                onDraftChange = onDraftChange,
                onAttach = onAttach,
                onPasteImages = onPasteImages,
                onRemoveAttachment = onRemoveAttachment,
                onSend = onSend,
                thumbnailLoader = thumbnailLoader,
                dictation = dictation,
                onDictate = onDictate,
                hazeState = hazeState,
                modifier = Modifier.onSizeChanged { composerHeight = it.height }.navigationBarsPadding().imePadding(),
            )
        },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize()) {
            MessageList(
                rows = state.rows,
                onRetry = onRetry,
                onToggleCard = onToggleCard,
                onReminderDone = onReminderDone,
                onLoadOlder = onLoadOlder,
                imageLoader = imageLoader,
                onOpenImage = onOpenImage,
                mentions = state.mentions,
                jumpTo = jumpTo,
                onJumped = { jumpTo = null },
                modifier = Modifier.hazeSource(hazeState),
                insets = padding,
                showGreeting = state.kind == ChatKind.PLAIN && state.isReadyToSend && state.rows.isEmpty(),
            )
            // From the composer's top down to the screen's edge the conversation eases into the bar's frosted glass,
            // blur and tint together; above the composer it stays sharp.
            val fadeHeight = padding.calculateBottomPadding()
            val fadePx = with(LocalDensity.current) { fadeHeight.toPx() }
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .height(fadeHeight)
                    .hazeBlur(
                        HazeInput.Sources(hazeState),
                        HazeMaterials.thin().then {
                            progressive(HazeProgressive.verticalGradient(EaseIn, 0f, 0f, fadePx, 1f))
                        },
                    ),
            )
        }
    }
    state.viewedImage?.let { image ->
        ImageViewer(image = image, loader = imageLoader, onClose = onCloseImage)
    }
}

private val HEADER_GAP = 8.dp
private val noPickerEvents = ModelPickerEvents({ _, _ -> }, {}, {}, {})
private val noThumbnails = ThumbnailLoader { null }
private val noImages = MessageImageLoader { _, _ -> null }

@Preview
@Composable
private fun BellaClawChatPreview() {
    val now = Instant.now()
    BellaClawTheme {
        ChatScreen(
            state = ChatUiState(
                kind = ChatKind.BELLACLAW,
                rows = listOf(ChatRow.Activity("live", emptyList(), isLive = true)) + chatRows(
                    listOf(
                        Message("1", "b", Author.ASSISTANT, "Staging is live. Smoke tests passed.", now),
                        Message("2", "b", Author.USER, "Ship to prod tomorrow 9:00", now, sendState = SendState.PENDING),
                    ),
                    ZoneId.systemDefault(),
                ),
                isStreamOpen = true,
                isReadyToSend = true,
                lists = listOf(
                    TodoList(
                        "l1",
                        "Shopping",
                        now.plusSeconds(3_600),
                        now,
                        listOf(TodoItem("1", "Milk", true), TodoItem("2", "Bread", false), TodoItem("3", "Eggs", false)),
                    ),
                    TodoList("l2", "Packing", null, now, listOf(TodoItem("4", "Charger", false))),
                ),
            ),
            onOpenMenu = {},
            onOpenBotSettings = {},
            onDraftChange = {},
            onAttach = {},
            onPasteImages = {},
            onRemoveAttachment = {},
            onSend = {},
            onOpenModelPicker = {},
            onRetry = {},
            onToggleCard = {},
            onLoadOlder = {},
            pickerEvents = noPickerEvents,
            thumbnailLoader = noThumbnails,
            imageLoader = noImages,
            onOpenImage = {},
            onCloseImage = {},
            dictation = rememberDictation({}, { _, _ -> }),
            onDictate = {},
            onOpenList = {},
            onDismissList = {},
            onToggleResearch = {},
            onCancelResearch = {},
            onDismissResearch = {},
            onToggleReminders = {},
            onSnoozeReminder = {},
            onReminderDone = {},
        )
    }
}

@Preview
@Composable
private fun PlainChatPreview() {
    val now = Instant.now()
    BellaClawTheme {
        ChatScreen(
            state = ChatUiState(
                title = "Kotlin flow vs channel",
                rows = chatRows(
                    listOf(
                        Message("1", "k", Author.USER, "When should I use Channel instead of SharedFlow?", now),
                        Message("2", "k", Author.ASSISTANT, "Use a Channel when each event must be handled once.", now),
                    ),
                    ZoneId.systemDefault(),
                ),
                isReadyToSend = true,
            ),
            onOpenMenu = {},
            onOpenBotSettings = {},
            onDraftChange = {},
            onAttach = {},
            onPasteImages = {},
            onRemoveAttachment = {},
            onSend = {},
            onOpenModelPicker = {},
            onRetry = {},
            onToggleCard = {},
            onLoadOlder = {},
            pickerEvents = noPickerEvents,
            thumbnailLoader = noThumbnails,
            imageLoader = noImages,
            onOpenImage = {},
            onCloseImage = {},
            dictation = rememberDictation({}, { _, _ -> }),
            onDictate = {},
            onOpenList = {},
            onDismissList = {},
            onToggleResearch = {},
            onCancelResearch = {},
            onDismissResearch = {},
            onToggleReminders = {},
            onSnoozeReminder = {},
            onReminderDone = {},
        )
    }
}
