package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.animateColor
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDp
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.rememberTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.lerp
import androidx.compose.ui.text.lerp
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import dev.chrisbanes.haze.HazeState
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.first
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

/** Every move of the research pill takes this long, on [PillEasing], so it reads as one surface changing shape. */
private const val PILL_MILLIS = 450
private val PillEasing = CubicBezierEasing(0.2f, 0f, 0f, 1f)

/** How long the pill fades as it folds away. */
private const val AWAY_FADE_MILLIS = 250

private fun <T> move(): FiniteAnimationSpec<T> = tween(PILL_MILLIS, easing = PillEasing)

/** A linear fade over [length] of [PILL_MILLIS], after [delay] of it. */
private fun fade(length: Float, delay: Float = 0f): FiniteAnimationSpec<Float> =
    tween((PILL_MILLIS * length).roundToInt(), (PILL_MILLIS * delay).roundToInt(), LinearEasing)

/** The pill's shapes: the strip, the card it unwraps into, and the green Done pill. */
private enum class PillForm { FOLDED, OPEN, DONE }

private fun <T> PillForm.pick(folded: T, open: T, done: T): T = when (this) {
    PillForm.FOLDED -> folded
    PillForm.OPEN -> open
    PillForm.DONE -> done
}

/**
 * BellaClaw's research under the lists' pill. Running, a 40 dp strip that a tap ([onToggle]) unwraps, while [isOpen],
 * into a card floating over the conversation: the bar keeps the strip's height, so the chat does not move. Completed,
 * a green pill whose tap opens the answer ([onOpenAnswer]) and that × or a swipe dismisses ([onDismiss]). It comes
 * and goes folding up. It blurs what [hazeState] captures behind it. The open card ends above the screen's bottom
 * [bottomCover] px (the composer); its details scroll within.
 */
@Composable
fun ResearchPill(
    pill: ResearchPillState?,
    isOpen: Boolean,
    hazeState: HazeState,
    onToggle: () -> Unit,
    onCancel: () -> Unit,
    onDismiss: (String) -> Unit,
    onOpenAnswer: (String) -> Unit,
    bottomCover: () -> Int,
    modifier: Modifier = Modifier,
) {
    // The last pill stays while it folds away.
    var last by remember { mutableStateOf(pill) }
    SideEffect {
        if (pill != null) {
            last = pill
        }
    }
    val presence = remember { MutableTransitionState(pill != null) }
    presence.targetState = pill != null
    val shown = pill ?: last
    if (shown == null || (!presence.currentState && !presence.targetState)) {
        return
    }
    val presenceTransition = rememberTransition(presence, label = "research presence")
    val reveal = presenceTransition.animateFloat({ move() }, label = "reveal") { if (it) 1f else 0f }
    val opacity = presenceTransition.animateFloat({ tween(AWAY_FADE_MILLIS, easing = LinearEasing) }, label = "opacity") { if (it) 1f else 0f }
    key(shown.runId) {
        ResearchSlot(shown, isOpen, { reveal.value }, { opacity.value }, hazeState, onToggle, onCancel, onDismiss, onOpenAnswer, bottomCover, modifier)
    }
}

