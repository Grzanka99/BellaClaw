package one.scary.bellaclaw.ui.home

import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.ChatIcon

/** One row of the chat list. A plain chat with no messages is not listed. */
sealed interface ChatSummary {
    val id: String

    /** The newest row is newer than what was seen with the chat open. */
    val isUnread: Boolean
}

data class BellaClawSummary(
    override val id: String,
    override val isUnread: Boolean = false,
) : ChatSummary

/** [title] is null for a new chat. */
data class PlainChatSummary(
    override val id: String,
    val title: String?,
    val icon: ChatIcon,
    override val isUnread: Boolean = false,
) : ChatSummary

data class HomeUiState(
    val bellaClaw: BellaClawSummary = BellaClawSummary(BELLACLAW_CHAT_ID),
    val chats: List<PlainChatSummary> = emptyList(),
)
