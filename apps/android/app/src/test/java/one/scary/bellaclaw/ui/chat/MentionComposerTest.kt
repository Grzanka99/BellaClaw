package one.scary.bellaclaw.ui.chat

import one.scary.bellaclaw.model.Mention
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MentionComposerTest {
    private val ola = Mention("Ola Nowak", listOf("Olka"))
    private val wika = Mention("Wika", emptyList())
    private val wiktor = Mention("Wiktor", listOf("Wiktorek"))
    private val contacts = listOf(ola, wika, wiktor)

    private fun spans(text: String) = mentionSpans(text, contacts).map { text.substring(it) }

    @Test
    fun `an @ at the start of the draft or after whitespace lists the contacts its query starts, ignoring case`() {
        assertEquals(MentionPickerState(0, contacts), mentionPickerState("@", contacts))
        assertEquals(MentionPickerState(4, listOf(wika, wiktor)), mentionPickerState("Ask @wi", contacts))
        assertEquals(MentionPickerState(4, listOf(wiktor)), mentionPickerState("Ask\n@WIKT", contacts))
        assertEquals(MentionPickerState(0, listOf(ola)), mentionPickerState("@ola n", contacts))
    }

    @Test
    fun `an alias matches too`() {
        assertEquals(MentionPickerState(0, listOf(ola)), mentionPickerState("@olk", contacts))
    }

    @Test
    fun `the last @ starting a word is the one typed`() {
        assertEquals(MentionPickerState(8, listOf(wiktor)), mentionPickerState("@Wika i @Wikto", contacts))
        assertEquals(MentionPickerState(7, listOf(wika, wiktor)), mentionPickerState("mail@x @Wi", contacts))
    }

    @Test
    fun `no match, an @ inside a word, a command or no @ offers nothing`() {
        assertNull(mentionPickerState("@Wika kup", contacts))
        assertNull(mentionPickerState("mail@wi", contacts))
        assertNull(mentionPickerState("!remind @Wi", contacts))
        assertNull(mentionPickerState("hello", contacts))
        assertNull(mentionPickerState("@", emptyList()))
    }

    @Test
    fun `a pick replaces the @query with the name and a space`() {
        val draft = "Ask @olk"
        val picker = mentionPickerState(draft, contacts)!!
        assertEquals("Ask @Ola Nowak ", pickMention(draft, picker, ola))
    }

    @Test
    fun `a pick closes the picker, and typing on offers the longer name`() {
        val shorter = Mention("Ola", emptyList())
        val both = listOf(shorter, ola)
        val picked = pickMention("@Ol", mentionPickerState("@Ol", both)!!, shorter)
        assertEquals("@Ola ", picked)
        assertNull(mentionPickerState(picked, both))
        val typedOn = mentionPickerState("@Ola N", both)
        assertEquals(MentionPickerState(0, listOf(ola)), typedOn)
        assertEquals("@Ola Nowak ", pickMention("@Ola N", typedOn!!, ola))
    }

    @Test
    fun `spans cover known names after an @ starting a word, the longest name first`() {
        assertEquals(listOf("@Ola Nowak", "@Wiktor"), spans("@Ola Nowak, ask @Wiktor"))
        assertEquals(listOf("@Wika"), spans("Tell @Wika."))
        assertEquals(listOf("@Wiktor"), spans("@Wiktor"))
    }

    @Test
    fun `spans skip unknown names, a name running on into a word, other case, an @ inside a word and commands`() {
        assertEquals(emptyList<String>(), spans("@Wikania @wika @Ola mail@Wika"))
        assertEquals(emptyList<String>(), spans("!remind @Wika"))
    }
}
