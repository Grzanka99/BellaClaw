package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.core.EaseIn
import androidx.compose.animation.core.EaseOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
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

/** The glass of BellaClaw's bar and of a bot's bar fades out over 32 dp past its edge. */
private val BAR_TAIL = 32.dp

@Composable
fun ChatScreen(
    state: ChatUiState,
    onOpenMenu: () -> Unit,
    onOpenBotSettings: () -> Unit,
    onDraftChange: (String) -> Unit,
    onAttach: () -> Unit,
    onRemoveAttachment: () -> Unit,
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
    modifier: Modifier = Modifier,
) {
    val isBellaClaw = state.kind == ChatKind.BELLACLAW
    // The conversation scrolls under the bars: BellaClaw's and a bot's bar are frosted glass, BellaClaw's list pill and the composer float.
    val hazeState = rememberHazeState()
    // The message the Done research pill was tapped to show, until the list scrolled to it.
    var jumpTo by remember { mutableStateOf<String?>(null) }
    // The open research card keeps above the composer.
    var composerHeight by remember { mutableIntStateOf(0) }
    Scaffold(
        modifier = modifier,
        topBar = {
            val botIcon = state.botIcon
            if (botIcon != null || isBellaClaw) {
                Column {
                    // The bar's frosted glass runs on BAR_TAIL past its edge and eases out there, blur and tint together,
                    // so the bar has no edge. The tail takes no room: the conversation's top inset stays the bar's.
                    var barHeight by remember { mutableIntStateOf(0) }
                    val tailPx = with(LocalDensity.current) { BAR_TAIL.toPx() }
                    Box(modifier = Modifier.onSizeChanged { barHeight = it.height }) {
                        Box(
                            modifier = Modifier
                                .matchParentSize()
                                .layout { measurable, constraints ->
                                    val height = constraints.maxHeight + BAR_TAIL.roundToPx()
                                    val placeable = measurable.measure(constraints.copy(minHeight = height, maxHeight = height))
                                    layout(constraints.maxWidth, constraints.maxHeight) { placeable.place(0, 0) }
                                }
                                .hazeBlur(
                                    HazeInput.Sources(hazeState),
                                    HazeMaterials.thin().then {
                                        progressive(
                                            HazeProgressive.verticalGradient(EaseOut, barHeight.toFloat(), 1f, barHeight + tailPx, 0f),
                                        )
                                    },
                                ),
                        )
                        if (botIcon != null) {
                            BotTopBar(
                                name = state.title.orEmpty(),
                                icon = botIcon,
                                position = state.botPosition,
                                isStreamOpen = state.isStreamOpen,
                                onOpenMenu = onOpenMenu,
                                onOpenSettings = onOpenBotSettings,
                            )
                        } else {
                            BellaClawTopBar(isStreamOpen = state.isStreamOpen, onOpenMenu = onOpenMenu)
                        }
                    }
                    if (isBellaClaw) {
                        ListPill(lists = state.lists, hazeState = hazeState, onOpen = onOpenList, onDismiss = onDismissList)
                    }
                    ResearchPill(
                        pill = state.research,
                        isOpen = state.isResearchOpen,
                        hazeState = hazeState,
                        onToggle = onToggleResearch,
                        onCancel = onCancelResearch,
                        onDismiss = onDismissResearch,
                        onOpenAnswer = { jumpTo = it },
                        bottomCover = { composerHeight },
                    )
                }
            } else {
                PlainChatTopBar(
                    title = state.title ?: stringResource(R.string.new_chat_title),
                    onOpenMenu = onOpenMenu,
                    onOpenModelPicker = onOpenModelPicker,
                )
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
                attachmentUri = state.attachmentUri,
                attachmentRefusal = state.attachmentRefusal,
                canSend = state.canSend,
                onDraftChange = onDraftChange,
                onAttach = onAttach,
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
                onLoadOlder = onLoadOlder,
                imageLoader = imageLoader,
                onOpenImage = onOpenImage,
                mentions = state.mentions,
                jumpTo = jumpTo,
                onJumped = { jumpTo = null },
                modifier = Modifier.hazeSource(hazeState),
                insets = padding,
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
    state.picker?.let { picker ->
        ModelPickerSheet(state = picker, events = pickerEvents)
    }
    state.viewedImage?.let { image ->
        ImageViewer(image = image, loader = imageLoader, onClose = onCloseImage)
    }
}

private val noPickerEvents = ModelPickerEvents({ _, _ -> }, {}, {}, {}, {})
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
        )
    }
}
