package one.scary.bellaclaw.ui.lists

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import one.scary.bellaclaw.data.FakeGateway
import one.scary.bellaclaw.data.TestServer
import one.scary.bellaclaw.data.errorAnswer
import one.scary.bellaclaw.data.listAnswer
import one.scary.bellaclaw.data.listsAnswer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** The lists screen with its real view model and repository on a mock gateway, swiped as a finger would. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
class ListsScreenTest {
    @get:Rule
    val testServer = TestServer()

    @get:Rule
    val compose = createComposeRule()

    private lateinit var gateway: FakeGateway
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** How many deletes the screen asked for. */
    private val deletes = AtomicInteger()

    @Before
    fun setUp() {
        gateway = testServer.gateway()
        gateway.lists = listsAnswer(listAnswer("l1", "Shopping", listOf("i1" to ("Milk" to false), "i2" to ("Bread" to false))))
    }

    @After
    fun tearDown() {
        scope.cancel()
    }

    /** The screen on list l1, its lists read as the stream's `check` asks. */
    private fun showScreen() {
        val store = runBlocking { testServer.signedInStore() }
        val lists = testServer.listsRepository(store, scope)
        testServer.chatRepository(store, scope, onListsChanged = lists::refresh)
        val viewModel = ListsViewModel("l1", lists, SavedStateHandle())
        compose.setContent {
            val state by viewModel.uiState.collectAsStateWithLifecycle()
            ListsScreen(
                state = state,
                onBack = {},
                events = ListsEvents(
                    onSelect = viewModel::select,
                    onToggle = viewModel::toggle,
                    onStartEdit = viewModel::startEdit,
                    onEditChange = viewModel::onEditChange,
                    onCommitEdit = viewModel::commitEdit,
                    onDelete = { item ->
                        deletes.incrementAndGet()
                        viewModel.delete(item)
                    },
                    onMove = viewModel::move,
                    onAddDraftChange = viewModel::onAddDraftChange,
                    onAdd = viewModel::add,
                    onOpenRename = viewModel::openRename,
                    onRenameChange = viewModel::onRenameChange,
                    onConfirmRename = viewModel::confirmRename,
                    onOpenDelete = viewModel::openDelete,
                    onConfirmDelete = viewModel::confirmDelete,
                    onDismissDialog = viewModel::dismissDialog,
                ),
            )
        }
        compose.waitUntilExactlyOneExists(hasText("Bread"), 5_000)
    }

    private fun swipeBread() {
        compose.onNodeWithText("Bread").performTouchInput { swipeRight() }
    }

    /** Waits until [error] shows or a second delete went out, then checks the swipe sent [expected] deletes and Bread is back in place. */
    private fun assertFailedOnce(error: String, expected: Int) {
        compose.waitUntil(5_000) { deletes.get() > expected || compose.onAllNodes(hasText(error)).fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
        assertEquals(expected, deletes.get())
        compose.onNodeWithText(error).assertIsDisplayed()
        compose.onNodeWithText("Bread").assertIsDisplayed()
    }

    @Test
    fun aSwipeTheServerRefusesSendsOneDeleteAndSaysWhy() {
        showScreen()
        gateway.listChangeFailures.put(500 to errorAnswer("Database is down"))

        swipeBread()
        assertFailedOnce("Database is down", expected = 1)
        assertEquals("""{"operations":[{"op":"delete_item","itemId":"i2"}]}""", gateway.listChanges.poll(5, TimeUnit.SECONDS).toString())

        gateway.listChangeFailures.put(500 to errorAnswer("Database is down"))
        swipeBread()
        assertFailedOnce("Database is down", expected = 2)
        assertEquals("""{"operations":[{"op":"delete_item","itemId":"i2"}]}""", gateway.listChanges.poll(5, TimeUnit.SECONDS).toString())
        assertEquals(0, gateway.listChanges.size)
    }

    @Test
    fun aSwipeWithNoConnectionSendsOneDeleteAndSaysWhy() {
        showScreen()
        testServer.server.close()
        val offline = "Can't reach the server. Check the address and your connection."

        swipeBread()
        assertFailedOnce(offline, expected = 1)

        swipeBread()
        assertFailedOnce(offline, expected = 2)
    }

    @Test
    fun aSwipeTheServerTakesDeletesTheItem() {
        showScreen()
        gateway.lists = listsAnswer(listAnswer("l1", "Shopping", listOf("i1" to ("Milk" to false))))

        swipeBread()

        compose.waitUntilDoesNotExist(hasText("Bread"), 5_000)
        assertEquals(1, deletes.get())
        assertEquals("""{"operations":[{"op":"delete_item","itemId":"i2"}]}""", gateway.listChanges.poll(5, TimeUnit.SECONDS).toString())
    }
}
