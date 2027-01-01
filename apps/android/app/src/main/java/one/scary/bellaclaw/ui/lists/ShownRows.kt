package one.scary.bellaclaw.ui.lists

import one.scary.bellaclaw.model.TodoItem

/** The id prefix of an item added in the app until the server's answer gives it one. */
internal const val UNSAVED_ID_PREFIX = "pending-"

/**
 * A row on screen. [key] stays while the row shows, even when the server gives an added item its id. [isLeaving]: its
 * item is gone and the row closes; [isNew]: it came after the list was first shown and has not finished opening.
 */
data class ShownRow(val key: String, val item: TodoItem, val isLeaving: Boolean = false, val isNew: Boolean = false)

/** The rows of a list shown first: every item, in place. */
fun shownRows(items: List<TodoItem>): List<ShownRow> = items.map { ShownRow(it.id, it) }

/**
 * The rows for [items] after [shown]: each item in its order, a row whose item is gone kept where it was, closing, and
 * a row whose item is back open again. An item the server saved takes the row of the unsaved one with its text, so it
 * does not open again.
 */
fun nextShownRows(shown: List<ShownRow>, items: List<TodoItem>): List<ShownRow> {
    val byItemId = shown.associateBy { it.item.id }
    val ids = items.mapTo(HashSet()) { it.id }
    val replaced = shown.filter { !it.isLeaving && it.item.id !in ids && it.item.id.startsWith(UNSAVED_ID_PREFIX) }.toMutableList()
    val live = items.map { item ->
        val row = byItemId[item.id]
        if (row != null) {
            row.copy(item = item, isLeaving = false)
        } else {
            val unsaved = replaced.firstOrNull { it.item.text == item.text }
            if (unsaved != null) {
                replaced.remove(unsaved)
                unsaved.copy(item = item)
            } else {
                ShownRow(item.id, item, isNew = true)
            }
        }
    }
    val result = live.toMutableList()
    val placed = live.mapTo(HashSet()) { it.key }
    shown.forEachIndexed { index, row ->
        if (row.key in placed) {
            return@forEachIndexed
        }
        // After the nearest row before it that still shows, else first.
        val before = (index - 1 downTo 0).map { shown[it].key }.firstOrNull { it in placed }
        val at = if (before == null) 0 else result.indexOfFirst { it.key == before } + 1
        result.add(at, row.copy(isLeaving = true))
        placed += row.key
    }
    return result
}

/** The row [key] has finished opening. */
fun List<ShownRow>.opened(key: String): List<ShownRow> = map { if (it.key == key) it.copy(isNew = false) else it }

/** The row [key] has closed, unless its item came back meanwhile. */
fun List<ShownRow>.closed(key: String): List<ShownRow> = filterNot { it.key == key && it.isLeaving }
