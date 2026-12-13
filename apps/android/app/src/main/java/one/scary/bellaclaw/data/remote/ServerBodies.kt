package one.scary.bellaclaw.data.remote

import kotlinx.serialization.Serializable
import one.scary.bellaclaw.model.ServerUpdateState

// Answer bodies of the gateway's server routes.

/** GET /api/server, and POST /api/server/update after the start. Without [canUpdate] the rest is absent. */
@Serializable
data class ServerBody(val canUpdate: Boolean, val commit: String? = null, val update: ServerUpdateBody? = null)

/** The latest run the Update button started: its latest step's [text]. */
@Serializable
data class ServerUpdateBody(val text: String, val state: ServerUpdateState)
