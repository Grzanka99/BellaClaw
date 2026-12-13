package one.scary.bellaclaw.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Where a run of the server's update is; the server names each in lower case. */
@Serializable
enum class ServerUpdateState {
    @SerialName("running") RUNNING,
    @SerialName("done") DONE,
    @SerialName("failed") FAILED,
}

/** The latest run the Update button started: its latest step's [text]. */
data class ServerUpdate(val text: String, val state: ServerUpdateState)

/** The server: whether the account [canUpdate] it, the running [commit], short, and the latest [update], null before the first. */
data class Server(val canUpdate: Boolean, val commit: String?, val update: ServerUpdate?)
