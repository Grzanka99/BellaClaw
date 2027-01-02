package one.scary.bellaclaw.ui.home

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.RenderEffect
import android.graphics.Shader
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asComposeRenderEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.ui.components.BellaClawAvatar
import one.scary.bellaclaw.ui.components.BotAvatar
import one.scary.bellaclaw.ui.components.mixSrgb
import one.scary.bellaclaw.ui.components.styledText
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.loud

/** What each card gives up in height as it shrinks. */
val CARD_SHRINK = 28.dp

/** BellaClaw's card and avatar are larger than a bot's. */
private val BELLA_HEIGHT = 84.dp
private val CARD_HEIGHT = 76.dp
private val BELLA_AVATAR = 56.dp
private val AVATAR = 52.dp
private val CARD_GAP = 3.dp

/** Corners: 8 dp inside the group, 28 dp at its outside; the card in front is a panel, BellaClaw's rounder. */
private val INNER = 8.dp
private val OUTER = 28.dp
private val PANEL = 38.dp
private val BELLA_PANEL = 42.dp

/**
 * BellaClaw's card, then a card per bot, oldest first, and the New bot plus on the group's bottom-end corner, on the
 * drawer's background. The card of [frontChatId] is a rounded panel in the primary container. With [shrink] the cards
 * shrink, the plus loses its ring and its sign, takes the last card's colour and turns into a drop of liquid that
 * pulls away on a neck and is drawn back into the last card.
 */
@Composable
fun BotGroup(
    state: HomeUiState,
    frontChatId: String?,
    shrink: Float,
    onOpenChat: (String) -> Unit,
    onNewBot: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val count = 1 + state.bots.size
    val lastId = state.bots.lastOrNull()?.id ?: state.bellaClaw.id
    val isLastSelected = frontChatId == lastId
    val lastColor = if (isLastSelected) colors.primaryContainer else colors.surfaceContainerHigh
    val isBellaOnly = state.bots.isEmpty()
    val lastOuter = if (isBellaOnly) BELLA_PANEL else if (isLastSelected) PANEL else OUTER
    val lastHeight = if (isBellaOnly) BELLA_HEIGHT else CARD_HEIGHT
    val drop = Drop(
        color = mixSrgb(colors.primary, lastColor, (shrink / 0.35f).coerceIn(0f, 1f)),
        // Out and down, furthest near 0.35, then back up into the card.
        x = (28.5f * shrink - 42.5f * shrink * shrink).dp,
        y = (56f * shrink - 80f * shrink * shrink).dp,
        scale = 1f - 0.6f * shrink,
    )
    Box(modifier = modifier.fillMaxWidth().background(colors.surfaceContainerLow)) {
        Liquid(
            shrink = shrink,
            drop = drop,
            cardColor = lastColor,
            corner = minOf(lastOuter, (lastHeight - CARD_SHRINK * shrink) / 2),
            modifier = Modifier.matchParentSize(),
        )
        Column(verticalArrangement = Arrangement.spacedBy(CARD_GAP)) {
            BotCard(
                name = stringResource(R.string.bellaclaw_name),
                icon = null,
                lastMessage = state.bellaClaw.lastMessage,
                isUnread = state.bellaClaw.isUnread,
                isSelected = frontChatId == state.bellaClaw.id,
                shrink = shrink,
                index = 0,
                count = count,
                onClick = { onOpenChat(state.bellaClaw.id) },
            )
            state.bots.forEachIndexed { index, bot ->
                BotCard(
                    name = bot.name,
                    icon = bot.icon,
                    lastMessage = bot.lastMessage,
                    isUnread = bot.isUnread,
                    isSelected = frontChatId == bot.id,
                    shrink = shrink,
                    index = index + 1,
                    count = count,
                    onClick = { onOpenChat(bot.id) },
                )
            }
        }
        NewBotButton(shrink = shrink, drop = drop, onClick = onNewBot, modifier = Modifier.align(Alignment.BottomEnd))
    }
}

/** Where the drop is: its colour, its move from the corner and its scale. */
private class Drop(val color: Color, val x: Dp, val y: Dp, val scale: Float)

/**
 * The plus: 48 dp, centred 20 dp in from the group's end and 6 dp above its bottom, cut out of the drawer's background
 * by a ring, 5 dp thinning by 30 dp per unit of shrink, whose last 2 dp fade out. It moves and scales with the [drop]
 * and fades out once the liquid holds an identical drop; taps reach it only while it shows.
 */
