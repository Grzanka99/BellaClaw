package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Author
import one.scary.bellaclaw.model.FinishedList
import one.scary.bellaclaw.model.Mention
import one.scary.bellaclaw.model.Message
import one.scary.bellaclaw.model.MessageImage
import one.scary.bellaclaw.model.SendState
import one.scary.bellaclaw.ui.components.MessageText
import one.scary.bellaclaw.ui.components.formatTime
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

private val BubbleShape = RoundedCornerShape(22.dp, 22.dp, 6.dp, 22.dp)

/** A mention in the user's bubble: bold, since the bubble is the primary colour already. */
private val MentionStyle = SpanStyle(fontWeight = FontWeight.Bold)

/** A user message in a bubble at the end, its [mentions] in bold; an assistant reply as plain full-width text with its time below. */
@Composable
fun MessageItem(
    message: Message,
    onRetry: (String) -> Unit,
    imageLoader: MessageImageLoader,
    onOpenImage: (MessageImage) -> Unit,
    mentions: List<Mention>,
    modifier: Modifier = Modifier,
) {
    if (message.scheduled) {
        ScheduledCard(message, modifier)
        return
    }
    message.finishedList?.let { list ->
        FinishedListCard(list, message, modifier)
        return
    }
    message.doneReminder?.let { title ->
        DoneReminderCard(title, message, modifier)
        return
    }
    if (message.author != Author.USER) {
        Column(modifier = modifier.fillMaxWidth().padding(horizontal = 4.dp)) {
            SelectionContainer {
                MessageText(
                    text = message.text,
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
            if (message.steps.isEmpty()) {
                Text(
                    text = formatTime(message.sentAt),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
        return
    }
    val content = MaterialTheme.colorScheme.onPrimary
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        Spacer(Modifier.fillMaxWidth(BUBBLE_INSET_FRACTION))
        val failed = message.sendState == SendState.FAILED
        val retry = if (failed) Modifier.clickable { onRetry(message.id) } else Modifier
        Surface(
            shape = BubbleShape,
            color = MaterialTheme.colorScheme.primary,
            contentColor = content,
            modifier = Modifier.weight(1f, fill = false).clip(BubbleShape).then(retry),
        ) {
            Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp)) {
                message.images.forEach { image ->
                    BubbleImage(
                        image = image,
                        loader = imageLoader,
                        onOpen = { if (failed) onRetry(message.id) else onOpenImage(image) },
                        modifier = Modifier.padding(bottom = 8.dp),
                    )
                }
                if (message.text.isNotEmpty()) {
                    // the default selection colours are the bubble's own primary
                    val selection = TextSelectionColors(handleColor = content, backgroundColor = content.copy(alpha = SELECTION_ALPHA))
                    CompositionLocalProvider(LocalTextSelectionColors provides selection) {
                        SelectionContainer {
                            Text(
                                text = remember(message.text, mentions) { mentionText(message.text, mentions, MentionStyle) },
                                style = MaterialTheme.typography.bodyLarge,
                            )
                        }
                    }
                }
                message.failure?.let {
                    Text(text = it, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp))
                }
                val status = when (message.sendState) {
                    SendState.STORED -> formatTime(message.sentAt)
                    SendState.PENDING -> stringResource(R.string.message_sending)
                    SendState.FAILED -> stringResource(R.string.message_not_sent)
                }
                Text(
                    text = status,
                    style = MaterialTheme.typography.labelSmall,
                    color = content.copy(alpha = TIME_ALPHA),
                    modifier = Modifier.align(Alignment.End).padding(top = 4.dp),
                )
            }
        }
    }
}

@Composable
fun ScheduledRepeat(message: Message, onResize: (Float) -> Unit, modifier: Modifier = Modifier) {
    var open by rememberSaveable { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    FoldingCard(
        open = open,
        rowCount = 1,
        clickable = true,
        onClick = { open = !open },
        onResize = onResize,
        modifier = modifier,
        color = lerp(colors.surfaceContainer, colors.primary, 0.08f),
        header = {
            Row(
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.Alarm, null, Modifier.size(18.dp), tint = colors.primary)
                Text(
                    text = "${formatTime(message.sentAt)} · ${stringResource(R.string.scheduled_repeat)}",
                    style = MaterialTheme.typography.labelLarge,
                    color = colors.primary,
                    modifier = Modifier.weight(1f),
                )
                FoldChevron(open, stringResource(if (open) R.string.repeat_hide else R.string.repeat_show))
            }
        },
        body = { shown ->
            Column(Modifier.foldingRow { shown(0) }.padding(start = 14.dp, end = 14.dp, bottom = 14.dp)) {
                ScheduledText(message)
            }
        },
    )
}

@Composable
private fun ScheduledCard(message: Message, modifier: Modifier) {
    Column(modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Icon(Icons.Outlined.Alarm, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary)
            Text(
                text = formatTime(message.sentAt),
                style = MaterialTheme.typography.labelMedium.copy(fontSize = 13.sp, fontWeight = FontWeight.SemiBold),
                color = MaterialTheme.colorScheme.primary,
            )
        }
        ScheduledText(message)
    }
}

@Composable
private fun ScheduledText(message: Message) {
    val firstLine = message.text.substringBefore('\n')
    var title: String? = null
    var body = message.text
    if (firstLine.length <= TITLE_MAX_CHARS) {
        title = firstLine
        body = message.text.substringAfter('\n', "").trim()
    }
    val colors = MaterialTheme.colorScheme
    val content = lerp(colors.onSurface, colors.primary, 0.75f)
    SelectionContainer {
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            if (title != null) {
                MessageText(title, MaterialTheme.typography.titleMedium.copy(fontSize = 17.sp, fontWeight = FontWeight(650)), content)
            }
            if (body.isNotEmpty()) {
                MessageText(body, MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), content)
            }
        }
    }
}

/** A finished list: an outlined card with its name, its count and when it finished. */
@Composable
private fun FinishedListCard(list: FinishedList, message: Message, modifier: Modifier) {
    Surface(
        shape = CardShape,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            Icon(
                imageVector = Icons.Outlined.TaskAlt,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(28.dp),
            )
            Column(modifier = Modifier.padding(start = 16.dp)) {
                Text(
                    text = stringResource(R.string.list_finished_title, list.name, list.total),
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                )
                Text(
                    text = stringResource(R.string.list_finished_text, formatTime(message.sentAt)),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** A nagging reminder marked done: its title, when, and that its repeats stopped. */
@Composable
private fun DoneReminderCard(title: String, message: Message, modifier: Modifier) {
    val extra = BellaClawThemeTokens.extraColors
    Surface(
        color = Color.Transparent,
        contentColor = extra.onDoneContainer,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(4.dp)) {
            Icon(imageVector = Icons.Outlined.TaskAlt, contentDescription = null, modifier = Modifier.size(20.dp))
            Column(modifier = Modifier.padding(start = 10.dp)) {
                Text(text = title, style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.sp, fontWeight = FontWeight.SemiBold))
                Text(
                    text = stringResource(R.string.reminder_done_text, formatTime(message.sentAt)),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp),
                )
            }
        }
    }
}

private val CardShape = RoundedCornerShape(24.dp)

/** The longest first line a scheduled card shows as its title. */
private const val TITLE_MAX_CHARS = 60

/** Share of the width a bubble leaves free on its start side. */
private const val BUBBLE_INSET_FRACTION = 0.15f
private const val TIME_ALPHA = 0.7f
private const val SELECTION_ALPHA = 0.4f