/**
 * One run's pill. Its parts resize and move between the [PillForm]s on one transition; an open card folds before it
 * turns Done. The slot it takes in the bar is the strip's (or the Done pill's) times [reveal]: the open card overflows it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ResearchSlot(
    pill: ResearchPillState,
    isOpen: Boolean,
    reveal: () -> Float,
    opacity: () -> Float,
    hazeState: HazeState,
    onToggle: () -> Unit,
    onCancel: () -> Unit,
    onDismiss: (String) -> Unit,
    onOpenAnswer: (String) -> Unit,
    bottomCover: () -> Int,
    modifier: Modifier,
) {
    // The running pill stays drawn while an open card folds before it turns Done.
    var lastRunning by remember { mutableStateOf(pill as? ResearchPillState.Running) }
    SideEffect {
        if (pill is ResearchPillState.Running) {
            lastRunning = pill
        }
    }
    val target = when {
        pill is ResearchPillState.Done -> PillForm.DONE
        isOpen -> PillForm.OPEN
        else -> PillForm.FOLDED
    }
    val forms = remember { MutableTransitionState(target) }
    LaunchedEffect(target) {
        if (target == PillForm.DONE && forms.targetState == PillForm.OPEN) {
            forms.targetState = PillForm.FOLDED
            snapshotFlow { forms.isIdle }.first { it }
        }
        forms.targetState = target
    }
    val done = (pill as? ResearchPillState.Done)?.takeIf { forms.targetState == PillForm.DONE }
    val running = pill as? ResearchPillState.Running ?: lastRunning
    val elapsed = elapsedSeconds(running?.startedAt?.takeIf { done == null })

    val transition = rememberTransition(forms, label = "research")
    val rowHeight by transition.animateDp({ move() }, label = "row") { it.pick(40.dp, 56.dp, 56.dp) }
    val slotHeight by transition.animateDp({ move() }, label = "slot") { it.pick(40.dp, 40.dp, 56.dp) }
    val startPadding by transition.animateDp({ move() }, label = "start") { it.pick(13.dp, 8.dp, 8.dp) }
    val endPadding by transition.animateDp({ move() }, label = "end") { it.pick(10.dp, 12.dp, 4.dp) }
    val gap by transition.animateDp({ move() }, label = "gap") { it.pick(10.dp, 12.dp, 12.dp) }
    val leadSize by transition.animateDp({ move() }, label = "lead") { it.pick(16.dp, 40.dp, 40.dp) }
    val iconSize by transition.animateDp({ move() }, label = "icon size") { it.pick(0.dp, 18.dp, 18.dp) }
    val corner by transition.animateDp({ move() }, label = "corner") { it.pick(20.dp, 28.dp, 20.dp) }
    val colors = MaterialTheme.colorScheme
    val extra = BellaClawThemeTokens.extraColors
    val container by transition.animateColor({ move() }, label = "container") {
        it.pick(
            colors.surfaceContainerHighest.copy(alpha = STRIP_ALPHA),
            colors.secondaryContainer.copy(alpha = CARD_ALPHA),
            extra.doneContainer.copy(alpha = STRIP_ALPHA),
        )
    }
    val content by transition.animateColor({ move() }, label = "content") {
        it.pick(colors.onSurface, colors.onSecondaryContainer, extra.onDoneContainer)
    }
    val chevronColor by transition.animateColor({ move() }, label = "chevron color") {
        it.pick(colors.onSurfaceVariant, colors.onSecondaryContainer, extra.onDoneContainer)
    }
    val lift = transition.animateFloat({ move() }, label = "lift") { it.pick(0f, 1f, 0f) }
    val compact by transition.animateFloat({ move() }, label = "compact") { it.pick(0f, 1f, 1f) }
    val doneness = transition.animateFloat({ move() }, label = "done") { it.pick(0f, 0f, 1f) }
    val turn by transition.animateFloat({ move() }, label = "turn") { it.pick(0f, 180f, 0f) }
    val topicShown = transition.animateFloat({ move() }, label = "topic") { it.pick(0f, 1f, 1f) }
    val topicAlpha = transition.animateFloat(
        { if (targetState == PillForm.FOLDED) fade(0.4f) else fade(0.6f, delay = 0.25f) },
        label = "topic alpha",
    ) { it.pick(0f, 1f, 1f) }
    val iconAlpha = transition.animateFloat(
        { if (targetState == PillForm.OPEN) fade(0.6f, delay = 0.3f) else fade(0.6f) },
        label = "icon alpha",
    ) { it.pick(0f, 1f, 0f) }
    val metaShown = transition.animateFloat({ move() }, label = "meta") { it.pick(1f, 0f, 1f) }
    val metaAlpha = transition.animateFloat({ fade(0.4f) }, label = "meta alpha") { it.pick(1f, 0f, 1f) }
    val detailsShown = transition.animateFloat({ move() }, label = "details") { it.pick(0f, 1f, 0f) }
    val detailsAlpha = transition.animateFloat(
        { if (targetState == PillForm.OPEN) fade(0.7f, delay = 0.15f) else fade(0.4f) },
        label = "details alpha",
    ) { it.pick(0f, 1f, 0f) }

    val shape = RoundedCornerShape(corner)
    val swipe = rememberSwipeToDismissBoxState()
    Box(
        modifier = modifier
            // Clipped to the slot while it comes or goes folded; the open card overflows it, and fades as it folds.
            .graphicsLayer { clip = reveal() < 1f && detailsShown.value == 0f }
            .layout { measurable, constraints ->
                // The bar starts at the screen's top, so the room below the slot reaches the screen's bottom.
                val room = constraints.maxHeight - bottomCover() - COVER_GAP.roundToPx()
                val maxHeight = room.coerceAtLeast((rowHeight + SLOT_BOTTOM).roundToPx())
                val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = maxHeight))
                val slot = ((slotHeight + SLOT_BOTTOM).roundToPx() * reveal()).roundToInt()
                layout(placeable.width, slot) { placeable.place(0, 0) }
            },
    ) {
        SwipeToDismissBox(
            state = swipe,
            backgroundContent = {},
            gesturesEnabled = done != null,
            onDismiss = { onDismiss(pill.runId) },
            modifier = Modifier.padding(start = 8.dp, end = 8.dp, bottom = SLOT_BOTTOM),
        ) {
            Column(
                modifier = Modifier
                    .graphicsLayer {
                        alpha = opacity()
                        translationY = (1f - reveal()) * -AWAY_RISE.toPx()
                        scaleX = lerp(AWAY_SCALE, 1f, reveal())
                        scaleY = scaleX
                    }
                    .dropShadow(shape) {
                        radius = 32.dp.toPx()
                        offset = Offset(0f, 12.dp.toPx())
                        alpha = 0.22f * lift.value
                    }
                    .dropShadow(shape) {
                        radius = 6.dp.toPx()
                        offset = Offset(0f, 2.dp.toPx())
                        alpha = 0.12f * lift.value
                    }
                    .frosted(hazeState, shape)
                    .background(container, shape),
            ) {
                CompositionLocalProvider(LocalContentColor provides content) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(gap),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(rowHeight)
                            .clickable {
                                if (done == null) {
                                    onToggle()
                                } else {
                                    done.answerMessageId?.let(onOpenAnswer)
                                }
                            }
                            .padding(start = startPadding, end = endPadding),
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(leadSize)) {
                            ResearchArc(
                                still = running?.phase == ResearchPhase.Stopping,
                                modifier = Modifier.matchParentSize().graphicsLayer { alpha = 1f - doneness.value },
                            )
                            Icon(
                                imageVector = phaseIcon(running?.phase),
                                contentDescription = null,
                                modifier = Modifier.size(iconSize).graphicsLayer { alpha = iconAlpha.value },
                            )
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .matchParentSize()
                                    .graphicsLayer { alpha = doneness.value }
                                    .background(extra.online, CircleShape),
                            ) {
                                Icon(Icons.Outlined.Check, contentDescription = null, tint = colors.surface, modifier = Modifier.size(20.dp))
                            }
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = pill.topic,
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.revealHeight { topicShown.value }.graphicsLayer { alpha = topicAlpha.value },
                            )
                            Text(
                                text = phaseLine(running?.phase, done, lerp(FontWeight.SemiBold, FontWeight.Normal, compact)),
                                style = lerp(MaterialTheme.typography.bodyMedium, MaterialTheme.typography.bodySmall, compact),
                                color = content.copy(alpha = lerp(1f, PHASE_COMPACT_ALPHA, compact)),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Box(modifier = Modifier.revealWidth { metaShown.value }.graphicsLayer { alpha = metaAlpha.value }) {
                            if (done != null) {
                                DoneMeta(done)
                            } else {
                                RunningMeta(elapsed, running?.sources ?: 0)
                            }
                        }
                        if (done != null) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.size(40.dp).clip(CircleShape).clickable { onDismiss(done.runId) },
                            ) {
                                Icon(
                                    Icons.Outlined.Close,
                                    contentDescription = stringResource(R.string.research_dismiss),
                                    tint = content.copy(alpha = DONE_CLOSE_ALPHA),
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        } else {
                            Icon(
                                Icons.Outlined.ExpandMore,
                                contentDescription = stringResource(if (isOpen) R.string.research_hide else R.string.research_show),
                                tint = chevronColor,
                                modifier = Modifier.size(20.dp).graphicsLayer { rotationZ = turn },
                            )
                        }
                    }
                    if (running != null && (forms.currentState == PillForm.OPEN || forms.targetState == PillForm.OPEN)) {
                        ResearchDetails(
                            pill = running,
                            elapsedSeconds = elapsed,
                            onCancel = onCancel,
                            modifier = Modifier
                                .revealHeight { detailsShown.value }
                                .graphicsLayer {
                                    alpha = detailsAlpha.value
                                    translationY = (1f - detailsShown.value) * -DETAILS_RISE.toPx()
                                },
                        )
                    }
                }
            }
        }
    }
}

private val SLOT_BOTTOM = 4.dp
private val COVER_GAP = 8.dp
private val AWAY_RISE = 12.dp
private val DETAILS_RISE = 16.dp
private const val AWAY_SCALE = 0.97f
private const val STRIP_ALPHA = 0.88f
private const val CARD_ALPHA = 0.97f
private const val PHASE_COMPACT_ALPHA = 0.8f
private const val DONE_CLOSE_ALPHA = 0.8f
