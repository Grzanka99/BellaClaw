package one.scary.bellaclaw.ui.home

import androidx.lifecycle.SavedStateHandle
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.data.ChatRepository
import one.scary.bellaclaw.data.FakeGateway
import one.scary.bellaclaw.data.FakeGateway.Companion.BELLA_KEY
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.local.SessionStore
import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.Bot
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.CreateBotResult
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.ModelChoice
import one.scary.bellaclaw.model.Session
import one.scary.bellaclaw.ui.MainDispatcherRule
import one.scary.bellaclaw.ui.chat.ChatRow
import one.scary.bellaclaw.ui.chat.ChatViewModel
import one.scary.bellaclaw.ui.collectIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class HomeViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @get:Rule
    val testServer = TestServer()

    private lateinit var gateway: FakeGateway

    @Before
    fun setUp() {
        gateway = testServer.gateway()
    }

    private fun TestScope.home(repository: ChatRepository) = HomeViewModel(repository).also { collectIn(it.uiState) }

    private suspend fun TestScope.repository(store: SessionStore? = null) =
        testServer.chatRepository(store ?: testServer.signedInStore(), backgroundScope)

    @Test
    fun `lists BellaClaw apart from the plain chats, the latest active first`() = runTest {
        gateway.addChat("plain:ada:a", "Regex")
        gateway.addChat("plain:ada:b")
        gateway.addRow("plain:ada:b", "user", "Hello")
        gateway.addRow("plain:ada:a", "assistant", "^\\d{2}-\\d{3}$")
        gateway.addRow(BELLA_KEY, "assistant", "Reminder set for 18:00.")
        val viewModel = home(repository())

        val state = viewModel.uiState.first { it.chats.size == 2 }

        assertEquals(BELLACLAW_CHAT_ID, state.bellaClaw.id)
        assertEquals(listOf("plain:ada:a", "plain:ada:b"), state.chats.map { it.id })
        assertEquals(listOf("Regex", null), state.chats.map { it.title })
    }

    @Test
    fun `lists the bots apart from the plain chats, oldest first`() = runTest {
        gateway.addChat("plain:ada:a", "Regex")
        gateway.addRow("plain:ada:a", "user", "Match a postcode")
        gateway.addBot("agent:ada:cook", "Cook", createdAt = 1)
        gateway.addBot("agent:ada:promo", "Promotion detector", createdAt = 2, icon = "sell")
        gateway.addRow("agent:ada:promo", "assistant", "Butter −40% until Sunday.")
        val viewModel = home(repository())

        val state = viewModel.uiState.first { it.bots.size == 2 && it.chats.size == 1 }

        assertEquals(listOf("Cook", "Promotion detector"), state.bots.map { it.name })
        assertEquals(listOf(BotIcon.BAKERY_DINING, BotIcon.SELL), state.bots.map { it.icon })
        assertEquals(listOf(null, "Butter −40% until Sunday."), state.bots.map { it.lastMessage })
        assertEquals(listOf(false, true), state.bots.map { it.isUnread })
        assertEquals(listOf("plain:ada:a"), state.chats.map { it.id })
    }

    @Test
    fun `a bot created, changed and deleted shows in the group as soon as each answers`() = runTest {
        val repository = repository()
        val viewModel = home(repository)
        val model = ModelChoice("openai-codex", "gpt-5", Effort.HIGH)

        val created = repository.createBot("Cook", BotIcon.BAKERY_DINING, "Plans meals.", "Cook with what is in the fridge.", model)

        val key = (created as CreateBotResult.Created).chatId
        viewModel.uiState.first { state -> state.bots.map { it.id } == listOf(key) }
        assertEquals(
            """{"name":"Cook","icon":"bakery_dining","instructions":"Cook with what is in the fridge.","description":"Plans meals.",""" +
                """"model":{"provider":"openai-codex","model":"gpt-5","effort":"high"}}""",
            checkNotNull(gateway.agentBodies.poll()).toString(),
        )

        val bot = repository.bots.first().single()
        assertEquals(Bot(key, "Cook", BotIcon.BAKERY_DINING, "Plans meals.", "Cook with what is in the fridge.", model), bot)
        assertNull(repository.changeBot(bot.copy(name = "Chef", icon = BotIcon.SCHOOL)))
        val changed = viewModel.uiState.first { it.bots.singleOrNull()?.name == "Chef" }
        assertEquals(BotIcon.SCHOOL, changed.bots.single().icon)

        assertNull(repository.deleteBot(key))
        viewModel.uiState.first { it.bots.isEmpty() }
    }

    @Test
    fun `BellaClaw's card shows its newest message`() = runTest {
        gateway.addRow(BELLA_KEY, "user", "Remind me at six")
        gateway.addRow(BELLA_KEY, "assistant", "Reminder set for 18:00.")
        val viewModel = home(repository())

        viewModel.uiState.first { it.bellaClaw.lastMessage == "Reminder set for 18:00." }
    }

    @Test
    fun `the cards shrink only when the list can scroll at least the minimum`() {
        assertEquals(0f, cardShrink(scroll = 0f, maxScroll = 500f, range = 120f, minScroll = 120f))
        assertEquals(0.5f, cardShrink(scroll = 60f, maxScroll = 500f, range = 120f, minScroll = 120f))
        assertEquals(1f, cardShrink(scroll = 300f, maxScroll = 500f, range = 120f, minScroll = 120f))
        assertEquals(0f, cardShrink(scroll = 60f, maxScroll = 100f, range = 120f, minScroll = 120f))
    }

    @Test
    fun `with many cards and a short list the shrink follows the scroll to the list's end`() {
        assertEquals(0.5f, cardShrink(scroll = 112f, maxScroll = 185f, range = 224f, minScroll = 120f))
        assertEquals(185f / 224f, cardShrink(scroll = 185f, maxScroll = 185f, range = 224f, minScroll = 120f), 0.0001f)
    }

    @Test
    fun `a chat is unread until its screen shows the newest row`() = runTest {
        gateway.addRow(BELLA_KEY, "assistant", "Reminder set for 18:00.")
        val repository = repository()
        val viewModel = home(repository)
        viewModel.uiState.first { it.bellaClaw.isUnread == true }

        val chat = ChatViewModel(BELLACLAW_CHAT_ID, repository, testServer.settingsRepository(scope = backgroundScope), testServer.listsRepository(testServer.store(), backgroundScope), testServer.researchRepository(testServer.store(), backgroundScope), testServer.remindersRepository(testServer.store(), backgroundScope), SavedStateHandle())
        collectIn(chat.uiState)
        chat.uiState.first { state -> state.rows.any { it is ChatRow.Item } }

        viewModel.uiState.first { it.bellaClaw.isUnread == false }
    }

    @Test
    fun `an empty plain chat is not listed, and is listed once it has a message`() = runTest {
        gateway.addChat("plain:ada:a")
        gateway.addChat("plain:ada:b", "Regex")
        gateway.addRow("plain:ada:b", "user", "Match a postcode")
        val repository = repository()
        val viewModel = home(repository)

        val populated = viewModel.uiState.first { state -> state.chats.any { it.id == "plain:ada:b" } }
        assertEquals(listOf("plain:ada:b"), populated.chats.map { it.id })

        val created = "plain:ada:a"
        val chat = ChatViewModel(created, repository, testServer.settingsRepository(scope = backgroundScope), testServer.listsRepository(testServer.store(), backgroundScope), testServer.researchRepository(testServer.store(), backgroundScope), testServer.remindersRepository(testServer.store(), backgroundScope), SavedStateHandle())
        collectIn(chat.uiState)
        chat.uiState.first { it.isReadyToSend }

        chat.onDraftChange("Hello")
        chat.send()

        viewModel.uiState.first { state -> state.chats.any { it.id == created } }
    }

    @Test
    fun `signing out leaves no chat behind, and signing in loads them again`() = runTest {
        gateway.addChat("plain:ada:a", "Regex")
        gateway.addRow("plain:ada:a", "user", "Match a postcode")
        gateway.addRow(BELLA_KEY, "assistant", "Reminder set for 18:00.")
        val store = testServer.signedInStore()
        val viewModel = home(repository(store))
        viewModel.uiState.first { it.chats.size == 1 }

        testServer.repository(store).signOut()

        viewModel.uiState.first { it.chats.isEmpty() }

        store.save(Session(testServer.url, "ada", "t1"))
        viewModel.uiState.first { it.chats.size == 1 }
    }
}
