package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeState
import kotlinx.coroutines.flow.drop
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.CommandEntry
import one.scary.bellaclaw.model.ImageRefusal
import one.scary.bellaclaw.model.Mention

/**
 * The message box: attach button, text, the picked images in a row that scrolls sideways and why the last pick
 * was refused above them, and beside it one button that changes shape and icon: Dictate ([onDictate]) while the box
 * is empty, Send once there is something to send; while [dictation] listens, the box
 * becomes [DictationBar]. Its box floats over the conversation as frosted glass from [hazeState].
 * A draft starting with "!" offers the [commands] palette, and a recognised command its usage and choices.
 * An "@" starting a word offers the matching [mentions]; a known mention shows in the primary colour.
 * Images pasted into the text, from the clipboard or the keyboard, go to [onPasteImages].
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Composer(
    draft: String,
    commands: List<CommandEntry>,
    mentions: List<Mention>,
    placeholder: String,
    attachmentUris: List<String>,
    attachmentRefusal: ImageRefusal?,
    canSend: Boolean,
    onDraftChange: (String) -> Unit,
    onAttach: () -> Unit,
    onPasteImages: (List<String>) -> Unit,
    onRemoveAttachment: (Int) -> Unit,
    onSend: () -> Unit,
    thumbnailLoader: ThumbnailLoader,
    dictation: Dictation,
    onDictate: () -> Unit,
    hazeState: HazeState,
    modifier: Modifier = Modifier,
) {
    val focusRequester = remember { FocusRequester() }
    var focusAfterDictation by remember { mutableStateOf(false) }
    val finishDictation = { focus: Boolean ->
        focusAfterDictation = focus
        dictation.finish()
    }
    if (dictation.isListening) {
        DictationBar(
            dictation = dictation,
            onFinish = { finishDictation(false) },
            onEditText = { finishDictation(true) },
            hazeState = hazeState,
            modifier = modifier,
        )
        return
    }
    val field = remember { TextFieldState(draft) }
    // Texts typed that [draft] has yet to come back with, oldest first.
    val reported = remember { mutableListOf<String>() }
    val reportDraft by rememberUpdatedState(onDraftChange)
    LaunchedEffect(field) {
        snapshotFlow { field.text.toString() }.drop(1).collect { text ->
            reported += text
            reportDraft(text)
        }
    }
    // Text put in from outside (a pick, a cleared box after sending) gets the cursor at its end.
    LaunchedEffect(draft) {
        val echo = reported.lastIndexOf(draft)
        reported.subList(0, echo + 1).clear()
        if (echo < 0 && field.text.toString() != draft) {
            field.setTextAndPlaceCursorAtEnd(draft)
        }
    }
    LaunchedEffect(focusAfterDictation) {
        if (focusAfterDictation) {
            focusRequester.requestFocus()
            focusAfterDictation = false
        }
    }
    val isEmpty = draft.isEmpty() && attachmentUris.isEmpty()
    val command = commandComposerState(draft, commands)
    val primary = MaterialTheme.colorScheme.primary
    val mentionPicker = mentionPickerState(draft, mentions)
    val highlight = remember(command is CommandComposerState.Recognised, mentions, primary) {
        if (command is CommandComposerState.Recognised) {
            commandWordHighlight(SpanStyle(color = primary))
        } else {
            mentionHighlight(mentions, SpanStyle(color = primary))
        }
    }
    val motion = MaterialTheme.motionScheme
    // Empty, the field and the button meet in tight corners; with something to send both round off.
    val tight by animateDpAsState(if (isEmpty) TIGHT else ROUND, motion.defaultSpatialSpec(), label = "composer corners")
    val fieldShape = RoundedCornerShape(topStart = ROUND, bottomStart = ROUND, topEnd = tight, bottomEnd = tight)
    val interactionSource = remember { MutableInteractionSource() }
    val isFocused by interactionSource.collectIsFocusedAsState()
    Column(modifier = modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
        if (command is CommandComposerState.Recognised) {
            CommandHints(
                recognised = command,
                onChoice = { choice ->
                    if (draft.last().isWhitespace()) {
                        onDraftChange("$draft$choice ")
                    } else {
                        onDraftChange("$draft $choice ")
                    }
                },
                hazeState = hazeState,
            )
            Spacer(Modifier.height(6.dp))
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Bottom,
        ) {
            Surface(
                shape = fieldShape,
                color = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = GLASS_ALPHA),
                border = if (command is CommandComposerState.Recognised || isFocused) {
                    BorderStroke(2.dp, primary)
                } else {
                    null
                },
                modifier = Modifier.weight(1f).heightIn(min = FIELD_HEIGHT).frosted(hazeState, fieldShape),
            ) {
                Column {
                    if (command is CommandComposerState.Palette) {
                        CommandPalette(palette = command, onPick = { entry -> onDraftChange("!${entry.name} ") })
                    }
                    mentionPicker?.let { picker ->
                        MentionPicker(picker = picker, onPick = { mention -> onDraftChange(pickMention(draft, picker, mention)) })
                    }
                    if (attachmentUris.isNotEmpty()) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .horizontalScroll(rememberScrollState())
                                .padding(start = 12.dp, top = 12.dp, end = 12.dp),
                        ) {
                            attachmentUris.forEachIndexed { index, uri ->
                                AttachmentPreview(uri = uri, loader = thumbnailLoader, onRemove = { onRemoveAttachment(index) })
                            }
                        }
                    }
                    attachmentRefusal?.let { reason ->
                        Text(
                            text = when (reason) {
                                ImageRefusal.TOO_LARGE -> stringResource(R.string.error_image_too_large)
                                ImageRefusal.UNSUPPORTED_TYPE -> stringResource(R.string.error_image_type)
                                ImageRefusal.TOO_MANY -> stringResource(R.string.error_image_count)
                            },
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.padding(start = 16.dp, top = 12.dp, end = 16.dp),
                        )
                    }
                    Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(start = 6.dp, end = 16.dp)) {
                        if (command is CommandComposerState.Recognised) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.padding(vertical = 6.dp).size(48.dp),
                            ) {
                                Icon(Icons.Outlined.Terminal, contentDescription = null, tint = primary)
                            }
                        } else {
                            IconButton(onClick = onAttach, modifier = Modifier.padding(vertical = 6.dp)) {
                                Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.action_attach_image))
                            }
                        }
                        val colors = TextFieldDefaults.colors(
                            focusedContainerColor = Color.Transparent,
                            unfocusedContainerColor = Color.Transparent,
                            focusedIndicatorColor = Color.Transparent,
                            unfocusedIndicatorColor = Color.Transparent,
                        )
                        BasicTextField(
                            state = field,
                            textStyle = LocalTextStyle.current.merge(color = colors.focusedTextColor),
                            cursorBrush = SolidColor(colors.cursorColor),
                            lineLimits = TextFieldLineLimits.MultiLine(maxHeightInLines = 5),
                            outputTransformation = highlight,
                            interactionSource = interactionSource,
                            modifier = Modifier
                                .weight(1f)
                                .defaultMinSize(minHeight = FIELD_HEIGHT)
                                .focusRequester(focusRequester)
                                .contentReceiver { content ->
                                    if (!content.hasMediaType(MediaType.Image)) {
                                        return@contentReceiver content
                                    }
                                    val uris = mutableListOf<String>()
                                    val rest = content.consume { item -> item.uri?.let { uris += it.toString() } != null }
                                    onPasteImages(uris)
                                    rest
                                },
                            decorator = { innerTextField ->
                                TextFieldDefaults.DecorationBox(
                                    value = field.text.toString(),
                                    innerTextField = innerTextField,
                                    enabled = true,
                                    singleLine = false,
                                    visualTransformation = VisualTransformation.None,
                                    interactionSource = interactionSource,
                                    placeholder = { Text(placeholder) },
                                    colors = colors,
                                    contentPadding = TextFieldDefaults.contentPaddingWithoutLabel(start = 4.dp, end = 0.dp, top = 18.dp, bottom = 18.dp),
                                )
                            },
                        )
                    }
                }
            }
            Spacer(Modifier.width(6.dp))
            ActionButton(isEmpty = isEmpty, canSend = canSend, tight = tight, onSend = onSend, onDictate = onDictate, hazeState = hazeState)
        }
    }
}

/**
 * The composer's one button, 60 dp: Dictate while the box is empty, squared towards the field; Send, round and in
 * primary, once there is something to send. Its icon pops as it changes.
 */
