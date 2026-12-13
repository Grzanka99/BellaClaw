package one.scary.bellaclaw.ui.home

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.RenderEffect
import android.graphics.Shader
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.components.BotAvatar
import one.scary.bellaclaw.ui.components.botColors
import one.scary.bellaclaw.ui.components.Dot
import one.scary.bellaclaw.ui.components.imageVector
import one.scary.bellaclaw.ui.components.styledText

/** A card is 76 dp at the top of the list and 48 dp once shrunk; cards are 2 dp apart, the group has 12 dp under it. */
private val CARD_HEIGHT = 76.dp
val CARD_SHRINK = 28.dp
private val CARD_GAP = 2.dp
val GROUP_BOTTOM = 12.dp

/** The group's height with [count] cards at [shrink], its 12 dp under it included. */
fun botGroupHeight(count: Int, shrink: Float): Dp = (CARD_HEIGHT - CARD_SHRINK * shrink) * count + CARD_GAP * (count - 1) + GROUP_BOTTOM

/**
 * BellaClaw's card, then a card per bot, oldest first, and the New bot plus on the group's bottom-end corner. With
 * [shrink] the cards shrink, the plus loses its ring and its sign, takes the last card's colour and turns into a drop
 * of liquid that pulls away on a neck and is drawn back into the last card. The item of [frontChatId] is selected.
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
    val lastColor = if (frontChatId == lastId) colors.secondaryContainer else colors.surfaceContainerHigh
    val drop = Drop(
        color = mixSrgb(colors.secondaryContainer, lastColor, (shrink / 0.35f).coerceIn(0f, 1f)),
        // Out and down, furthest near 0.35, then back up into the card.
        x = (28.5f * shrink - 42.5f * shrink * shrink).dp,
        y = (56f * shrink - 80f * shrink * shrink).dp,
        scale = 1f - 0.6f * shrink,
    )
    Box(modifier = modifier.fillMaxWidth()) {
        Liquid(shrink = shrink, drop = drop, cardColor = lastColor, modifier = Modifier.matchParentSize())
        Column(modifier = Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(CARD_GAP)) {
            BotCard(
                name = stringResource(R.string.bellaclaw_name),
                icon = Icons.Filled.SmartToy,
                avatarColor = colors.primary,
                avatarContentColor = colors.onPrimary,
                lastMessage = state.bellaClaw.lastMessage,
                isUnread = state.bellaClaw.isUnread,
                isSelected = frontChatId == state.bellaClaw.id,
                shrink = shrink,
                index = 0,
                count = count,
                onClick = { onOpenChat(state.bellaClaw.id) },
            )
            state.bots.forEachIndexed { index, bot ->
                val (avatarColor, avatarContentColor) = botColors(index)
                BotCard(
                    name = bot.name,
                    icon = bot.icon.imageVector,
                    avatarColor = avatarColor,
                    avatarContentColor = avatarContentColor,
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
 * The plus: 36 dp, centred 26 dp in from the group's end and 4 dp above its bottom, cut out of the drawer's background
 * by a ring, 4 dp thinning by 30 dp per unit of shrink, whose last 2 dp fade out. It moves and scales with the [drop]
 * and fades out once the liquid holds an identical drop; taps reach it only while it shows.
 */
@Composable
private fun NewBotButton(shrink: Float, drop: Drop, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val alpha = ((0.38f - shrink) * 30f).coerceIn(0f, 1f)
    val label = stringResource(R.string.action_new_bot)
    // 44 dp, so the ring stays inside the layer, which clips to its size while the alpha is below 1.
    Box(
        modifier = modifier
            .offset(x = (-4).dp, y = 18.dp)
            .size(44.dp)
            .graphicsLayer {
                translationX = drop.x.toPx()
                translationY = drop.y.toPx()
                scaleX = drop.scale
                scaleY = drop.scale
                this.alpha = alpha
            }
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
                val ringDp = (4f - 30f * shrink).coerceAtLeast(0f)
                val ring = ringDp.dp.toPx()
                if (ring > 0f) {
                    drawCircle(
                        colors.surfaceContainerLow.copy(alpha = (ringDp / 2f).coerceAtMost(1f)),
                        radius = 18.dp.toPx() + ring / 2f,
                        style = Stroke(ring),
                    )
                }
                drawCircle(drop.color, radius = 18.dp.toPx())
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Filled.Add,
            contentDescription = null,
            tint = colors.onSecondaryContainer,
            modifier = Modifier
                .size(20.dp)
                .graphicsLayer { this.alpha = (1f - 4f * shrink).coerceAtLeast(0f) },
        )
    }
}

