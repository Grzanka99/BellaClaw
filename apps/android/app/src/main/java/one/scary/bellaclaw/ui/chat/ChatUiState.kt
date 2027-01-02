package one.scary.bellaclaw.ui.chat

import one.scary.bellaclaw.model.ActivityStep
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.ChatKind
import one.scary.bellaclaw.model.ChatProvider
import one.scary.bellaclaw.model.CommandEntry
import one.scary.bellaclaw.model.CommandRow
import one.scary.bellaclaw.model.CommandState
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.ImageRefusal
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.Mention
import one.scary.bellaclaw.model.Message
import one.scary.bellaclaw.model.MessageImage
import one.scary.bellaclaw.model.ModelChoice
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.model.SendState
import one.scary.bellaclaw.model.TodoList
import java.time.Instant
import java.time.LocalDate

data class ChatUiState(
    val kind: ChatKind = ChatKind.PLAIN,
    /** Null for BellaClaw and for a new plain chat; a bot's name. */
    val title: String? = null,
    /** Whether this is New chat, not created yet: the only chat that opens with the greeting. */
    val isNewChat: Boolean = false,
    /** A bot's icon, null in any other chat. */
    val botIcon: BotIcon? = null,
    /**
     * The conversation newest first, as the bottom-up list lays it out, with a day row above each day's
     * messages, the live activity card while a reply is in progress, and first a row for each snoozed reminder.
     */
    val rows: List<ChatRow> = emptyList(),
    val isStreamOpen: Boolean = false,
    val draft: String = "",
    /** The picked images in pick order, those being checked too. */
    val attachmentUris: List<String> = emptyList(),
    /** Why the last picked image was not attached, until another pick, a remove or a send. */
    val attachmentRefusal: ImageRefusal? = null,
    /** Whether a picked image is being checked; nothing can be sent meanwhile. */
    val isCheckingAttachment: Boolean = false,
    /** The image open full screen, or null. */
    val viewedImage: MessageImage? = null,
    /** The model picker in the bar, open or not; only plain chats have one. */
    val picker: ModelPickerState? = null,
    /** Whether the model picker shows under the bar. */
    val isPickerOpen: Boolean = false,
    /** True when no chat has this screen's id; BellaClaw's chat then takes its place. */
    val isMissing: Boolean = false,
    /** Whether the chat's conversation is known and, for a plain chat, its model; until then nothing can be sent. */
    val isReadyToSend: Boolean = false,
    /** The language last picked for dictation, as a BCP 47 tag; null means the phone's language. */
    val dictationLanguage: String? = null,
    /** The account's lists for BellaClaw's list tile, the one it shows first. */
    val lists: List<TodoList> = emptyList(),
    /** The research tile of BellaClaw's or a bot's chat, beside the list tile; null when there is none to show. */
    val research: ResearchTileState? = null,
    /** Whether the research tile's details are open. */
    val isResearchOpen: Boolean = false,
    /** The chat's due reminders not snoozed, by first fire: the first one's row leads the live block. */
    val reminders: List<Reminder> = emptyList(),
    /** Whether the reminders after the first show their rows too; only while there are two or more. */
    val isRemindersOpen: Boolean = false,
    /** The command catalog, in BellaClaw's and a bot's chat; empty until read. */
    val commands: List<CommandEntry> = emptyList(),
    /** The contacts to mention, in BellaClaw's chat only; empty until read. */
    val mentions: List<Mention> = emptyList(),
) {
    val canSend: Boolean
        get() = isReadyToSend && !isCheckingAttachment && (draft.isNotBlank() || attachmentUris.isNotEmpty())
}

/** One row of the conversation: a day label, a message, a reply's activity, a command's run or a snoozed reminder. */
sealed interface ChatRow {
    val key: String

    /** Keyed by [firstRowId], the [rowId] of the oldest message of its section, since one date can head two sections. */
    data class Day(val date: LocalDate, val firstRowId: String) : ChatRow {
        override val key: String = "day-$firstRowId"
    }

    data class Item(val message: Message, val repeat: Boolean) : ChatRow {
        override val key: String = "message-${rowId(message)}"
    }

    /** A snoozed reminder at the end of the chat, drawn from its state until its next fire. */
    data class Snoozed(val reminder: Reminder) : ChatRow {
        override val key: String = "reminder-${reminder.id}"
    }

    /**
     * A reply's activity card: below a reply that took steps, which ran [seconds] from the first start to the
     * last end, or [isLive] below the newest row while the reply is in progress ([rows] empty before its
     * first step). The reply keeps its live card's [key], so the card stays one list item.
     */
    data class Activity(
        override val key: String,
        val rows: List<ActivityRow>,
        val seconds: Long = 0,
        val isLive: Boolean = false,
        val sentAt: Instant? = null,
    ) : ChatRow

    /**
     * A command's run in one card, in place of its request and reply rows: headed by the command as sent,
     * with the [state] and [outcome] of its newest row and one of [lines] per reply or notice. Keyed by the
     * request's client message id when it has one, so a send's pending card stays the same item once
     * history has the run. A send that failed has [sendState] [SendState.FAILED], its [failure] text when
     * the server gave one, and [retryId] to send it again.
     */
    data class Command(
        override val key: String,
        val header: String,
        val state: CommandState,
        val outcome: String?,
        val lines: List<CommandLine>,
        val isFolded: Boolean,
        val sendState: SendState,
        val failure: String?,
        val retryId: String?,
    ) : ChatRow
}

/** A reply or notice of a command's run: its [rows] when it listed any, else its [text]. */
data class CommandLine(
    val text: String,
    val state: CommandState,
    val rows: List<CommandRow>,
)

/** One row of a reply's activity. */
sealed interface ActivityRow {
    data class Step(val step: ActivityStep) : ActivityRow

    /** The pause before the next step, when it lasted a second or more. */
    data class Thought(val seconds: Long) : ActivityRow

    /** No step runs, and the reply is not there yet. */
    data object Thinking : ActivityRow
}

/**
 * The picker's providers usable now, of the last list read while it is read again, and the chat's model as
 * [selection], the one its sends use, while one of their usable models offers it at its effort (null while the list
 * is not loaded or the chat's model is not offered, so nothing shows as picked). A tap stores a new one on the chat.
 */
data class ModelPickerState(
    val providers: Loadable<List<ChatProvider>>,
    val selection: ModelChoice?,
) {
    /** The efforts the selected model supports. */
    val efforts: List<Effort>
        get() {
            val provider = providers.valueOrNull.orEmpty().firstOrNull { it.id == selection?.providerId }
            return provider?.models?.firstOrNull { it.id == selection?.model }?.efforts.orEmpty()
        }
}
