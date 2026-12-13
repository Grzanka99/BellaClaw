package one.scary.bellaclaw.ui.home

import one.scary.bellaclaw.model.BELLACLAW_CHAT_ID
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.ChatIcon

/** One row of the chat list. A plain chat with no messages is not listed. */
sealed interface ChatSummary {
    val id: String

    /** The newest row is newer than what was seen with the chat open. */
    val isUnread: Boolean
}

/** [lastMessage] is the text of the chat's newest row, null while it has none. */
data class BellaClawSummary(
    override val id: String,
    override val isUnread: Boolean = false,
    val lastMessage: String? = null,
) : ChatSummary

/** A bot's card: [lastMessage] as on BellaClaw's. */
data class BotSummary(
    override val id: String,
    val name: String,
    val icon: BotIcon,
    override val isUnread: Boolean = false,
    val lastMessage: String? = null,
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
    /** Oldest first. */
    val bots: List<BotSummary> = emptyList(),
    val chats: List<PlainChatSummary> = emptyList(),
)

/**
 * How far the pinned cards have shrunk, from 0 (full) to 1 (one line), with the list scrolled [scroll] out of its
 * [maxScroll], over the first [range]. A list that cannot scroll [minScroll] leaves the cards full; one that ends
 * before the range does leaves them partly shrunk at its end.
 */
fun cardShrink(scroll: Float, maxScroll: Float, range: Float, minScroll: Float): Float {
    if (maxScroll < minScroll) {
        return 0f
    }
    return (scroll / range).coerceIn(0f, 1f)
}
