package one.scary.bellaclaw.data.remote

import kotlinx.serialization.Serializable

// Request and answer bodies of the gateway's agent routes. The app calls an agent a bot.

/** An agent's settings as the conversation list has them; [icon] by its stored name. */
@Serializable
data class AgentBody(val icon: String, val instructions: String, val description: String, val model: ModelBody)

/** POST /api/agents, answered with [ConversationCreatedBody], and PUT /api/agents/{key}: every setting of an agent. */
@Serializable
class AgentSettingsBody(
    val name: String,
    val icon: String,
    val instructions: String,
    val description: String,
    val model: ModelBody,
)

/** The answer of PUT /api/agents/{key} and of DELETE /api/conversations/{key}. */
@Serializable
data class ConversationKeyBody(val conversationKey: String)
