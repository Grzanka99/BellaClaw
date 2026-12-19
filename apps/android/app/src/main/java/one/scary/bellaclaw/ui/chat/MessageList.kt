package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Mention
import one.scary.bellaclaw.model.MessageImage

/**
 * The conversation, newest at the bottom. [rows] come newest first. User messages are bubbles,
 * assistant replies plain full-width text.
 * A reply's activity card shows below the newest row while the reply is in progress and stays the same
 * item below the reply once it lands; rows fade in and out. A card opened or closed by a tap keeps its
 * header in place and moves the rows below it instead.
 * A new bottom item scrolls into view when the reader was at the bottom or it is their own send;
 * otherwise the list stays put.
 * Reaching the oldest row asks for older ones with [onLoadOlder]; a failed send retries on [onRetry];
 * a tapped image opens with [onOpenImage]; a tapped command card folds or unfolds with [onToggleCard]; a snoozed
 * reminder's checkmark marks it done with [onReminderDone].
 * The user's own messages show their [mentions] in bold.
 * [insets] keep the first and last rows clear of the bars the list scrolls under. A message id in [jumpTo] scrolls
 * that message's top to just below the top bars, then [onJumped] runs.
 */
@Composable
fun MessageList(
    rows: List<ChatRow>,
    onRetry: (String) -> Unit,
    onToggleCard: (String) -> Unit,
    onReminderDone: (Long) -> Unit,
    onLoadOlder: () -> Unit,
    imageLoader: MessageImageLoader,
    onOpenImage: (MessageImage) -> Unit,
    mentions: List<Mention>,
    insets: PaddingValues,
    jumpTo: String?,
    onJumped: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val listState = rememberLazyListState()
    val layoutDirection = LocalLayoutDirection.current
    // The oldest row is the last item of the reversed list.
    val atTop by remember {
        derivedStateOf {
            val last = listState.layoutInfo.visibleItemsInfo.lastOrNull()
            last != null && last.index == listState.layoutInfo.totalItemsCount - 1
        }
    }
    LaunchedEffect(atTop, rows.lastOrNull()?.key) {
        if (atTop) {
            onLoadOlder()
        }
    }
    val atBottom by remember { derivedStateOf { listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset == 0 } }
    val bottomKey = rows.firstOrNull()?.key
    // Read while composing the new bottom item, so it reflects the layout from before that item.
    val follow = remember(bottomKey) { atBottom }
    LaunchedEffect(bottomKey) {
        if (follow) {
            listState.scrollToItem(0)
        }
    }
    // A card opened by a tap leaves the list off the bottom, so the reader's own send follows regardless, also when a
    // snoozed reminder's row ends the chat below it.
    val pendingKey = pendingSendKey(rows)
    LaunchedEffect(pendingKey) {
        if (pendingKey != null) {
            listState.scrollToItem(0)
        }
    }
    LaunchedEffect(jumpTo) {
        if (jumpTo != null) {
            val index = rows.indexOfFirst { it is ChatRow.Item && it.message.id == jumpTo }
            if (index >= 0) {
                listState.animateScrollToItem(index)
                // The item now ends at the list's bottom edge; move its top to the top edge instead.
                val layout = listState.layoutInfo
                val item = layout.visibleItemsInfo.firstOrNull { it.index == index }
                if (item != null) {
                    val room = layout.viewportSize.height - layout.beforeContentPadding - layout.afterContentPadding
                    listState.animateScrollBy((item.size - room).toFloat())
                }
            }
            onJumped()
        }
    }
    LazyColumn(
        state = listState,
        modifier = modifier.fillMaxSize(),
        reverseLayout = true,
        contentPadding = PaddingValues(
            start = 16.dp + insets.calculateStartPadding(layoutDirection),
            end = 16.dp + insets.calculateEndPadding(layoutDirection),
            top = 12.dp + insets.calculateTopPadding(),
            bottom = 12.dp + insets.calculateBottomPadding(),
        ),
    ) {
        itemsIndexed(rows, key = { _, row -> row.key }) { index, row ->
            // No placement animation: a resizing card would leave its neighbours sliding behind it.
            val gap = when {
                index == rows.lastIndex -> 0.dp
                row is ChatRow.Activity && !row.isLive -> 0.dp
                row is ChatRow.Item && row.repeat && (rows[index + 1] as? ChatRow.Item)?.repeat == true -> 4.dp
                else -> 12.dp
            }
            val animated = Modifier.animateItem(placementSpec = null).padding(top = gap)
            when (row) {
                is ChatRow.Day -> DayChip(row.date, animated)
                is ChatRow.Item -> if (row.repeat) {
                    ScheduledRepeat(row.message, { listState.dispatchRawDelta(it) }, animated)
                } else {
                    MessageItem(row.message, onRetry, imageLoader, onOpenImage, mentions, animated)
                }
                is ChatRow.Activity -> ActivityCard(row.rows, row.seconds, row.isLive, row.sentAt, { listState.dispatchRawDelta(it) }, animated)
                is ChatRow.Command -> CommandCard(row, { onToggleCard(row.key) }, onRetry, { listState.dispatchRawDelta(it) }, animated)
                is ChatRow.Snoozed -> SnoozedReminderRow(row.reminder, onReminderDone, animated)
            }
        }
    }
}

@Composable
private fun DayChip(date: LocalDate, modifier: Modifier = Modifier) {
    val today = LocalDate.now()
    val label = when (date) {
        today -> stringResource(R.string.day_today)
        today.minusDays(1) -> stringResource(R.string.day_yesterday)
        else -> date.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM))
    }
    Row(
        modifier = modifier.fillMaxWidth().padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        HorizontalDivider(Modifier.weight(1f))
        Text(text = label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        HorizontalDivider(Modifier.weight(1f))
    }
}
