package one.scary.bellaclaw.ui.lists

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import java.time.Instant
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.TodoItem
import one.scary.bellaclaw.model.TodoList
import one.scary.bellaclaw.model.UNSAVED_ID_PREFIX
import one.scary.bellaclaw.ui.components.InnerScreenHead
import one.scary.bellaclaw.ui.components.SegmentedChoice
import one.scary.bellaclaw.ui.theme.BellaClawTheme

/** Whether the last change of the rows' keys moved some of them, not only added or dropped some. */
private class RowMoves {
    private var keys = emptyList<String>()
    private var moved = false

    fun changed(now: List<String>): Boolean {
        if (now != keys) {
            val kept = now.filter { it in keys }
            moved = kept != keys.filter { it in now }
            keys = now
        }
        return moved
    }
}

/** The events of the lists screen. */
class ListsEvents(
    val onSelect: (String) -> Unit,
    val onToggle: (TodoItem) -> Unit,
    val onStartEdit: (TodoItem) -> Unit,
    val onEditChange: (String) -> Unit,
    val onCommitEdit: () -> Unit,
    val onDelete: (TodoItem) -> Unit,
    val onMove: (itemId: String, toIndex: Int) -> Unit,
    val onAddDraftChange: (String) -> Unit,
    val onAdd: () -> Unit,
    val onOpenRename: () -> Unit,
    val onRenameChange: (String) -> Unit,
    val onConfirmRename: () -> Unit,
    val onOpenDelete: () -> Unit,
    val onConfirmDelete: () -> Unit,
    val onDismissDialog: () -> Unit,
)

/**
 * One list on its own screen: the lists to pick from when there are more, its name and count, a segment per item, its
 * rows, and the field to add one fixed at the bottom. The rows scroll under the add bar's fade.
 */
@Composable
fun ListsScreen(state: ListsUiState, onBack: () -> Unit, events: ListsEvents, modifier: Modifier = Modifier) {
    val list = state.list
    Scaffold(
        modifier = modifier,
        topBar = { InnerScreenHead(onBack, actions = { if (list != null) ListMenu(events) }) },
    ) { padding ->
        if (list == null) {
            return@Scaffold
        }
        val motion = MaterialTheme.motionScheme
        var addBarHeight by remember { mutableIntStateOf(0) }
        Box(modifier = Modifier.padding(top = padding.calculateTopPadding()).fillMaxSize()) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (state.lists.size > 1) {
                    SegmentedChoice(
                        options = state.lists.map { it.id },
                        selected = list.id,
                        name = stringResource(R.string.list_lists),
                        label = { id -> state.lists.firstOrNull { it.id == id }?.name.orEmpty() },
                        onSelect = events.onSelect,
                        modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 18.dp),
                    )
                }
                AnimatedContent(
                    targetState = list.id,
                    transitionSpec = { fadeIn(motion.defaultEffectsSpec()) togetherWith fadeOut(motion.defaultEffectsSpec()) },
                    label = "list",
                ) { listId ->
                    val shown = state.lists.firstOrNull { it.id == listId } ?: return@AnimatedContent
                    ListBody(shown, state, events, bottom = addBarHeight)
                }
            }
            AddBar(
                draft = state.addDraft,
                onDraftChange = events.onAddDraftChange,
                onAdd = events.onAdd,
                modifier = Modifier.align(Alignment.BottomCenter).onSizeChanged { addBarHeight = it.height },
            )
        }
    }
    when (state.dialog) {
        ListDialog.RENAME -> AlertDialog(
            onDismissRequest = events.onDismissDialog,
            title = { Text(stringResource(R.string.list_rename)) },
            text = {
                OutlinedTextField(
                    value = state.renameDraft,
                    onValueChange = events.onRenameChange,
                    label = { Text(stringResource(R.string.list_name)) },
                    singleLine = true,
                )
            },
            confirmButton = {
                TextButton(onClick = events.onConfirmRename, enabled = state.renameDraft.isNotBlank()) {
                    Text(stringResource(R.string.action_save))
                }
            },
            dismissButton = { TextButton(onClick = events.onDismissDialog) { Text(stringResource(R.string.action_cancel)) } },
        )
        ListDialog.DELETE -> AlertDialog(
            onDismissRequest = events.onDismissDialog,
            title = { Text(stringResource(R.string.list_delete_title, list?.name.orEmpty())) },
            text = { Text(stringResource(R.string.list_delete_text)) },
            confirmButton = { TextButton(onClick = events.onConfirmDelete) { Text(stringResource(R.string.list_delete)) } },
            dismissButton = { TextButton(onClick = events.onDismissDialog) { Text(stringResource(R.string.action_cancel)) } },
        )
        null -> Unit
    }
}