@Composable
private fun NewBotButton(shrink: Float, drop: Drop, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val alpha = ((0.38f - shrink) * 30f).coerceIn(0f, 1f)
    val label = stringResource(R.string.action_new_bot)
    // 58 dp, so the ring stays inside the layer, which clips to its size while the alpha is below 1.
    Box(
        modifier = modifier
            .offset(x = 9.dp, y = 23.dp)
            .size(58.dp)
            .graphicsLayer {
                translationX = drop.x.toPx()
                translationY = drop.y.toPx()
                scaleX = drop.scale
                scaleY = drop.scale
                this.alpha = alpha
            }
            .screenOrigin(OpenedFrom.NEW_BOT, CircleShape, drop.color, onClick)
            .then(
                if (alpha > 0f) {
                    Modifier
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClick = onClick)
                        .semantics { contentDescription = label }
                } else {
                    Modifier
                },
            )
            .drawBehind {
                // A band outside the plus, as the design's box-shadow; its last 2 dp fade out, so it never thins to a hairline.
                val ringDp = (5f - 30f * shrink).coerceAtLeast(0f)
                val ring = ringDp.dp.toPx()
                if (ring > 0f) {
                    drawCircle(
                        colors.surfaceContainerLow.copy(alpha = (ringDp / 2f).coerceAtMost(1f)),
                        radius = 24.dp.toPx() + ring / 2f,
                        style = Stroke(ring),
                    )
                }
                drawCircle(drop.color, radius = 24.dp.toPx())
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Filled.Add,
            contentDescription = null,
            tint = colors.onPrimary,
            modifier = Modifier.graphicsLayer { this.alpha = (1f - 4f * shrink).coerceAtLeast(0f) },
        )
    }
}

/**
 * The liquid under the cards: a copy of the last card's bottom 40 dp, in [cardColor] with its bottom [corner] and inset
 * 1 dp, and the [drop], blurred (sigma 6 dp) and cut at an alpha of 10/24, so the two merge on a neck with crisp edges.
 * The blur grows an edge by about 1 dp, which the inset takes back. It fades in over shrink 0 to 0.05, so the neck grows
 * from the first pixels of scroll. Its layer reaches 24 dp past the end and 56 dp below, so the blur is not clipped.
 */
@Composable
private fun Liquid(shrink: Float, drop: Drop, cardColor: Color, corner: Dp, modifier: Modifier = Modifier) {
    val density = LocalDensity.current
    val effect = remember(density) {
        val sigma = with(density) { 6.dp.toPx() }
        // A blur effect takes a radius and turns it into sigma = 0.57735 * radius + 0.5.
        val radius = (sigma - 0.5f) / 0.57735f
        val blur = RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.DECAL)
        val threshold = ColorMatrix(
            floatArrayOf(
                1f, 0f, 0f, 0f, 0f,
                0f, 1f, 0f, 0f, 0f,
                0f, 0f, 1f, 0f, 0f,
                0f, 0f, 0f, 24f, -10f * 255f,
            ),
        )
        RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(threshold), blur).asComposeRenderEffect()
    }
    val alpha = (shrink * 20f).coerceAtMost(1f)
    if (alpha == 0f) {
        return
    }
    val extraEnd = 24.dp
    val extraBottom = 56.dp
    Spacer(
        modifier = modifier
            .layout { measurable, constraints ->
                val width = constraints.maxWidth
                val height = constraints.maxHeight
                val placeable = measurable.measure(
                    Constraints.fixed(width + extraEnd.roundToPx(), height + extraBottom.roundToPx()),
                )
                layout(width, height) { placeable.place(0, 0) }
            }
            .graphicsLayer {
                renderEffect = effect
                this.alpha = alpha
            }
            .drawBehind {
                val width = size.width - extraEnd.toPx()
                val height = size.height - extraBottom.toPx()
                val inset = 1.dp.toPx()
                // The blur wears a round corner down more than a straight edge: the drop's corner is tighter while
                // the neck is out, or the card's edge shows a notch above it.
                val card = Path().apply {
                    addRoundRect(
                        RoundRect(
                            left = inset,
                            top = height - 40.dp.toPx(),
                            right = width - inset,
                            bottom = height - inset,
                            topLeftCornerRadius = CornerRadius.Zero,
                            topRightCornerRadius = CornerRadius.Zero,
                            bottomRightCornerRadius = CornerRadius((corner - 3.dp + 2.dp * shrink).toPx()),
                            bottomLeftCornerRadius = CornerRadius(corner.toPx() - inset),
                        ),
                    )
                }
                drawPath(card, cardColor)
                drawCircle(
                    drop.color,
                    radius = 24.dp.toPx() * drop.scale,
                    center = Offset(width - 20.dp.toPx() + drop.x.toPx(), height - 6.dp.toPx() + drop.y.toPx()),
                )
            },
    )
}

