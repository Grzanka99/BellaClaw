package one.scary.bellaclaw.ui.lists

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DragHandle
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxDefaults
import androidx.compose.material3.SwipeToDismissBoxState
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.graphics.shapes.Morph
import kotlinx.coroutines.delay
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.components.MorphShape
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

/** Rows of a list are this far apart; a row takes the gap before it along when it opens or closes. */
private val ROW_GAP = 3.dp

/** The outer corners of the rows, an inner corner, and a ticked row's pill. */
private val OUTER = 28.dp
private val INNER = 8.dp
private val PILL = 32.dp

/** A swiped row still here this long after its delete was refused. */
private const val REFUSED_AFTER_MS = 300L

/** Where the strike runs through a line of text, from its top. */
private const val STRIKE_AT = 0.55f

/**
 * A row of [ListRows]: its tick, its text (a tap edits it in place; Done or leaving the field saves it) and a handle
 * to drag it; a swipe either way deletes it. It opens when it comes and closes when its item goes, the gap before it
 * along, and reports [onOpened] and [onClosed]. [isFirst] and [isLast] round its outer corners; a ticked row is a pill,
 * green on a [finished] list. The dragged row is drawn [dragOffset] off its place, above the others.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ItemRow(
    row: ShownRow,
    hasRowBefore: Boolean,
    isFirst: Boolean,
    isLast: Boolean,
    finished: Boolean,
    edit: ItemEdit?,
    isDragged: Boolean,
    dragOffset: Float,
    events: ListsEvents,
    onDragStart: () -> Unit,
    onDrag: (Float) -> Unit,
    onDragEnd: () -> Unit,
    onOpened: () -> Unit,
    onClosed: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val shown = remember { MutableTransitionState(!row.isNew) }
    shown.targetState = !row.isLeaving
    val opened by rememberUpdatedState(onOpened)
    val closed by rememberUpdatedState(onClosed)
    LaunchedEffect(shown.isIdle, shown.currentState) {
        if (shown.isIdle && !shown.currentState) {
            closed()
        } else if (shown.isIdle && row.isNew) {
            opened()
        }
    }
    val gap by animateDpAsState(if (hasRowBefore) ROW_GAP else 0.dp, motion.defaultSpatialSpec(), label = "row gap")
    AnimatedVisibility(
        visibleState = shown,
        enter = expandVertically(motion.defaultSpatialSpec(), expandFrom = Alignment.Top) + fadeIn(motion.defaultEffectsSpec()),
        exit = shrinkVertically(motion.defaultSpatialSpec(), shrinkTowards = Alignment.Top) + fadeOut(motion.defaultEffectsSpec()),
        modifier = modifier
            .zIndex(if (isDragged) 1f else 0f)
            .graphicsLayer { translationY = dragOffset },
    ) {
        SwipeRow(row, isFirst, isLast, finished, edit, isDragged, events, onDragStart, onDrag, onDragEnd, Modifier.padding(top = gap))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SwipeRow(
    row: ShownRow,
    isFirst: Boolean,
    isLast: Boolean,
    finished: Boolean,
    edit: ItemEdit?,
    isDragged: Boolean,
    events: ListsEvents,
    onDragStart: () -> Unit,
    onDrag: (Float) -> Unit,
    onDragEnd: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val item = row.item
    val colors = MaterialTheme.colorScheme
    val done = BellaClawThemeTokens.extraColors
    val motion = MaterialTheme.motionScheme
    val positionalThreshold = SwipeToDismissBoxDefaults.positionalThreshold
    val swipe = remember { SwipeToDismissBoxState(SwipeToDismissBoxValue.Settled, positionalThreshold) }
    // The box reports a swipe again each time the closing row redraws; one delete per swipe.
    var isDeleted by remember { mutableStateOf(false) }
    // A row back after a refused delete sits in place again. A quick refusal may arrive with the delete
    // itself, so the row never shows as leaving: a swiped row still here a moment later was refused.
    LaunchedEffect(row.isLeaving, isDeleted) {
        if (!row.isLeaving && isDeleted) {
            delay(REFUSED_AFTER_MS)
            swipe.reset()
            isDeleted = false
        }
    }
    val top by animateDpAsState(cornerOf(item.done, isFirst), motion.defaultSpatialSpec(), label = "row top corners")
    val bottom by animateDpAsState(cornerOf(item.done, isLast), motion.defaultSpatialSpec(), label = "row bottom corners")
    val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
    val container by animateColorAsState(
        when {
            item.done && finished -> done.doneContainer
            item.done -> colors.surfaceContainerLow
            else -> colors.surfaceContainer
        },
        motion.defaultEffectsSpec(),
        label = "row",
    )
    val content by animateColorAsState(
        when {
            item.done && finished -> done.onDoneContainer
            item.done -> colors.onSurfaceVariant
            else -> colors.onSurface
        },
        motion.defaultEffectsSpec(),
        label = "row text",
    )
    val dragStart by rememberUpdatedState(onDragStart)
    val drag by rememberUpdatedState(onDrag)
    val dragEnd by rememberUpdatedState(onDragEnd)
    val isLive = !row.isLeaving
    SwipeToDismissBox(
        state = swipe,
        backgroundContent = {
            // A pixel inside the row, so its edges never show the red.
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.fillMaxSize().padding(1.dp).clip(shape).background(colors.errorContainer),
            ) {
                Icon(Icons.Outlined.Delete, contentDescription = null, tint = colors.onErrorContainer)
            }
        },
        gesturesEnabled = edit == null && !isDragged && isLive,
        onDismiss = {
            if (!isDeleted) {
                isDeleted = true
                events.onDelete(item)
            }
        },
        modifier = modifier.then(if (isDragged) Modifier.shadow(4.dp, shape) else Modifier),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .clip(shape)
                .background(container)
                .padding(start = 6.dp, end = 6.dp),
        ) {
            Tick(
                done = item.done,
                finished = finished,
                background = container,
                modifier = Modifier
                    .clip(CircleShape)
                    .toggleable(value = item.done, enabled = isLive, role = Role.Checkbox) { events.onToggle(item) }
                    .semantics { contentDescription = item.text }
                    .padding(8.dp),
            )
            if (edit != null) {
                EditField(edit.text, onChange = events.onEditChange, onDone = events.onCommitEdit, modifier = Modifier.weight(1f))
            } else {
                StruckText(
                    text = item.text,
                    struck = item.done,
                    color = content,
                    modifier = Modifier
                        .weight(1f)
                        .clickable(enabled = isLive) { events.onStartEdit(item) }
                        .padding(start = 6.dp, top = 12.dp, bottom = 12.dp),
                )
            }
            Icon(
                imageVector = Icons.Outlined.DragHandle,
                contentDescription = stringResource(R.string.list_reorder),
                tint = colors.outline,
                modifier = Modifier
                    .size(48.dp)
                    .pointerInput(item.id) {
                        detectDragGestures(
                            onDragStart = { dragStart() },
                            onDragEnd = { dragEnd() },
                            onDragCancel = { dragEnd() },
                            onDrag = { change, amount ->
                                change.consume()
                                drag(amount.y)
                            },
                        )
                    }
                    .padding(12.dp),
            )
        }
    }
}

private fun cornerOf(done: Boolean, isOuter: Boolean) = when {
    done -> PILL
    isOuter -> OUTER
    else -> INNER
}

/** The round mark that turns into a filled cookie with a tick, with the fast spring. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Tick(done: Boolean, finished: Boolean, background: Color, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val extra = BellaClawThemeTokens.extraColors
    val motion = MaterialTheme.motionScheme
    val morph = remember { Morph(MaterialShapes.Circle.normalized(), MaterialShapes.Cookie9Sided.normalized()) }
    val progress by animateFloatAsState(if (done) 1f else 0f, motion.fastSpatialSpec(), label = "tick")
    val fill by animateColorAsState(
        when {
            done && finished -> extra.onDoneContainer
            done -> colors.primary
            else -> colors.outline
        },
        motion.fastEffectsSpec(),
        label = "tick fill",
    )
    val mark by animateColorAsState(
        when {
            done && finished -> extra.doneContainer
            done -> colors.onPrimary
            else -> Color.Transparent
        },
        motion.fastEffectsSpec(),
        label = "tick mark",
    )
    // Unticked, the row's colour inside leaves a ring of the outline.
    val hole by animateFloatAsState(if (done) 0f else 1f, motion.fastEffectsSpec(), label = "tick ring")
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(32.dp)
            .clip(MorphShape(morph, progress))
            .background(fill)
            .drawWithContent {
                drawCircle(background.copy(alpha = hole), radius = size.minDimension / 2 - 2.5.dp.toPx())
                drawContent()
            },
    ) {
        Icon(Icons.Outlined.Check, contentDescription = null, tint = mark, modifier = Modifier.size(20.dp))
    }
}

/** [text] with a strike drawn through it from its start, line by line, while [struck]. */
@Composable
private fun StruckText(text: String, struck: Boolean, color: Color, modifier: Modifier = Modifier) {
    val reach by animateFloatAsState(if (struck) 1f else 0f, MaterialTheme.motionScheme.slowEffectsSpec(), label = "strike")
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    Text(
        text = text,
        style = ROW_TEXT,
        color = color,
        onTextLayout = { layout = it },
        modifier = modifier.drawWithContent {
            drawContent()
            val lines = layout ?: return@drawWithContent
            val widths = (0 until lines.lineCount).map { lines.getLineRight(it) - lines.getLineLeft(it) }
            var left = widths.sum() * reach
            val stroke = 2.dp.toPx()
            widths.forEachIndexed { line, width ->
                if (left <= 0f) {
                    return@drawWithContent
                }
                val y = lines.getLineTop(line) + (lines.getLineBottom(line) - lines.getLineTop(line)) * STRIKE_AT
                val start = lines.getLineLeft(line)
                drawLine(color, Offset(start, y), Offset(start + minOf(width, left), y), stroke)
                left -= width
            }
        },
    )
}

