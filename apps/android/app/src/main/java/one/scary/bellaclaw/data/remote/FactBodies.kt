package one.scary.bellaclaw.data.remote

import kotlinx.serialization.Serializable

// Answer bodies of the gateway's fact routes.

/** GET /api/facts: the account's facts and their links. */
@Serializable
data class FactsBody(val nodes: List<FactNodeBody>, val links: List<FactLinkBody>)

/** [createdAt]: epoch ms. */
@Serializable
data class FactNodeBody(
    val id: Long,
    val text: String,
    val createdAt: Long,
    val essential: Boolean,
    val x: Float,
    val y: Float,
    val z: Float,
)

@Serializable
data class FactLinkBody(val source: Long, val target: Long)

/** DELETE /api/facts/{factId}: the fact is forgotten. */
@Serializable
data class FactForgottenBody(val factId: Long)