/**
 * A card at [index] of [count], BellaClaw's when [icon] is null: taller, with a larger avatar and a loud name. While it
 * is unread and not in front its avatar is filled and its text bold. It grows with its text; with [shrink] it gives up
 * 28 dp, its avatar half its size and its last message, which fades out. The card in front is a rounded panel in the
 * primary container; the others take the group's shape.
 */
@Composable
private fun BotCard(
    name: String,
    icon: BotIcon?,
    lastMessage: String?,
    isUnread: Boolean,
    isSelected: Boolean,
    shrink: Float,
    index: Int,
    count: Int,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val isBella = icon == null
    val isLast = index == count - 1
    val panel = if (isBella) BELLA_PANEL else PANEL
    val top = if (isSelected || isBella && isLast) panel else if (index == 0) OUTER else INNER
    val bottom = if (isSelected || isBella && isLast) panel else if (isLast) OUTER else INNER
    val topCorner by animateDpAsState(top, motion.defaultSpatialSpec(), label = "card top")
    val bottomCorner by animateDpAsState(bottom, motion.defaultSpatialSpec(), label = "card bottom")
    val shape = RoundedCornerShape(topStart = topCorner, topEnd = topCorner, bottomStart = bottomCorner, bottomEnd = bottomCorner)
    val container by animateColorAsState(
        if (isSelected) colors.primaryContainer else colors.surfaceContainerHigh,
        motion.defaultEffectsSpec(),
        label = "card",
    )
    val content = if (isSelected) colors.onPrimaryContainer else colors.onSurface
    val isFilled = isUnread && !isSelected
    val unread = stringResource(R.string.unread)
    // The last card leaves room for the plus.
    val end = if (!isLast) 18.dp else if (isBella) 40.dp else 52.dp
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = (if (isBella) BELLA_HEIGHT else CARD_HEIGHT) - CARD_SHRINK * shrink)
            .clip(shape)
            .background(container)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { selected = isSelected }
            .padding(start = 14.dp, end = end, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // BellaClaw's avatar reaches 2 dp into the gaps either side, so every name starts at one line.
        val size = (if (isBella) BELLA_AVATAR else AVATAR) * (1f - 0.5f * shrink)
        // On the primary container a tint would vanish, so the read avatar of the chat in front is the surface.
        val tint = if (isSelected) colors.surface else if (isBella) mixSrgb(colors.surface, colors.primary, 0.23f) else null
        val avatarModifier = if (isFilled) Modifier.semantics { contentDescription = unread } else Modifier
        Box(modifier = Modifier.width(AVATAR * (1f - 0.5f * shrink)).wrapContentWidth(unbounded = true)) {
            if (icon == null) {
                BellaClawAvatar(size = size, modifier = avatarModifier, filled = isFilled, tint = tint)
            } else {
                BotAvatar(icon = icon, size = size, modifier = avatarModifier, filled = isFilled, tint = tint)
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            val nameStyle = if (isBella) {
                MaterialTheme.typography.bodyLarge.copy(fontSize = (20f - 2f * shrink).sp, lineHeight = 1.2.em).loud()
            } else {
                MaterialTheme.typography.bodyLarge.copy(
                    fontSize = 17.sp,
                    lineHeight = 22.sp,
                    fontWeight = if (isFilled) FontWeight.Bold else FontWeight.Medium,
                )
            }
            Text(text = name, style = nameStyle, color = content, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (lastMessage != null) {
                val messageColor = if (isSelected) content.copy(alpha = 0.8f) else if (isFilled) colors.onSurface else colors.onSurfaceVariant
                Text(
                    text = remember(lastMessage) { styledText(lastMessage).text },
                    style = MaterialTheme.typography.bodyMedium.copy(
                        fontSize = 14.sp,
                        lineHeight = 19.sp,
                        fontWeight = if (isFilled) FontWeight.Medium else FontWeight.Normal,
                    ),
                    color = messageColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .clipToBounds()
                        .layout { measurable, constraints ->
                            val placeable = measurable.measure(constraints)
                            layout(placeable.width, (placeable.height * (1f - shrink)).roundToInt()) { placeable.place(0, 0) }
                        }
                        .graphicsLayer { alpha = (1f - 2f * shrink).coerceAtLeast(0f) },
                )
            }
        }
    }
}
