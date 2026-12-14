package one.scary.bellaclaw.ui.chat

import androidx.lifecycle.SavedStateHandle
import kotlin.time.Duration
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.data.FakeGateway
import one.scary.bellaclaw.data.FakeGateway.Companion.BELLA_KEY
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.reminderAnswer
import one.scary.bellaclaw.data.remindersAnswer
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.SendState
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

class ChatRemindersTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val testServer = TestServer()

    private lateinit var gateway: FakeGateway

    @Before
    fun setUp() {
        gateway = testServer.gateway()
    }

    private suspend fun TestScope.viewModel(): ChatViewModel {
        val store = testServer.signedInStore()
        val reminders = testServer.remindersRepository(store, backgroundScope)
        val chats = testServer.chatRepository(store, backgroundScope, onRemindersChanged = reminders::refresh)
        val viewModel = ChatViewModel(
            BELLACLAW_CHAT_ID,
            chats,
            testServer.settingsRepository(scope = backgroundScope),
            testServer.listsRepository(store, backgroundScope),
            testServer.researchRepository(store, backgroundScope),
            reminders,
            SavedStateHandle(),
            ZoneOffset.UTC,
            Duration.INFINITE,
        )
        collectIn(viewModel.uiState)
        return viewModel
    }

    @Test
    fun theCardShowsTheChatsDueRemindersByFirstFire() = runTest {
        gateway.addBot("agent:ada:kuk", "Kuk", FakeGateway.CREATED_AT)
        gateway.reminders = remindersAnswer(
            reminderAnswer(1, "Confirm your interview"),
            reminderAnswer(2, "Water the plants", conversationKey = "agent:ada:kuk"),
            reminderAnswer(3, "Pay the electricity bill", snoozed = true),
            reminderAnswer(4, "Return the library books"),
        )
        val viewModel = viewModel()

        val state = viewModel.uiState.first { it.reminders.isNotEmpty() }

        assertEquals(listOf("Confirm your interview", "Return the library books"), state.reminders.map { it.title })
    }

    @Test
    fun aSnoozedReminderIsARowAtTheEndOfTheChat() = runTest {
        gateway.addRow(BELLA_KEY, "assistant", "Reply to the interview email by noon.")
        gateway.reminders = remindersAnswer(
            reminderAnswer(1, "Confirm your interview", snoozed = true, nextRunAt = FakeGateway.CREATED_AT + 3_600_000),
        )
        val viewModel = viewModel()

        val state = viewModel.uiState.first { it.rows.firstOrNull() is ChatRow.Snoozed }

        val row = state.rows.first() as ChatRow.Snoozed
        assertEquals("Confirm your interview", row.reminder.title)
        assertEquals(Instant.ofEpochMilli(FakeGateway.CREATED_AT + 3_600_000), row.reminder.nextRunAt)
        assertEquals(emptyList<Any>(), state.reminders)
    }

    @Test
    fun anActionOnAReminderNoLongerDueReadsThemAgain() = runTest {
        gateway.reminders = remindersAnswer(reminderAnswer(1, "Confirm your interview"))
        val viewModel = viewModel()
        viewModel.uiState.first { it.reminders.isNotEmpty() }
        gateway.goneReminders.add(1)
        gateway.reminders = remindersAnswer(reminderAnswer(5, "Confirm your interview by noon"))

        viewModel.snoozeReminder(1)

        assertEquals(listOf(5L), viewModel.uiState.first { it.reminders.firstOrNull()?.id == 5L }.reminders.map { it.id })
        assertEquals("/api/reminders/1/snooze", gateway.reminderActions.take())
    }

    @Test
    fun theStreamHasTheRemindersReadAgain() = runTest {
        gateway.reminders = remindersAnswer(reminderAnswer(1, "Confirm your interview"))
        val viewModel = viewModel()
        viewModel.uiState.first { it.reminders.isNotEmpty() }

        gateway.reminders = remindersAnswer(reminderAnswer(1, "Confirm your interview"), reminderAnswer(2, "Pay the electricity bill"))
        gateway.push("reminders", "{}")

        assertEquals(2, viewModel.uiState.first { it.reminders.size == 2 }.reminders.size)
    }

    @Test
    fun theStackStaysOpenAfterAnActionAndClosesWithOneLeft() = runTest {
        gateway.reminders = remindersAnswer(
            reminderAnswer(1, "Confirm your interview"),
            reminderAnswer(2, "Pay the electricity bill"),
            reminderAnswer(3, "Return the library books"),
        )
        val viewModel = viewModel()
        viewModel.uiState.first { it.reminders.size == 3 }

        viewModel.toggleReminders()
        assertTrue(viewModel.uiState.first { it.isRemindersOpen }.isRemindersOpen)

        gateway.reminders = remindersAnswer(reminderAnswer(1, "Confirm your interview"), reminderAnswer(3, "Return the library books"))
        viewModel.snoozeReminder(2)
        assertTrue(viewModel.uiState.first { it.reminders.size == 2 }.isRemindersOpen)

        gateway.reminders = remindersAnswer(reminderAnswer(3, "Return the library books"))
        viewModel.markReminderDone(1)
        assertFalse(viewModel.uiState.first { it.reminders.size == 1 }.isRemindersOpen)
        assertEquals(listOf("/api/reminders/2/snooze", "/api/reminders/1/done"), List(2) { gateway.reminderActions.take() })

        gateway.reminders = remindersAnswer(
            reminderAnswer(3, "Return the library books"),
            reminderAnswer(4, "Water the plants"),
            reminderAnswer(5, "Call the dentist"),
        )
        gateway.push("reminders", "{}")
        assertFalse(viewModel.uiState.first { it.reminders.size == 3 }.isRemindersOpen)
    }

    @Test
    fun aSendIsFollowedPastASnoozedRow() = runTest {
        gateway.reminders = remindersAnswer(reminderAnswer(1, "Confirm your interview", snoozed = true))
        val viewModel = viewModel()
        viewModel.uiState.first { it.rows.firstOrNull() is ChatRow.Snoozed && it.isStreamOpen }

        viewModel.onDraftChange("Replied to the email")
        viewModel.send()

        val state = viewModel.uiState.first { state -> state.rows.any { it is ChatRow.Item && it.message.sendState == SendState.PENDING } }
        assertTrue(state.rows.first() is ChatRow.Snoozed)
        assertEquals(state.rows.filterIsInstance<ChatRow.Item>().first().key, pendingSendKey(state.rows))
    }

    @Test
    fun aDoneReceiptRowCarriesItsTitle() = runTest {
        gateway.addRow(BELLA_KEY, "assistant", "Confirm your interview · done", reminderDone = """{"title":"Confirm your interview"}""")
        val viewModel = viewModel()

        val row = viewModel.uiState.first { it.rows.any { row -> row is ChatRow.Item } }.rows.filterIsInstance<ChatRow.Item>().single()

        assertEquals("Confirm your interview", row.message.doneReminder)
    }
}