@Composable
private fun ActionButton(isEmpty: Boolean, canSend: Boolean, tight: Dp, onSend: () -> Unit, onDictate: () -> Unit, hazeState: HazeState) {
    val colors = MaterialTheme.colorScheme
    val effects = MaterialTheme.motionScheme.defaultEffectsSpec<Color>()
    val shape = RoundedCornerShape(topStart = tight, bottomStart = tight, topEnd = ROUND, bottomEnd = ROUND)
    val enabled = isEmpty || canSend
    val container by animateColorAsState(
        when {
            isEmpty -> colors.surfaceContainerHigh.copy(alpha = GLASS_ALPHA)
            canSend -> colors.primary
            else -> colors.onSurface.copy(alpha = DISABLED_CONTAINER_ALPHA)
        },
        effects,
        label = "composer button",
    )
    val content by animateColorAsState(
        when {
            isEmpty -> colors.onSurface
            canSend -> colors.onPrimary
            else -> colors.onSurface.copy(alpha = DISABLED_CONTENT_ALPHA)
        },
        effects,
        label = "composer icon",
    )
    Surface(
        onClick = if (isEmpty) onDictate else onSend,
        enabled = enabled,
        shape = shape,
        color = container,
        contentColor = content,
        modifier = Modifier.size(FIELD_HEIGHT).frosted(hazeState, shape),
    ) {
        val motion = MaterialTheme.motionScheme
        AnimatedContent(
            targetState = isEmpty,
            transitionSpec = {
                (scaleIn(motion.defaultSpatialSpec(), initialScale = POP_SCALE) + fadeIn(motion.defaultEffectsSpec()))
                    .togetherWith(fadeOut(motion.fastEffectsSpec()))
            },
            contentAlignment = Alignment.Center,
            label = "composer button icon",
        ) { empty ->
            Box(contentAlignment = Alignment.Center) {
                if (empty) {
                    Icon(Icons.Filled.Mic, contentDescription = stringResource(R.string.action_dictate))
                } else {
                    Icon(Icons.Filled.ArrowUpward, contentDescription = stringResource(R.string.action_send))
                }
            }
        }
    }
}

/** The field's and the button's height, and their round and tight corners. */
internal val FIELD_HEIGHT = 60.dp
internal val ROUND = 30.dp
internal val TIGHT = 12.dp
private const val POP_SCALE = 0.6f
private const val DISABLED_CONTAINER_ALPHA = 0.12f
private const val DISABLED_CONTENT_ALPHA = 0.38f

@Composable
private fun AttachmentPreview(uri: String, loader: ThumbnailLoader, onRemove: () -> Unit) {
    Box {
        ImageThumbnail(
            uri = uri,
            loader = loader,
            modifier = Modifier
                .size(88.dp)
                .clip(RoundedCornerShape(16.dp)),
        )
        FilledTonalIconButton(
            onClick = onRemove,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(4.dp)
                .size(28.dp)
                .clip(CircleShape),
        ) {
            Icon(
                Icons.Filled.Close,
                contentDescription = stringResource(R.string.action_remove_image),
                modifier = Modifier.size(16.dp),
            )
        }
    }
}
