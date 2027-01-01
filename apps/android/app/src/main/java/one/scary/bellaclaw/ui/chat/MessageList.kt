package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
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
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import java.time.LocalDate
import kotlinx.coroutines.launch
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Mention
import one.scary.bellaclaw.model.MessageImage
import one.scary.bellaclaw.ui.components.formatDate
import one.scary.bellaclaw.ui.theme.loud

/**
 * The conversation, newest at the bottom. [rows] come newest first. User messages are bubbles,
 * assistant replies plain full-width text.
 * A reply's activity card shows below the newest row while the reply is in progress and stays the same
 * item below the reply once it lands; rows fade in and out. A card opened or closed by a tap keeps its
 * header in place and moves the rows below it instead.
 * A row that arrives at the bottom grows in, and a reply that takes the live card's place grows from its height. With
 * [showGreeting], a new chat's greeting stands at the bottom and shrinks away under the first message.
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
    showGreeting: Boolean = false,
) {
    val listState = rememberLazyListState()
    val arrivals = remember { Arrivals() }
    arrivals.update(rows, isEmptyChat = showGreeting)
    // The greeting stays while it shrinks away under the first message.
    val greeting = remember { MutableTransitionState(showGreeting) }
    greeting.targetState = showGreeting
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
            // No placement animation: a resizing card would leave its neighbours sliding behind it. A row that arrives
            // at the bottom grows in instead, so the rows above slide up rather than jump.
            val gap = when {
                index == rows.lastIndex -> 0.dp
                row is ChatRow.Activity && !row.isLive -> 0.dp
                row is ChatRow.Item && row.repeat && (rows[index + 1] as? ChatRow.Item)?.repeat == true -> 4.dp
                else -> 12.dp
            }
            val animated = Modifier
                .animateItem(fadeInSpec = null, placementSpec = null, fadeOutSpec = null)
                .growIn(arrivals, row.key)
                .padding(top = gap)
            when (row) {
                is ChatRow.Day -> DayChip(row.date, animated)
                is ChatRow.Item -> if (row.repeat) {
                    ScheduledRepeat(row.message, { listState.dispatchRawDelta(it) }, animated)
                } else {
                    MessageItem(row.message, onRetry, imageLoader, onOpenImage, mentions, animated)
                }
                is ChatRow.Activity -> ActivityCard(
                    row.rows,
                    row.seconds,
                    row.isLive,
                    row.sentAt,
                    { listState.dispatchRawDelta(it) },
                    if (row.isLive) animated.onSizeChanged { arrivals.liveHeight = it.height } else animated,
                )
                is ChatRow.Command -> CommandCard(row, { onToggleCard(row.key) }, onRetry, { listState.dispatchRawDelta(it) }, animated)
                is ChatRow.Snoozed -> SnoozedReminderRow(row.reminder, onReminderDone, animated)
            }
        }
        if (greeting.currentState || greeting.targetState) {
            item(key = GREETING_KEY) {
                AnimatedVisibility(
                    visibleState = greeting,
                    enter = expandVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) + fadeIn(MaterialTheme.motionScheme.defaultEffectsSpec()),
                    exit = shrinkVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) + fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()),
                ) {
                    Text(
                        text = stringResource(R.string.new_chat_greeting),
                        style = MaterialTheme.typography.displaySmall.copy(fontSize = 40.sp, lineHeight = 46.sp).loud(),
                        modifier = Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 12.dp),
                    )
                }
            }
        }
    }
}

private const val GREETING_KEY = "greeting"

/**
 * Which rows grow in: those that arrive at the bottom after the list first showed rows, not older ones loaded above; a
 * new chat's greeting stands for its empty first draw.
 * A reply that takes the place of the live activity card grows from that card's height ([liveHeight]).
 */
private class Arrivals {
    private val known = HashSet<String>()
    private var isPrimed = false
    private var lastRows: List<ChatRow> = emptyList()
    /** By row key, the height in px each arriving row starts from, until it first shows. */
    private val starts = HashMap<String, Int>()
    var liveHeight = 0

    fun update(rows: List<ChatRow>, isEmptyChat: Boolean) {
        if (rows === lastRows) {
            return
        }
        if (!isPrimed) {
            isPrimed = rows.isNotEmpty() || isEmptyChat
            rows.forEach { known += it.key }
            lastRows = rows
            return
        }
        // Cards and snoozed reminders end the chat below its newest message; history starts at the newest message known.
        val newestKnown = rows.indexOfFirst { it.key in known && it !is ChatRow.Activity && it !is ChatRow.Snoozed }
            .let { if (it < 0) rows.size else it }
        val liveGone = lastRows.firstOrNull { it is ChatRow.Activity && it.isLive }?.takeIf { live -> rows.none { it.key == live.key } }
        rows.take(newestKnown).forEachIndexed { index, row ->
            if (row.key !in known) {
                starts[row.key] = if (index == liveIndex(lastRows) && liveGone != null && row is ChatRow.Item) liveHeight else 0
            }
        }
        rows.forEach { known += it.key }
        lastRows = rows
    }

    /** Where the live card was in [rows], below the snoozed reminders. */
    private fun liveIndex(rows: List<ChatRow>): Int = rows.indexOfFirst { it is ChatRow.Activity && it.isLive }

    /** The height [key] starts growing from, once; null when it shows at once. */
    fun take(key: String): Int? = starts.remove(key)
}

/** Grows the row [key] in when it arrived: its height from where it starts to its own, with the default spring, fading in. */
@Composable
private fun Modifier.growIn(arrivals: Arrivals, key: String): Modifier {
    val start = remember { arrivals.take(key) }
    if (start == null) {
        return this
    }
    val progress = remember { Animatable(0f) }
    val shown = remember { Animatable(if (start > 0) 1f else 0f) }
    val motion = MaterialTheme.motionScheme
    LaunchedEffect(Unit) {
        launch { shown.animateTo(1f, motion.defaultEffectsSpec()) }
        progress.animateTo(1f, motion.defaultSpatialSpec())
    }
    return this
        .clipToBounds()
        .layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            val height = lerp(start.coerceAtMost(placeable.height), placeable.height, progress.value).coerceAtLeast(0)
            layout(placeable.width, height) { placeable.place(0, 0) }
        }
        .graphicsLayer { alpha = shown.value }
}

@Composable
private fun DayChip(date: LocalDate, modifier: Modifier = Modifier) {
    val today = LocalDate.now()
    val label = when (date) {
        today -> stringResource(R.string.day_today)
        today.minusDays(1) -> stringResource(R.string.day_yesterday)
        else -> formatDate(date)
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
