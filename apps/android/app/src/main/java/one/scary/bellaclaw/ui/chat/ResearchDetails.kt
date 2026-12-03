package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Article
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.StopCircle
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.ResearchStepState

/** Digits of equal width, so a ticking time does not shift. */
internal val Tabular = TextStyle(fontFeatureSettings = "tnum")

/**
 * The open card's details: sources read, steps and the elapsed time; the latest steps, older ones folded behind a row
 * that unfolds them; Cancel research, off while it stops. Scrolls when taller than the room it has.
 */
@Composable
internal fun ResearchDetails(pill: ResearchPillState.Running, elapsedSeconds: Long, onCancel: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier = modifier.verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp, bottom = 16.dp)) {
            Stat(pill.sources.toString(), pluralStringResource(R.plurals.research_sources_read, pill.sources), Modifier.weight(1f))
            Stat(pill.steps.size.toString(), pluralStringResource(R.plurals.research_steps, pill.steps.size), Modifier.weight(1f))
            Stat(formatElapsed(elapsedSeconds), stringResource(R.string.research_elapsed), Modifier.weight(1f))
        }
        ResearchSteps(pill.steps)
        TextButton(
            onClick = onCancel,
            enabled = pill.phase != ResearchPhase.Stopping,
            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
            // The button's own padding lines its icon up with the steps' circles.
            modifier = Modifier.padding(top = 12.dp).offset(x = (-12).dp),
        ) {
            Icon(Icons.Outlined.StopCircle, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(stringResource(R.string.research_cancel))
        }
    }
}

@Composable
private fun Stat(value: String, label: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .background(MaterialTheme.colorScheme.surface.copy(alpha = STAT_ALPHA), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Text(text = value, style = MaterialTheme.typography.titleMedium.merge(Tabular), maxLines = 1)
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = LocalContentColor.current.copy(alpha = STAT_LABEL_ALPHA),
            maxLines = 1,
        )
    }
}

/** The latest [steps], and a row that unfolds the older ones. */
@Composable
private fun ResearchSteps(steps: List<ResearchStep>) {
    var showAll by rememberSaveable { mutableStateOf(false) }
    val shown = if (showAll) steps else steps.takeLast(LATEST_STEPS)
    val earlier = steps.size - shown.size
    val faded = LocalContentColor.current.copy(alpha = FADED_ALPHA)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (earlier > 0) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.clickable { showAll = true }.padding(start = 4.dp),
            ) {
                Icon(Icons.Outlined.UnfoldMore, contentDescription = null, tint = faded, modifier = Modifier.size(16.dp))
                Text(
                    text = pluralStringResource(R.plurals.research_earlier, earlier, earlier),
                    style = MaterialTheme.typography.bodySmall,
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

/** A step as the chat's activity shows one, on the card's colours: what it did, what it found, how long it took. */
@Composable
private fun ResearchStepRow(step: ResearchStep) {
    val faded = LocalContentColor.current.copy(alpha = FADED_ALPHA)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(36.dp).background(MaterialTheme.colorScheme.surface.copy(alpha = CIRCLE_ALPHA), CircleShape),
        ) {
            when (step.state) {
                ResearchStepState.STARTED -> CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                ResearchStepState.FAILED -> Icon(
                    Icons.Outlined.ErrorOutline,
                    contentDescription = stringResource(R.string.activity_failed),
                    tint = MaterialTheme.colorScheme.error,
                    modifier = Modifier.size(20.dp),
                )
                ResearchStepState.COMPLETED -> Icon(stepIcon(step.tool), contentDescription = null, modifier = Modifier.size(20.dp))
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(text = stepLabel(step), style = MaterialTheme.typography.bodyMedium)
            step.result?.let { result ->
                Text(text = result, style = MaterialTheme.typography.bodySmall, color = faded)
            }
        }
        step.durationMs?.let { duration ->
            Text(text = stringResource(R.string.activity_duration, duration / 1000f), style = MaterialTheme.typography.bodySmall, color = faded)
        }
    }
}

/** "Searched “query”", "Read site", or while it runs "Searching “query”", "Reading site"; another tool's own label. */
@Composable
private fun stepLabel(step: ResearchStep): AnnotatedString {
    val running = step.state == ResearchStepState.STARTED
    val (word, detail) = when (step.tool) {
        WEB_SEARCH -> {
            val word = if (running) R.string.research_searching else R.string.research_searched
            stringResource(word) to query(step.detail)
        }
        WEB_FETCH -> {
            val word = if (running) R.string.research_reading else R.string.research_read
            stringResource(word) to AnnotatedString(step.detail)
        }
        else -> return AnnotatedString(step.label)
    }
    return buildAnnotatedString {
        append(word)
        append(" ")
        append(detail)
    }
}

private fun stepIcon(tool: String) = when (tool) {
    WEB_SEARCH -> Icons.Outlined.Search
    WEB_FETCH -> Icons.AutoMirrored.Outlined.Article
    else -> toolIcon(tool)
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
private const val STAT_ALPHA = 0.55f
private const val STAT_LABEL_ALPHA = 0.8f
private const val CIRCLE_ALPHA = 0.6f
private const val FADED_ALPHA = 0.75f
