package one.scary.bellaclaw.model

import java.time.Instant

/**
 * A fact BellaClaw remembers about the account. [isEssential]: the assistant keeps it in mind in every turn, else it
 * recalls it when a message is about it. [x], [y], [z]: its place in the cloud, centred on the origin.
 */
data class Fact(
    val id: Long,
    val text: String,
    val learnedAt: Instant,
    val isEssential: Boolean,
    val x: Float,
    val y: Float,
    val z: Float,
)

/** Two related facts, by id. */
data class FactLink(val source: Long, val target: Long)

/** The account's facts and the links between them. */
data class FactCloud(val facts: List<Fact>, val links: List<FactLink>)
