package one.scary.bellaclaw.ui.lists

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * Drag to reorder the rows of a lazy list on [listState], by their keys. While a row is dragged, [order] is the keys as
 * dragged so far and the row is drawn [offset] off its place; it changes places with a row once its centre
 * enters that row. On release [onMove] gets the row's new index, if it moved.
 */
@Stable
class ReorderState(private val listState: LazyListState, private val onMove: (key: String, toIndex: Int) -> Unit) {
    var order by mutableStateOf(emptyList<String>())
        private set
    var draggedKey by mutableStateOf<String?>(null)
        private set
    var offset by mutableFloatStateOf(0f)
        private set
    private var startIndex = -1

    fun start(key: String, keys: List<String>) {
        order = keys
        draggedKey = key
        offset = 0f
        startIndex = keys.indexOf(key)
    }

    fun drag(dy: Float) {
        val key = draggedKey ?: return
        offset += dy
        val visible = listState.layoutInfo.visibleItemsInfo
        val current = visible.firstOrNull { it.key == key } ?: return
        val center = (current.offset + offset + current.size / 2).toInt()
        val target = visible.firstOrNull { info ->
            info.key != key && info.key in order && center in info.offset until info.offset + info.size
        } ?: return
        val from = order.indexOf(key)
        val to = order.indexOf(target.key)
        order = order.toMutableList().apply { add(to, removeAt(from)) }
        offset += current.offset - target.offset
    }

    fun end() {
        val key = draggedKey ?: return
        val index = order.indexOf(key)
        draggedKey = null
        offset = 0f
        if (index != startIndex) {
            onMove(key, index)
        }
    }
}
