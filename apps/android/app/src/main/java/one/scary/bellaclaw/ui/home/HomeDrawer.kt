package one.scary.bellaclaw.ui.home

import android.content.res.Configuration
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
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
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.ChatIcon
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.BellaClawTheme
import one.scary.bellaclaw.ui.theme.emph

/**
 * The list fades in under the cards over up to 40 dp, as far as it has gone under them, and out behind the floating
 * buttons over 136 dp.
 */
private val TOP_FADE = 40.dp
private val BOTTOM_FADE = 136.dp

/** The floating buttons: 60 dp, 16 dp from the screen's edges and above the navigation bar. */
private val BUTTON_MARGIN = 16.dp
private val BUTTON_SIZE = 60.dp

/** The strongest blur on the list's fading edges. */
private val EDGE_BLUR = 8.dp

/**
 * The full-screen drawer under the chat: the bot group pinned at the top, the plain chats newest first scrolling under
 * it, and Close with Settings and New chat floating over the list's bottom. Scrolling the list shrinks the cards. The
 * item of [frontChatId] is highlighted; an unread one is bold.
 */
@Composable
fun HomeDrawer(
    state: HomeUiState,
    frontChatId: String?,
    onOpenChat: (String) -> Unit,
    onNewChat: () -> Unit,
    onNewBot: () -> Unit,
    onOpenSettings: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val listState = rememberLazyListState()
    val cards = 1 + state.bots.size
    val cardShrinkPx = with(LocalDensity.current) { CARD_SHRINK.toPx() }
    val shrink by remember(listState, cards, cardShrinkPx) {
        derivedStateOf { cardShrink(listState.scroll(), cards, cardShrinkPx) }
    }
    val topFadePx = with(LocalDensity.current) { TOP_FADE.toPx() }
    // Nothing goes under the cards until they have shrunk, so the fade grows only with the scroll past that.
    val topFade by remember(listState, cards, cardShrinkPx, topFadePx) {
        derivedStateOf { (listState.scroll() - cardShrinkPx * cards).coerceIn(0f, topFadePx) }
    }
    val hazeState = rememberHazeState()
    val navigationBar = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    var groupHeight by remember { mutableIntStateOf(0) }

    Box(modifier = modifier.fillMaxSize().padding(top = 8.dp)) {
        LazyColumn(
            state = listState,
            contentPadding = PaddingValues(
                start = 12.dp,
                end = 12.dp,
                bottom = navigationBar + BUTTON_MARGIN + BUTTON_SIZE + BUTTON_MARGIN,
            ),
            modifier = Modifier.fillMaxSize().hazeSource(hazeState),
        ) {
            // The group holds its place at the list's top and gives the room its cards lose to the space under it, so the
            // list under it moves one for one with the group's bottom.
            stickyHeader(key = "bots") {
                Column {
                    BotGroup(
                        state = state,
                        frontChatId = frontChatId,
                        shrink = shrink,
                        onOpenChat = onOpenChat,
                        onNewBot = onNewBot,
                        modifier = Modifier.onSizeChanged { groupHeight = it.height },
                    )
                    Spacer(modifier = Modifier.height(CARD_SHRINK * cards * shrink))
                }
            }
            item {
                Text(
                    text = stringResource(R.string.home_chats),
                    style = MaterialTheme.typography.labelLarge.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 26.dp, bottom = 8.dp),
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
        TopFade(
            height = with(LocalDensity.current) { topFade.toDp() },
            hazeState = hazeState,
            modifier = Modifier.offset { IntOffset(0, groupHeight) },
        )
        BottomFade(
            height = BOTTOM_FADE + navigationBar,
            hazeState = hazeState,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(start = BUTTON_MARGIN, end = BUTTON_MARGIN, bottom = navigationBar + BUTTON_MARGIN),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FootButton(
                icon = Icons.Filled.Close,
                label = stringResource(R.string.action_close_menu),
                shape = RoundedCornerShape(topStart = 30.dp, bottomStart = 30.dp, topEnd = 10.dp, bottomEnd = 10.dp),
                onClick = onClose,
            )
            Spacer(modifier = Modifier.size(3.dp))
            val settingsShape = RoundedCornerShape(topStart = 10.dp, bottomStart = 10.dp, topEnd = 30.dp, bottomEnd = 30.dp)
            FootButton(
                icon = Icons.Outlined.Settings,
                label = stringResource(R.string.settings_title),
                shape = settingsShape,
                onClick = onOpenSettings,
                modifier = Modifier.screenOrigin(
                    OpenedFrom.SETTINGS,
                    settingsShape,
                    MaterialTheme.colorScheme.surfaceContainerHighest,
                    onOpenSettings,
                ),
            )
            Box(modifier = Modifier.weight(1f).padding(start = 3.dp), contentAlignment = Alignment.CenterEnd) {
                NewChatButton(onClick = onNewChat)
            }
        }
    }
}

/**
 * How far the list has scrolled while the group's item is its first; past it, further than the shrink and the fade
 * need, since the item is the cards at their smallest plus all they gave up.
 */
private fun LazyListState.scroll(): Float = if (firstVisibleItemIndex == 0) firstVisibleItemScrollOffset.toFloat() else Float.POSITIVE_INFINITY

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
 * Under the cards the list fades in from the drawer's background over [height], under a blur that is strongest where
 * the list has faded out.
 */
@Composable
private fun TopFade(height: Dp, hazeState: HazeState, modifier: Modifier = Modifier) {
    if (height <= 0.dp) {
        return
    }
    val background = MaterialTheme.colorScheme.surfaceContainerLow
    val heightPx = with(LocalDensity.current) { height.toPx() }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .hazeBlur(
                HazeInput.Sources(hazeState),
                edgeBlurStyle(HazeProgressive.verticalGradient(LinearOutSlowInEasing, 0f, 1f, heightPx, 0f)),
            )
            .drawWithContent {
                drawContent()
                drawRect(Brush.verticalGradient(0f to background, 1f to background.copy(alpha = 0f)))
            },
    )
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

/** Close or Settings: one half of the connected pair at the drawer's bottom start. */
@Composable
private fun FootButton(icon: ImageVector, label: String, shape: Shape, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onClick,
        shape = shape,
        color = MaterialTheme.colorScheme.surfaceContainerHighest,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = modifier.size(BUTTON_SIZE),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = label)
        }
    }
}

