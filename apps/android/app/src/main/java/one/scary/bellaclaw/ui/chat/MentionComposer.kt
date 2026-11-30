package one.scary.bellaclaw.ui.chat

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.model.Mention

/** The "@" being typed at [start] of the draft, and the [matches] the picker lists for it. */
data class MentionPickerState(val start: Int, val matches: List<Mention>)

/**
 * The picker for [draft]: the last "@" that starts a word, its query running to the end of the draft, and
 * the [mentions] whose name or an alias starts with the query, ignoring case. Null for a "!" command, with
 * no such "@", right after a pick (the query is a name and one space), or when nothing matches.
 */
fun mentionPickerState(draft: String, mentions: List<Mention>): MentionPickerState? {
    if (draft.startsWith("!")) {
        return null
    }
    val start = draft.indices.lastOrNull { draft[it] == '@' && (it == 0 || draft[it - 1].isWhitespace()) } ?: return null
    val query = draft.substring(start + 1)
    if (mentions.any { query == it.name + " " }) {
        return null
    }
    val matches = mentions.filter { mention ->
        (listOf(mention.name) + mention.aliases).any { it.startsWith(query, ignoreCase = true) }
    }
    if (matches.isEmpty()) {
        return null
    }
    return MentionPickerState(start, matches)
}

/** [draft] with the picker's "@query" replaced by [mention]'s name and a space. */
fun pickMention(draft: String, picker: MentionPickerState, mention: Mention): String =
    draft.substring(0, picker.start) + "@" + mention.name + " "

/**
 * Where [text] mentions one of [mentions]: an "@" that starts a word, then a name exactly, followed by the end
 * or a character that is not a letter or digit; the longest such name wins. None in a "!" command.
 */
fun mentionSpans(text: String, mentions: List<Mention>): List<IntRange> {
    if (text.startsWith("!")) {
        return emptyList()
    }
    val spans = mutableListOf<IntRange>()
    var index = 0
    while (index < text.length) {
        val startsWord = text[index] == '@' && (index == 0 || text[index - 1].isWhitespace())
        val name = if (startsWord) {
            mentions.map { it.name }.filter { name ->
                val end = index + 1 + name.length
                text.startsWith(name, index + 1) && (end == text.length || !text[end].isLetterOrDigit())
            }.maxByOrNull { it.length }
        } else {
            null
        }
        if (name == null) {
            index++
        } else {
            spans += index until index + 1 + name.length
            index += 1 + name.length
        }
    }
    return spans
}

/** [text] with [style] on each of its [mentionSpans]. */
fun mentionText(text: String, mentions: List<Mention>, style: SpanStyle): AnnotatedString = buildAnnotatedString {
    append(text)
    mentionSpans(text, mentions).forEach { addStyle(style, it.first, it.last + 1) }
}

/** The contacts matching the "@" being typed, inside the composer box above the field; a tap picks one. */
@Composable
fun MentionPicker(picker: MentionPickerState, onPick: (Mention) -> Unit) {
    Column(Modifier.heightIn(max = 280.dp).verticalScroll(rememberScrollState()).padding(top = 8.dp)) {
        picker.matches.forEach { mention ->
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onPick(mention) }
                    .padding(horizontal = 20.dp, vertical = 8.dp),
            ) {
                Text(
                    text = mention.name,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    modifier = Modifier.alignByBaseline(),
                )
                Text(
                    text = mention.aliases.joinToString(", "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).alignByBaseline(),
                )
            }
        }
        HorizontalDivider(Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

/** Draws each mention of [mentions] in [style]. */
class MentionTransformation(private val mentions: List<Mention>, private val style: SpanStyle) : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText =
        TransformedText(mentionText(text.text, mentions, style), OffsetMapping.Identity)
}