@Composable
private fun ListMenu(events: ListsEvents) {
    var isOpen by rememberSaveable { mutableStateOf(false) }
    Box {
        IconButton(onClick = { isOpen = true }) {
            Icon(Icons.Outlined.MoreVert, contentDescription = stringResource(R.string.list_actions))
        }
        DropdownMenu(expanded = isOpen, onDismissRequest = { isOpen = false }) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.list_rename)) },
                onClick = {
                    isOpen = false
                    events.onOpenRename()
                },
            )
            DropdownMenuItem(
                text = { Text(stringResource(R.string.list_delete)) },
                onClick = {
                    isOpen = false
                    events.onOpenDelete()
                },
            )
        }
    }
}

/**
 * The list's top and its rows, [bottom] pixels of room under them for the field to add one, which rises with the
 * keyboard. Rows that come, go or move slide, and their neighbours follow; the row being edited keeps clear of that field.
 */
@Composable
private fun ListBody(list: TodoList, state: ListsUiState, events: ListsEvents, bottom: Int) {
    val listState = rememberLazyListState()
    val onMove by rememberUpdatedState(events.onMove)
    var rows by remember { mutableStateOf(shownRows(list.items)) }
    val shown = remember(rows, list.items) { nextShownRows(rows, list.items) }
    SideEffect { rows = shown }
    val reorder = remember(listState) {
        ReorderState(listState) { key, index -> rows.firstOrNull { it.key == key }?.let { onMove(it.item.id, index) } }
    }
    val ordered = if (reorder.draggedKey != null) reorder.order.mapNotNull { key -> shown.firstOrNull { it.key == key } } else shown
    val live = ordered.filter { !it.isLeaving }
    val spring = MaterialTheme.motionScheme.defaultSpatialSpec<IntOffset>()
    // Rows slide to new places only when the order changed: a row opening or closing moves its neighbours itself.
    val moves = remember { RowMoves() }
    val placement = if (moves.changed(live.map { it.key })) spring else null
    // The list follows an item added here, which has no server id yet.
    val added = live.lastOrNull()?.takeIf { it.isNew && it.item.id.startsWith(UNSAVED_ID_PREFIX) }?.key
    LaunchedEffect(added) {
        if (added != null) {
            listState.animateScrollToItem(listState.layoutInfo.totalItemsCount - 1)
        }
    }
    val editedKey = state.editing?.let { edit -> shown.firstOrNull { it.item.id == edit.itemId }?.key }
    LaunchedEffect(editedKey, bottom) {
        val edited = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.key == editedKey } ?: return@LaunchedEffect
        val hidden = edited.offset + edited.size - (listState.layoutInfo.viewportEndOffset - bottom)
        if (hidden > 0) {
            listState.scrollBy(hidden.toFloat())
        }
    }
    LazyColumn(
        state = listState,
        contentPadding = PaddingValues(bottom = with(LocalDensity.current) { bottom.toDp() }),
        modifier = Modifier.fillMaxSize(),
    ) {
        item(key = "hero") {
            ListHero(list, shown, error = state.error)
        }
        itemsIndexed(ordered, key = { _, row -> row.key }) { index, row ->
            val isDragged = reorder.draggedKey == row.key
            ItemRow(
                row = row,
                hasRowBefore = ordered.subList(0, index).any { !it.isLeaving },
                isFirst = live.firstOrNull() == row,
                isLast = live.lastOrNull() == row,
                finished = list.isFinished,
                edit = state.editing?.takeIf { it.itemId == row.item.id },
                isDragged = isDragged,
                dragOffset = if (isDragged) reorder.offset else 0f,
                events = events,
                onDragStart = { reorder.start(row.key, live.map { it.key }) },
                onDrag = reorder::drag,
                onDragEnd = reorder::end,
                onOpened = { rows = rows.opened(row.key) },
                onClosed = { rows = rows.closed(row.key) },
                modifier = Modifier.padding(horizontal = 12.dp).then(
                    if (isDragged) Modifier else Modifier.animateItem(fadeInSpec = null, fadeOutSpec = null, placementSpec = placement),
                ),
            )
        }
    }
}

private val noEvents = ListsEvents({}, {}, {}, {}, {}, {}, { _, _ -> }, {}, {}, {}, {}, {}, {}, {}, {})

@Preview
@Composable
private fun ListsScreenPreview() {
    val now = Instant.now()
    val shopping = TodoList(
        "l1",
        "Shopping",
        now.plusSeconds(3_600),
        now,
        listOf(
            TodoItem("1", "Milk", true),
            TodoItem("2", "Bread", true),
            TodoItem("3", "Butter", false),
            TodoItem("4", "Coffee", false),
        ),
    )
    val packing = TodoList("l2", "Packing", null, now, listOf(TodoItem("5", "Charger", true), TodoItem("6", "Passport", false)))
    BellaClawTheme {
        ListsScreen(state = ListsUiState(lists = listOf(shopping, packing), list = shopping), onBack = {}, events = noEvents)
    }
}
