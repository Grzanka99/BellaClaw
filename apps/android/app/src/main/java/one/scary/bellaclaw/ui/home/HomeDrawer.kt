package one.scary.bellaclaw.ui.home

import android.content.res.Configuration
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListLayoutInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationDrawerItemDefaults
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazeProgressive
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.blur.HazeBlurStyle
import dev.chrisbanes.haze.blur.hazeBlur
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ChatIcon
import one.scary.bellaclaw.ui.components.BellaClawAvatar
import one.scary.bellaclaw.ui.components.Dot
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.theme.BellaClawTheme

/** The cards shrink over the list's first 120 dp of scroll. */
private val SHRINK_RANGE = 120.dp

/** A card is 76 dp at the top of the list and 48 dp once shrunk; the group has 12 dp under it. */
private val CARD_HEIGHT = 76.dp
private val CARD_SHRINK = 28.dp
private val GROUP_BOTTOM = 12.dp

/** The list fades in under the cards over up to 40 dp, and out behind the floating buttons over 136 dp. */
private val TOP_FADE = 40.dp
private val BOTTOM_FADE = 136.dp

/** The floating buttons: 56 dp, 16 dp from the screen's edges and above the navigation bar. */
private val BUTTON_MARGIN = 16.dp
private val BUTTON_SIZE = 56.dp

/** The strongest blur on the list's fading edges. */
private val EDGE_BLUR = 8.dp

/**
 * The full-screen drawer under the chat: BellaClaw's card pinned under the title, the plain chats newest first
 * scrolling under it, and Settings and New chat floating over the list's bottom. Scrolling the list shrinks the card.
 * The item of [frontChatId] is highlighted; the others show a dot while unread.
 */
@Composable
fun HomeDrawer(
    state: HomeUiState,
    frontChatId: String?,
    onOpenChat: (String) -> Unit,
    onNewChat: () -> Unit,
    onOpenSettings: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val listState = rememberLazyListState()
    val range = with(LocalDensity.current) { SHRINK_RANGE.toPx() }
    val shrink by remember(listState, range) { derivedStateOf { listState.layoutInfo.cardShrink(range) } }
    val hazeState = rememberHazeState()
    val navigationBar = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val groupHeight = CARD_HEIGHT + GROUP_BOTTOM

    Column(modifier = modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.height(64.dp).padding(start = 28.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.bellaclaw_name),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = onClose) {
                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.action_close_menu))
            }
        }
        // The list fills the rest and never moves; the card is drawn over its top. Runs on under the navigation bar.
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            ChatList(
                state = state,
                frontChatId = frontChatId,
                onOpenChat = onOpenChat,
                listState = listState,
                contentPadding = PaddingValues(
                    top = groupHeight,
                    bottom = navigationBar + BUTTON_MARGIN + BUTTON_SIZE + BUTTON_MARGIN,
                ),
                visibleTop = { groupHeight - CARD_SHRINK * shrink },
                fade = { TOP_FADE * shrink },
                modifier = Modifier.fillMaxSize().hazeSource(hazeState),
            )
            val fade = TOP_FADE * shrink
            if (fade > 0.dp) {
                // Strongest where the list has faded out under the card, gone where it is opaque.
                val fadePx = with(LocalDensity.current) { fade.toPx() }
                Box(
                    modifier = Modifier
                        .offset(y = groupHeight - CARD_SHRINK * shrink)
                        .fillMaxWidth()
                        .height(fade)
                        .hazeBlur(
                            HazeInput.Sources(hazeState),
                            edgeBlurStyle(HazeProgressive.verticalGradient(LinearOutSlowInEasing, 0f, 1f, fadePx, 0f)),
                        ),
                )
            }
            BottomFade(
                height = BOTTOM_FADE + navigationBar,
                hazeState = hazeState,
                modifier = Modifier.align(Alignment.BottomCenter),
            )
            BellaClawCard(
                summary = state.bellaClaw,
                isSelected = frontChatId == state.bellaClaw.id,
                shrink = shrink,
                index = 0,
                count = 1,
                onClick = { onOpenChat(state.bellaClaw.id) },
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = GROUP_BOTTOM),
            )
            FloatingActionButton(
                onClick = onOpenSettings,
                shape = CircleShape,
                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                contentColor = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = BUTTON_MARGIN, bottom = navigationBar + BUTTON_MARGIN),
            ) {
                Icon(Icons.Outlined.Settings, contentDescription = stringResource(R.string.settings_title))
            }
            ExtendedFloatingActionButton(
                onClick = onNewChat,
                icon = { Icon(Icons.Outlined.EditNote, contentDescription = null) },
                text = { Text(stringResource(R.string.action_new_chat)) },
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = BUTTON_MARGIN, bottom = navigationBar + BUTTON_MARGIN),
            )
        }
    }
}

