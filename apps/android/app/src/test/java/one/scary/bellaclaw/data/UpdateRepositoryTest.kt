package one.scary.bellaclaw.data

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import one.scary.bellaclaw.model.AppUpdate
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class UpdateRepositoryTest {
    @get:Rule
    val testServer = TestServer()

    /** The running app is version 0.1.57. */
    private fun TestScope.repository() =
        UpdateRepository(currentVersionCode = 57, backgroundScope, installApk = { _, _ -> }, baseUrl = testServer.url)

    @Test
    fun aNewerReleaseIsAvailable() = runTest {
        testServer.route("GET", "/version.json", 200, """{"versionCode":60,"versionName":"0.1.60","commit":"abc"}""")
        val repository = repository()

        repository.check()

        assertEquals(AppUpdate.Available("0.1.60"), repository.update.first { it != AppUpdate.Checking })
    }

    @Test
    fun theSameVersionIsUpToDate() = runTest {
        testServer.route("GET", "/version.json", 200, """{"versionCode":57,"versionName":"0.1.57","commit":"abc"}""")
        val repository = repository()

        repository.check()

        assertEquals(AppUpdate.UpToDate, repository.update.first { it != AppUpdate.Checking })
    }

    @Test
    fun anUnreadableAnswerFails() = runTest {
        testServer.route("GET", "/version.json", 200, "<html>not found</html>")
        val repository = repository()

        repository.check()

        assertEquals(AppUpdate.Failed, repository.update.first { it != AppUpdate.Checking })
    }
}
