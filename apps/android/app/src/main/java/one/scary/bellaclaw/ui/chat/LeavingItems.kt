package one.scary.bellaclaw.ui.chat

import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember

/** An item on screen: its [value], last as given, and whether it shows, so one that went can leave by its own motion. */
class LeavingItem<T>(val key: Any, var value: T, val visible: MutableTransitionState<Boolean>) {
    /** Whether it is among the items given, not leaving. */
    var isPresent: Boolean = true
        internal set
}

/**
 * [items] and, where they were, the ones that went and have not finished leaving, in order. Each item given targets
 * [shown] (by its index), and one that went targets hidden, keeping its last value. An item that comes starts hidden,
 * unless it was there at the first composition. The caller animates each by its [LeavingItem.visible].
 */
@Composable
fun <T> rememberLeavingItems(items: List<T>, key: (T) -> Any, shown: (Int, T) -> Boolean = { _, _ -> true }): List<LeavingItem<T>> {
    val held = remember { LeavingItems<T>() }
    return held.update(items, key, shown)
}

private class LeavingItems<T> {
    private var entries: List<LeavingItem<T>> = emptyList()
    private var isFirst = true

    fun update(items: List<T>, key: (T) -> Any, shown: (Int, T) -> Boolean): List<LeavingItem<T>> {
        val byKey = entries.associateBy { it.key }
        val keys = items.map(key).toSet()
        val fresh = items.mapIndexed { index, item ->
            val target = shown(index, item)
            val found = byKey[key(item)]
            if (found != null) {
                found.value = item
                found.isPresent = true
                found.visible.targetState = target
                found
            } else {
                LeavingItem(key(item), item, MutableTransitionState(isFirst && target)).also { it.visible.targetState = target }
            }
        }
        val merged = ArrayList<LeavingItem<T>>(entries.size + fresh.size)
        var next = 0
        entries.forEach { old ->
            if (old.key in keys) {
                // The items given up to this one, in their order.
                while (next < fresh.size && merged.none { it.key == old.key }) {
                    merged += fresh[next++]
                }
            } else if (old.visible.currentState || old.visible.targetState) {
                old.isPresent = false
                old.visible.targetState = false
                merged += old
            }
        }
        while (next < fresh.size) {
            merged += fresh[next++]
        }
        isFirst = false
        entries = merged
        return merged
    }
}