private val ROW_TEXT = TextStyle(fontSize = 17.sp, lineHeight = 24.sp)

/**
 * The field to add an item, fixed at the bottom above the keyboard, and its button. While something is typed both
 * round off and the button fills. Done or the button adds the item and keeps the field open for the next.
 */
@Composable
fun AddBar(draft: String, onDraftChange: (String) -> Unit, onAdd: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val typing = draft.isNotBlank()
    val inner by animateDpAsState(if (typing) 30.dp else 12.dp, motion.defaultSpatialSpec(), label = "add corners")
    val button by animateColorAsState(if (typing) colors.primary else colors.surfaceContainerHigh, motion.defaultEffectsSpec(), label = "add")
    val icon by animateColorAsState(if (typing) colors.onPrimary else colors.onSurface, motion.defaultEffectsSpec(), label = "add icon")
    var focused by remember { mutableStateOf(false) }
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier
            .fillMaxWidth()
            .background(Brush.verticalGradient(0f to Color.Transparent, 0.34f to colors.surface))
            .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
            .padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp),
    ) {
        val fieldShape = RoundedCornerShape(topStart = 30.dp, bottomStart = 30.dp, topEnd = inner, bottomEnd = inner)
        Box(
            contentAlignment = Alignment.CenterStart,
            modifier = Modifier
                .weight(1f)
                .height(60.dp)
                .clip(fieldShape)
                .background(colors.surfaceContainerHigh)
                .then(if (focused) Modifier.border(2.dp, colors.primary, fieldShape) else Modifier)
                .padding(horizontal = 16.dp),
        ) {
            if (draft.isEmpty()) {
                Text(stringResource(R.string.list_add), style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
            }
            ListTextField(
                value = draft,
                onChange = onDraftChange,
                onDone = onAdd,
                modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused },
            )
        }
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(60.dp)
                .clip(RoundedCornerShape(topStart = inner, bottomStart = inner, topEnd = 30.dp, bottomEnd = 30.dp))
                .background(button)
                .clickable(role = Role.Button, onClick = onAdd),
        ) {
            Icon(Icons.Outlined.Add, contentDescription = stringResource(R.string.list_add_button), tint = icon)
        }
    }
}

/** The item's text being edited, focused when it opens; leaving it saves like Done. */
@Composable
private fun EditField(text: String, onChange: (String) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    var wasFocused by remember { mutableStateOf(false) }
    ListTextField(
        value = text,
        onChange = onChange,
        onDone = onDone,
        style = ROW_TEXT,
        modifier = modifier
            .padding(start = 6.dp, top = 20.dp, bottom = 20.dp)
            .focusRequester(focus)
            .onFocusChanged { state ->
                if (wasFocused && !state.isFocused) {
                    onDone()
                }
                wasFocused = state.isFocused
            },
    )
}

@Composable
private fun ListTextField(
    value: String,
    onChange: (String) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
    style: TextStyle = MaterialTheme.typography.bodyLarge,
) {
    BasicTextField(
        value = value,
        onValueChange = onChange,
        singleLine = true,
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        modifier = modifier,
    )
}
