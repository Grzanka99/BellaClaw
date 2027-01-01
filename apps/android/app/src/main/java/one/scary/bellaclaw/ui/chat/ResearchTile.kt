package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens
import one.scary.bellaclaw.ui.theme.emph

/**
 * The research as a tile of the live block. Running: the thinking shape, the phase and the time, and a chevron; a tap
 * ([onToggle]) unfolds the details under the tiles while [isOpen]. Done: a green Answer tile with the time and the
 * sources; a tap scrolls to the answer ([onOpenAnswer]), and its cross or a swipe dismisses it ([onDismiss]).
 * [running]: the last run shown running, kept while its face fades into the done one.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ResearchTile(
    pill: ResearchPillState,
    running: ResearchPillState.Running?,
    isOpen: Boolean,
    elapsedSeconds: Long,
    shape: Shape,
    onToggle: () -> Unit,
    onDismiss: (String) -> Unit,
    onOpenAnswer: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val done = pill as? ResearchPillState.Done
    val extra = BellaClawThemeTokens.extraColors
    val colors = MaterialTheme.colorScheme
    val effects = MaterialTheme.motionScheme.defaultEffectsSpec<Color>()
    val container by animateColorAsState(if (done != null) extra.doneContainer else colors.surfaceContainerHighest, effects, label = "research tile")
    val content by animateColorAsState(if (done != null) extra.onDoneContainer else colors.onSurface, effects, label = "research text")
    key(pill.runId) {
        val swipe = rememberSwipeToDismissBoxState()
        SwipeToDismissBox(
            state = swipe,
            backgroundContent = {},
            gesturesEnabled = done != null,
            onDismiss = { onDismiss(pill.runId) },
            modifier = modifier,
        ) {
            Surface(
                onClick = {
                    if (done == null) {
                        onToggle()
                    } else {
                        done.answerMessageId?.let(onOpenAnswer)
                    }
                },
                shape = shape,
                color = container,
                contentColor = content,
                modifier = Modifier.fillMaxSize(),
            ) {
                val motion = MaterialTheme.motionScheme
                AnimatedContent(
                    targetState = done,
                    transitionSpec = { fadeIn(motion.defaultEffectsSpec()) togetherWith fadeOut(motion.fastEffectsSpec()) },
                    contentKey = { it != null },
                    contentAlignment = Alignment.CenterStart,
                    label = "research tile",
                ) { shown ->
                    if (shown == null) {
                        RunningContent(running, isOpen, elapsedSeconds)
                    } else {
                        DoneContent(shown, onDismiss)
                    }
                }
            }
        }
    }
}

@Composable
private fun RunningContent(running: ResearchPillState.Running?, isOpen: Boolean, elapsedSeconds: Long) {
    val turn by animateFloatAsState(if (isOpen) HALF_TURN else 0f, MaterialTheme.motionScheme.defaultSpatialSpec(), label = "research chevron")
    val label = stringResource(if (isOpen) R.string.research_hide else R.string.research_show)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        modifier = Modifier.fillMaxSize().padding(horizontal = 9.dp, vertical = 6.dp).semantics(mergeDescendants = true) { contentDescription = label },
    ) {
        ThinkingShape(size = 28.dp, still = running?.phase == ResearchPhase.Stopping)
        Text(
            text = phaseWord(running?.phase),
            style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, lineHeight = 20.sp).emph(),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = formatElapsed(elapsedSeconds),
            style = MaterialTheme.typography.bodySmall.copy(fontSize = 13.sp, fontWeight = FontWeight.Medium).merge(Tabular),
            modifier = Modifier.padding(start = 4.dp),
            color = androidx.compose.material3.LocalContentColor.current.copy(alpha = META_ALPHA),
        )
        Icon(Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.size(18.dp).rotate(turn))
    }
}

@Composable
private fun DoneContent(done: ResearchPillState.Done, onDismiss: (String) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxSize().padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = stringResource(R.string.research_answer),
                style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, lineHeight = 18.sp).emph(),
                maxLines = 1,
            )
            Text(
                text = formatElapsed(done.seconds) + stringResource(R.string.research_separator) +
                    pluralStringResource(R.plurals.research_sources, done.sources, done.sources),
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp).merge(Tabular),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = { onDismiss(done.runId) }) {
            Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.research_dismiss))
        }
    }
}

/** What a running research does now, in one word. */
@Composable
private fun phaseWord(phase: ResearchPhase?): String = when (phase) {
    is ResearchPhase.Searching -> stringResource(R.string.research_searching)
    is ResearchPhase.Reading -> stringResource(R.string.research_reading)
    ResearchPhase.Writing -> stringResource(R.string.research_writing)
    ResearchPhase.Stopping -> stringResource(R.string.research_stopping)
    ResearchPhase.Starting, null -> stringResource(R.string.research_starting)
}

/** The seconds since [startedAt], ticking every second; 0 without a start. */
@Composable
internal fun elapsedSeconds(startedAt: Instant?): Long {
    val now by produceState(Instant.now(), startedAt) {
        while (startedAt != null) {
            value = Instant.now()
            delay(1_000 - Duration.between(startedAt, value).toMillis().mod(1_000L))
        }
    }
    if (startedAt == null) {
        return 0
    }
    return Duration.between(startedAt, now).seconds.coerceAtLeast(0)
}

private const val HALF_TURN = 180f
private const val META_ALPHA = 0.8f
