package one.scary.bellaclaw.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.data.remote.ApiResult
import one.scary.bellaclaw.data.remote.EmptyBody
import one.scary.bellaclaw.data.remote.ServerBody
import one.scary.bellaclaw.model.Server
import one.scary.bellaclaw.model.ServerUpdate
import one.scary.bellaclaw.model.Session

/**
 * The server's commit and its update from the gateway, held in memory for the current [session]; null until read and
 * unless the account may update the server. It
 * is read again whenever [refresh] is called: Settings opening and the live stream's `server` events. Reads and the
 * start go one request at a time in the application [scope]; a failed one keeps what was read before.
 */
class ServerRepository(
    private val api: ApiClient,
    session: StateFlow<Session?>,
    private val scope: CoroutineScope,
) {
    private val state = MutableStateFlow<Server?>(null)
    private val requests = Mutex()

    val server: StateFlow<Server?> = state

    init {
        scope.launch {
            session.map { it?.token }.distinctUntilChanged().collect { state.value = null }
        }
    }

    /** Reads the server again. */
    fun refresh() {
        scope.launch { requests.withLock { keep(api.getSignedIn<ServerBody>("/api/server")) } }
    }

    /** Starts the server's update and keeps the run the server answers. */
    fun update() {
        scope.launch { requests.withLock { keep(api.postSignedIn<EmptyBody, ServerBody>("/api/server/update", EmptyBody)) } }
    }

    private fun keep(result: ApiResult<ServerBody>) {
        if (result is ApiResult.Success) {
            val body = result.value
            if (body.canUpdate && body.commit != null) {
                state.value = Server(body.commit, body.update?.let { ServerUpdate(it.text, it.state) })
            } else {
                state.value = null
            }
        }
    }
}
