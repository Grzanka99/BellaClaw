package one.scary.bellaclaw.ui.chat

import one.scary.bellaclaw.model.ActivityStep
import one.scary.bellaclaw.model.Author
import one.scary.bellaclaw.model.CommandRun
import one.scary.bellaclaw.model.CommandState
import one.scary.bellaclaw.model.Message
import one.scary.bellaclaw.model.SendState
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToLong

/** The key of the newest of the reader's sends still pending in [rows] (newest first): the row the list follows, whatever rows end the chat below it. */
fun pendingSendKey(rows: List<ChatRow>): String? = rows.firstOrNull {
    (it is ChatRow.Item && it.message.sendState == SendState.PENDING) || (it is ChatRow.Command && it.sendState == SendState.PENDING)
}?.key

/**
 * [message]'s id in its rows, the same for its pending and stored copies: the author and client message id of a send
 * from the app or a confidential reply to one, else its id.
 */
internal fun rowId(message: Message): String =
    message.clientMessageId?.let { "${message.author.name.lowercase()}-$it" } ?: message.id

/**
 * [messages] (oldest first) as list rows, newest first, with a [ChatRow.Day] above each day's messages in [zone]
 * and a [ChatRow.Activity] below each reply that took steps, keyed by [activityKeys] for its first step's start
 * when it has one there. The rows of a command's run are one [ChatRow.Command] where its first row is.
 */
fun chatRows(messages: List<Message>, zone: ZoneId, activityKeys: Map<Instant, String> = emptyMap()): List<ChatRow> {
    // A run's card is keyed by its request's client message id when it has one, else by its run id.
    val requestIds = HashMap<String, String>()
    messages.forEach { message ->
        val command = message.command
        val clientMessageId = message.clientMessageId
        if (command != null && clientMessageId != null) {
            requestIds[command.runId] = clientMessageId
        }
    }
    fun cardKeyOf(message: Message, command: CommandRun) = message.clientMessageId ?: requestIds[command.runId] ?: command.runId
    val runs = HashMap<String, MutableList<Pair<Message, CommandRun>>>()
    messages.forEach { message ->
        val command = message.command ?: return@forEach
        runs.getOrPut(cardKeyOf(message, command)) { mutableListOf() }.add(message to command)
    }
    return buildList {
        var day: LocalDate? = null
        val placed = HashSet<String>()
        messages.forEach { message ->
            val date = message.sentAt.atZone(zone).toLocalDate()
            if (date != day) {
                day = date
                add(ChatRow.Day(date, rowId(message)))
            }
            val command = message.command
            if (command != null) {
                val cardKey = cardKeyOf(message, command)
                if (placed.add(cardKey)) {
                    add(commandCard(cardKey, runs.getValue(cardKey)))
                }
                return@forEach
            }
            val previous = (lastOrNull() as? ChatRow.Item)?.message
            val repeat = message.scheduled && previous?.scheduled == true && previous.text == message.text
            add(ChatRow.Item(message, repeat))
            if (message.steps.isNotEmpty()) {
                val start = message.steps.minOf { it.startedAt }
                val end = message.steps.maxOf { it.startedAt.toEpochMilli() + (it.durationMs ?: 0) }
                val seconds = ((end - start.toEpochMilli()) / 1000.0).roundToLong().coerceAtLeast(1)
                val key = activityKeys[start] ?: "activity-${message.id}"
                add(ChatRow.Activity(key, activityRows(message.steps, isThinking = false), seconds, sentAt = message.sentAt))
            }
        }
    }.asReversed()
}

/**
 * The card of one run's [rows], oldest first. Its state and outcome are the newest stored or streamed row's,
 * the pending send's only while it has none. A reply that only repeats its outcome adds no line. A failed
 * send's card shows open, so its retry shows; any other finished one starts folded.
 */
private fun commandCard(cardKey: String, rows: List<Pair<Message, CommandRun>>): ChatRow.Command {
    val request = rows.firstOrNull { (message, _) -> message.author == Author.USER }?.first
    val newest = (rows.lastOrNull { (message, command) -> command.runId != "pending-${message.clientMessageId}" } ?: rows.last()).second
    val sendState = request?.sendState ?: SendState.STORED
    val failed = sendState == SendState.FAILED
    val state = if (failed) CommandState.FAILED else newest.state
    val replies = rows.filter { (message, command) ->
        message.author == Author.ASSISTANT && message.text != command.outcome
    }
    // a step a later step followed has ended, though its row was stored running
    val lines = replies.mapIndexed { index, (message, command) ->
        var lineState = command.state
        if (index < replies.lastIndex && lineState == CommandState.RUNNING) {
            lineState = CommandState.DONE
        }
        CommandLine(message.text, lineState, command.rows)
    }
    return ChatRow.Command(
        key = "command-$cardKey",
        header = request?.text ?: "!${newest.name}",
        state = state,
        outcome = newest.outcome,
        lines = lines,
        isFolded = state != CommandState.RUNNING && !failed,
        sendState = sendState,
        failure = request?.failure.takeIf { failed },
        retryId = request?.id.takeIf { failed },
    )
}

/**
 * [steps] by start, with an [ActivityRow.Thought] before each step that began a second or more after
 * every earlier one had ended, and an [ActivityRow.Thinking] last when [isThinking] and no step runs.
 */
fun activityRows(steps: List<ActivityStep>, isThinking: Boolean): List<ActivityRow> = buildList {
    // When the steps so far had all ended, unless one still runs.
    var endedAt: Instant? = null
    var isRunning = false
    steps.sortedBy { it.startedAt }.forEach { step ->
        val previousEnd = endedAt
        if (!isRunning && previousEnd != null) {
            val gap = Duration.between(previousEnd, step.startedAt).toMillis()
            if (gap >= 1000) {
                add(ActivityRow.Thought((gap / 1000.0).roundToLong()))
            }
        }
        add(ActivityRow.Step(step))
        val end = step.durationMs?.let { step.startedAt.plusMillis(it) }
        if (end == null) {
            isRunning = true
        } else if (previousEnd == null || end > previousEnd) {
            endedAt = end
        }
    }
    if (isThinking && steps.isNotEmpty() && !isRunning) {
        add(ActivityRow.Thinking)
    }
}
