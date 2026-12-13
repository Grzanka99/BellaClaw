package one.scary.bellaclaw.data

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.model.ServerUpdateState
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class ServerRepositoryTest {
    @get:Rule
    val testServer = TestServer()

    @Test
    fun theStreamHasTheServerReadAgain() = runTest {
        val gateway = testServer.gateway()
        val store = testServer.signedInStore()
        val server = testServer.serverRepository(store, backgroundScope)
        val chats = testServer.chatRepository(store, backgroundScope, onServerChanged = server::refresh)
        server.refresh()
        server.server.first { it != null }
        chats.isStreamOpen.first { it }

        testServer.route("GET", "/api/server", 200, serverAnswer(text = "Updated to abc1234.", state = "done"))
        gateway.push("server", "{}")

        val update = checkNotNull(server.server.first { it?.update != null }?.update)
        assertEquals("Updated to abc1234.", update.text)
        assertEquals(ServerUpdateState.DONE, update.state)
    }

    @Test
    fun aReconnectsCheckHasTheServerReadAgain() = runTest {
        testServer.gateway()
        val store = testServer.signedInStore()
        val server = testServer.serverRepository(store, backgroundScope)
        testServer.route("GET", "/api/server", 200, serverAnswer(text = "Updated to abc1234.", state = "done"))

        testServer.chatRepository(store, backgroundScope, onServerChanged = server::refresh)

        val update = checkNotNull(server.server.first { it?.update != null }?.update)
        assertEquals("Updated to abc1234.", update.text)
        assertEquals(ServerUpdateState.DONE, update.state)
    }
}