/** New chat at the drawer's bottom end, one line however large the text; a press rounds its corners. */
@Composable
private fun NewChatButton(onClick: () -> Unit) {
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()
    val corner by animateDpAsState(
        if (isPressed) 30.dp else 20.dp,
        MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "new chat press",
    )
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(corner),
        color = MaterialTheme.colorScheme.primary,
        contentColor = MaterialTheme.colorScheme.onPrimary,
        interactionSource = interactionSource,
        modifier = Modifier.heightIn(min = BUTTON_SIZE),
    ) {
        Row(
            modifier = Modifier.padding(start = 20.dp, end = 24.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Icons.Outlined.EditNote, contentDescription = null)
            Text(
                text = stringResource(R.string.action_new_chat),
                style = MaterialTheme.typography.bodyLarge.emph(),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** A chat's 54 dp pill; while it is unread and not in front it is bold with a primary icon, and screen readers hear "unread". */
@Composable
private fun ChatItem(
    icon: ImageVector,
    label: String,
    isSelected: Boolean,
    isUnread: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val isBold = isUnread && !isSelected
    val unread = stringResource(R.string.unread)
    val iconColor = if (isSelected) colors.onPrimaryContainer else if (isBold) colors.primary else colors.onSurfaceVariant
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 54.dp)
            .clip(RoundedCornerShape(27.dp))
            .background(if (isSelected) colors.primaryContainer else Color.Transparent)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { selected = isSelected }
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = if (isBold) unread else null,
            tint = iconColor,
        )
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp),
            fontWeight = if (isBold) FontWeight.SemiBold else FontWeight.Normal,
            color = if (isSelected) colors.onPrimaryContainer else colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Preview
@Preview(uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun HomeDrawerPreview() {
    BellaClawTheme {
        HomeDrawer(
            state = HomeUiState(
                bellaClaw = BellaClawSummary("bellaclaw", lastMessage = "Reminder set for 18:00."),
                bots = listOf(
                    BotSummary("agent:a", "Cook", BotIcon.BAKERY_DINING, isUnread = true, lastMessage = "Leek and potato soup, about 40 minutes."),
                    BotSummary("agent:b", "Promotion detector", BotIcon.SELL, lastMessage = "Lidl: Kerrygold butter −40% until Sunday."),
                ),
                chats = listOf(
                    PlainChatSummary("a", "Kotlin flow vs channel", ChatIcon.CODE, isUnread = true),
                    PlainChatSummary("b", null, ChatIcon.ROCKET),
                ),
            ),
            frontChatId = "bellaclaw",
            onOpenChat = {},
            onNewChat = {},
            onNewBot = {},
            onOpenSettings = {},
            onClose = {},
        )
    }
}