/**
 * [cardShrink] for this layout. The list's top padding and its first item ("Chats") are together taller than the
 * range, so while the first item shows, its offset is the scroll; past it the scroll is beyond the range. Likewise
 * the bottom padding and a row are taller than the range, so a list whose last item does not show can scroll it all.
 */
private fun LazyListLayoutInfo.cardShrink(range: Float): Float {
    val first = visibleItemsInfo.firstOrNull() ?: return 0f
    val last = visibleItemsInfo.last()
    val scroll = if (first.index == 0) -first.offset.toFloat() else range
    if (last.index != totalItemsCount - 1) {
        return cardShrink(scroll, scroll + range, range)
    }
    val remaining = last.offset + last.size + afterContentPadding - viewportEndOffset
    return cardShrink(scroll, scroll + remaining, range)
}

/** The list's own background shows through, so the blur adds no tint and no noise. */
@Composable
private fun edgeBlurStyle(progressive: HazeProgressive): HazeBlurStyle {
    val background = MaterialTheme.colorScheme.surfaceContainerLow
    return HazeBlurStyle {
        blurRadius(EDGE_BLUR)
        noiseFactor(0f)
        colorEffects(emptyList())
        backgroundColor(background)
        progressive(progressive)
    }
}

/**
 * Behind the floating buttons the list fades into the drawer's background on an eased gradient, solid over its last
 * 16 %. A progressive blur under it eases in over the gradient's first 60 %, so it grows with the gradient's opacity.
 */
@Composable
private fun BottomFade(height: Dp, hazeState: HazeState, modifier: Modifier = Modifier) {
    val background = MaterialTheme.colorScheme.surfaceContainerLow
    val heightPx = with(LocalDensity.current) { height.toPx() }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .hazeBlur(
                HazeInput.Sources(hazeState),
                edgeBlurStyle(HazeProgressive.verticalGradient(FastOutLinearInEasing, 0f, 0f, heightPx * 0.6f, 1f)),
            )
            .drawWithContent {
                drawContent()
                drawRect(
                    Brush.verticalGradient(
                        0f to background.copy(alpha = 0f),
                        0.12f to background.copy(alpha = 0.08f),
                        0.24f to background.copy(alpha = 0.24f),
                        0.36f to background.copy(alpha = 0.45f),
                        0.48f to background.copy(alpha = 0.68f),
                        0.60f to background.copy(alpha = 0.86f),
                        0.72f to background.copy(alpha = 0.96f),
                        0.84f to background,
                    ),
                )
            },
    )
}

/**
 * The plain chats under a "Chats" heading. Nothing shows above [visibleTop] (under the card); below it the list
 * fades in over [fade].
 */
@Composable
private fun ChatList(
    state: HomeUiState,
    frontChatId: String?,
    onOpenChat: (String) -> Unit,
    listState: LazyListState,
    contentPadding: PaddingValues,
    visibleTop: () -> Dp,
    fade: () -> Dp,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        state = listState,
        contentPadding = contentPadding,
        modifier = modifier
            .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
            .drawWithContent {
                drawContent()
                val top = visibleTop().toPx()
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Transparent,
                        1f to Color.Black,
                        startY = top,
                        endY = top + fade().toPx().coerceAtLeast(1f),
                    ),
                    blendMode = BlendMode.DstIn,
                )
            },
    ) {
        item {
            Text(
                text = stringResource(R.string.home_chats),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 28.dp, end = 28.dp, top = 18.dp, bottom = 8.dp),
            )
        }
        items(state.chats, key = { it.id }) { chat ->
            ChatItem(
                icon = chat.icon.imageVector,
                label = chat.title ?: stringResource(R.string.new_chat_title),
                isSelected = frontChatId == chat.id,
                isUnread = chat.isUnread,
                onClick = { onOpenChat(chat.id) },
            )
        }
    }
}

