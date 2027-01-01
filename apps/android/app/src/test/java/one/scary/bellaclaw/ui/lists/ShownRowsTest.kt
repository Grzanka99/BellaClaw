package one.scary.bellaclaw.ui.lists

import one.scary.bellaclaw.model.TodoItem
import org.junit.Assert.assertEquals
import org.junit.Test

class ShownRowsTest {
    private val milk = TodoItem("i1", "Milk", false)
    private val bread = TodoItem("i2", "Bread", false)
    private val eggs = TodoItem("i3", "Eggs", false)

    private fun List<ShownRow>.described() = map { "${it.key}:${it.item.text}${if (it.isLeaving) " leaving" else ""}${if (it.isNew) " new" else ""}" }

    @Test
    fun aListShownFirstOpensNoRow() {
        assertEquals(listOf("i1:Milk", "i2:Bread"), shownRows(listOf(milk, bread)).described())
    }

    @Test
    fun aDeletedItemsRowClosesWhereItWasThenGoes() {
        val shown = nextShownRows(shownRows(listOf(milk, bread, eggs)), listOf(milk, eggs))

        assertEquals(listOf("i1:Milk", "i2:Bread leaving", "i3:Eggs"), shown.described())
        assertEquals(listOf("i1:Milk", "i3:Eggs"), shown.closed("i2").described())
    }

    @Test
    fun aRowWhoseItemComesBackOpensAgainInPlace() {
        val closing = nextShownRows(shownRows(listOf(milk, bread, eggs)), listOf(milk, eggs))

        val back = nextShownRows(closing, listOf(milk, bread, eggs))

        assertEquals(listOf("i1:Milk", "i2:Bread", "i3:Eggs"), back.described())
        assertEquals(back, back.closed("i2"))
    }

    @Test
    fun anItemAddedHereKeepsItsRowWhenTheServerSavesIt() {
        val added = nextShownRows(shownRows(listOf(milk)), listOf(milk, TodoItem("pending-1", "Bread", false)))
        assertEquals(listOf("i1:Milk", "pending-1:Bread new"), added.described())

        val saved = nextShownRows(added, listOf(milk, bread))

        assertEquals(listOf("i1:Milk", "pending-1:Bread new"), saved.described())
        assertEquals(listOf("i1:Milk", "pending-1:Bread"), saved.opened("pending-1").described())
    }

    @Test
    fun anItemTheAssistantAddsOpensAndMovedRowsKeepTheirKeys() {
        val shown = nextShownRows(shownRows(listOf(milk, bread)), listOf(bread, eggs, milk))

        assertEquals(listOf("i2:Bread", "i3:Eggs new", "i1:Milk"), shown.described())
    }
}
