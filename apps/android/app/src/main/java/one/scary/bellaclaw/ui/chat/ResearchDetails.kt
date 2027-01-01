package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Article
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState
import one.scary.bellaclaw.ui.theme.emph

/** Digits of equal width, so a ticking time does not shift. */
internal val Tabular = TextStyle(fontFeatureSettings = "tnum")

/**
 * The research details that unfold under the tiles: the topic, the latest steps, older ones folded behind a row that
 * unfolds them, and Cancel research, off while it stops.
 */
@Composable
internal fun ResearchDetails(pill: ResearchPillState.Running, shape: Shape, onCancel: () -> Unit, modifier: Modifier = Modifier) {
    // A step that arrives, or the older steps unfolding, grow the details rather than jump.
    val motion = MaterialTheme.motionScheme
    Surface(shape = shape, color = MaterialTheme.colorScheme.surfaceContainerHighest, modifier = modifier.fillMaxWidth()) {
        Column(Modifier.animateContentSize(motion.defaultSpatialSpec())) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 6.dp),
            ) {
                Text(text = pill.topic, style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, lineHeight = 20.sp).emph())
                ResearchSteps(pill.steps)
            }
            val press = remember { MutableInteractionSource() }
            Surface(
                onClick = onCancel,
                enabled = pill.phase != ResearchPhase.Stopping,
                shape = pressedShape(press, rest = 24.dp, pressed = 12.dp),
                color = MaterialTheme.colorScheme.surface,
                interactionSource = press,
                modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 12.dp).height(48.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text(
                        stringResource(R.string.research_cancel),
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = LocalContentColor.current.copy(alpha = if (pill.phase == ResearchPhase.Stopping) DISABLED_ALPHA else 1f),
                    )
                }
            }
        }
    }
}

/** The latest [steps], and a row that unfolds the older ones. */
@Composable
private fun ResearchSteps(steps: List<ResearchStep>) {
    var showAll by rememberSaveable { mutableStateOf(false) }
    val shown = if (showAll) steps else steps.takeLast(LATEST_STEPS)
    val earlier = steps.size - shown.size
    val faded = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (earlier > 0) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.clickable { showAll = true },
            ) {
                Icon(Icons.Outlined.UnfoldMore, contentDescription = null, tint = faded, modifier = Modifier.size(20.dp))
                Text(
                    text = pluralStringResource(R.plurals.research_earlier, earlier, earlier),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 15.sp, lineHeight = 20.sp),
                    color = faded,
                )
            }
        }
        shown.forEach { step ->
            key(step.id) {
                ResearchStepRow(step)
            }
        }
    }
}

/** A step: its icon, what it did on what, what it found, and how long it took. */
@Composable
private fun ResearchStepRow(step: ResearchStep) {
    val faded = MaterialTheme.colorScheme.onSurfaceVariant
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(20.dp)) {
            when (step.state) {
                ResearchStepState.STARTED -> CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                ResearchStepState.FAILED -> Icon(
                    Icons.Outlined.ErrorOutline,
                    contentDescription = stringResource(R.string.activity_failed),
                    tint = MaterialTheme.colorScheme.error,
                )
                ResearchStepState.COMPLETED -> Icon(stepIcon(step.tool), contentDescription = null, tint = faded)
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(text = stepLabel(step), style = MaterialTheme.typography.bodyMedium.copy(fontSize = 15.sp, lineHeight = 20.sp), color = faded)
            step.result?.let { result ->
                Text(text = result, style = MaterialTheme.typography.bodySmall, color = faded)
            }
        }
        step.durationMs?.let { duration ->
            Text(text = stringResource(R.string.activity_duration, duration / 1000f), style = MaterialTheme.typography.bodySmall, color = faded)
        }
    }
}

/** "Searched “query”", "Read site", or while it runs "Searching “query”", "Reading site"; what it worked on stands out. */
@Composable
private fun stepLabel(step: ResearchStep): AnnotatedString {
    val running = step.state == ResearchStepState.STARTED
    val (word, detail) = if (step.tool == WEB_SEARCH) {
        val word = if (running) R.string.research_searching else R.string.research_searched
        stringResource(word) to query(step.detail)
    } else {
        val word = if (running) R.string.research_reading else R.string.research_read
        stringResource(word) to AnnotatedString(step.detail)
    }
    val strong = MaterialTheme.colorScheme.onSurface
    return buildAnnotatedString {
        append(word)
        append(" ")
        withStyle(SpanStyle(color = strong, fontWeight = FontWeight.SemiBold)) {
            append(detail)
        }
    }
}

private fun stepIcon(tool: String) = if (tool == WEB_SEARCH) {
    Icons.Outlined.Search
} else {
    Icons.AutoMirrored.Outlined.Article
}

/** A search query, in quotes and italic. */
@Composable
internal fun query(text: String): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(fontStyle = FontStyle.Italic)) {
        append(stringResource(R.string.research_quoted, text))
    }
}

/** "2:14": minutes and seconds. */
@Composable
internal fun formatElapsed(seconds: Long): String = stringResource(R.string.research_time, seconds / 60, seconds % 60)

private const val LATEST_STEPS = 4
private const val DISABLED_ALPHA = 0.38f