/**
 * The liquid under the cards: a copy of the last card's bottom 40 dp, in [cardColor] and inset 1 dp, and the [drop],
 * blurred (sigma 6 dp) and cut at an alpha of 10/24, so the two merge on a neck with crisp edges. The blur grows an
 * edge by about 1 dp, which the inset takes back. It fades in over shrink 0 to 0.05, so the neck grows from the first
 * pixels of scroll. Its layer reaches 24 dp past the end and 56 dp below, so the blur is not clipped.
 */
@Composable
private fun Liquid(shrink: Float, drop: Drop, cardColor: Color, modifier: Modifier = Modifier) {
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
                val corner = CornerRadius((24f - 6f * shrink).dp.toPx() - inset)
                // The blur wears a round corner down more than a straight edge: the drop's corner is tighter while
                // the neck is out, or the card's edge shows a notch above it.
                val dropCorner = CornerRadius((18f - shrink).dp.toPx())
                val card = Path().apply {
                    addRoundRect(
                        RoundRect(
                            left = 16.dp.toPx() + inset,
                            top = height - 40.dp.toPx(),
                            right = width - 16.dp.toPx() - inset,
                            bottom = height - inset,
                            topLeftCornerRadius = CornerRadius.Zero,
                            topRightCornerRadius = CornerRadius.Zero,
                            bottomRightCornerRadius = dropCorner,
                            bottomLeftCornerRadius = corner,
                        ),
                    )
                }
                drawPath(card, cardColor)
                drawCircle(
                    drop.color,
                    radius = 18.dp.toPx() * drop.scale,
                    center = Offset(width - 26.dp.toPx() + drop.x.toPx(), height - 4.dp.toPx() + drop.y.toPx()),
                )
            },
    )
}

/** sRGB component mix, as the design's CSS color-mix does (Compose's lerp mixes in Oklab). */
private fun mixSrgb(from: Color, to: Color, fraction: Float): Color = Color(
    red = from.red + (to.red - from.red) * fraction,
    green = from.green + (to.green - from.green) * fraction,
    blue = from.blue + (to.blue - from.blue) * fraction,
    alpha = from.alpha + (to.alpha - from.alpha) * fraction,
)

/**
 * A card at [index] of [count]. With [shrink] it goes from 76 to 48 dp, its avatar from 40 to 24 dp and its name from
 * 18 to 15 sp, and its last message fades out. The group's outer corners go from 24 to 18 dp, its inner ones stay
 * 4 dp; a selected card keeps its place in the group's shape.
 */
@Composable
private fun BotCard(
    name: String,
    icon: ImageVector,
    avatarColor: Color,
    avatarContentColor: Color,
    lastMessage: String?,
    isUnread: Boolean,
    isSelected: Boolean,
    shrink: Float,
    index: Int,
    count: Int,
    onClick: () -> Unit,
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
            BotAvatar(
                icon = icon,
                color = avatarColor,
                contentColor = avatarContentColor,
                size = 40.dp - 16.dp * shrink,
                modifier = Modifier.padding(end = 4.dp * (1f - shrink)),
            )
        },
        trailingContent = if (isUnread && !isSelected) {
            { Dot(MaterialTheme.colorScheme.primary, Modifier.semantics { contentDescription = unread }) }
        } else {
            null
        },
        supportingContent = lastMessage?.let { text ->
            {
                Text(
                    text = remember(text) { styledText(text).text },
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
        modifier = Modifier.fillMaxWidth().height(CARD_HEIGHT - CARD_SHRINK * shrink),
    ) {
        Text(
            text = name,
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = (18f - 3f * shrink).sp, lineHeight = 24.sp, letterSpacing = 0.sp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