/**
 * A bot's card in the group pinned under the title, at [index] of [count]. With [shrink] it goes from 76 to 48 dp,
 * its avatar from 40 to 24 dp and its name from 18 to 15 sp, and its last message fades out. The group's outer
 * corners go from 24 to 18 dp, its inner ones stay 4 dp; a selected card keeps its place in the group's shape.
 */
@Composable
private fun BellaClawCard(
    summary: BellaClawSummary,
    isSelected: Boolean,
    shrink: Float,
    index: Int,
    count: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val outer = 24.dp - 6.dp * shrink
    val inner = 4.dp
    val top = if (index == 0) outer else inner
    val bottom = if (index == count - 1) outer else inner
    val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
    val unread = stringResource(R.string.unread)
    SegmentedListItem(
        selected = isSelected,
        onClick = onClick,
        shapes = ListItemDefaults.shapes(shape = shape, selectedShape = shape),
        colors = ListItemDefaults.segmentedColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
        verticalAlignment = Alignment.CenterVertically,
        contentPadding = PaddingValues(start = 16.dp, end = 20.dp),
        leadingContent = {
            // The item puts 12 dp after it; the design has 16 dp at full size.
            BellaClawAvatar(size = 40.dp - 16.dp * shrink, modifier = Modifier.padding(end = 4.dp * (1f - shrink)))
        },
        trailingContent = if (summary.isUnread && !isSelected) {
            { Dot(MaterialTheme.colorScheme.primary, Modifier.semantics { contentDescription = unread }) }
        } else {
            null
        },
        supportingContent = summary.lastMessage?.let { text ->
            {
                Text(
                    text = text,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .heightIn(max = 20.dp * (1f - shrink))
                        .clipToBounds()
                        .graphicsLayer { alpha = (1f - 2f * shrink).coerceAtLeast(0f) },
                )
            }
        },
        modifier = modifier.fillMaxWidth().height(CARD_HEIGHT - CARD_SHRINK * shrink),
    ) {
        Text(
            text = stringResource(R.string.bellaclaw_name),
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = (18f - 3f * shrink).sp, lineHeight = 24.sp, letterSpacing = 0.sp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** A chat's 56 dp pill, in the chat's own colours and regular weight; a dot shows while it is unread and not in front. */
@Composable
private fun ChatItem(
    icon: ImageVector,
    label: String,
    isSelected: Boolean,
    isUnread: Boolean,
    onClick: () -> Unit,
) {
    val unread = stringResource(R.string.unread)
    NavigationDrawerItem(
        icon = { Icon(icon, contentDescription = null) },
        label = {
            Text(
                text = label,
                fontWeight = FontWeight.Normal,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        badge = {
            if (isUnread && !isSelected) {
                Dot(
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.semantics { contentDescription = unread },
                )
            }
        },
        selected = isSelected,
        onClick = onClick,
        colors = NavigationDrawerItemDefaults.colors(
            selectedTextColor = MaterialTheme.colorScheme.onSurface,
            unselectedTextColor = MaterialTheme.colorScheme.onSurface,
            selectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
        ),
        modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
    )
}

@Preview
@Preview(uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun HomeDrawerPreview() {
    BellaClawTheme {
        HomeDrawer(
            state = HomeUiState(
                bellaClaw = BellaClawSummary("bellaclaw", lastMessage = "Reminder set for 18:00."),
                chats = listOf(
                    PlainChatSummary("a", "Kotlin flow vs channel", ChatIcon.CODE, isUnread = true),
                    PlainChatSummary("b", null, ChatIcon.ROCKET),
                ),
            ),
            frontChatId = "bellaclaw",
            onOpenChat = {},
            onNewChat = {},
            onOpenSettings = {},
            onClose = {},
        )
    }
}
