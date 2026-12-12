package one.scary.bellaclaw.model

/**
 * A new message, as a push brings it: the row [messageId] of conversation [conversationKey]. [kind] is the
 * conversation's kind as the list names it (`bella`, `plain` or `agent`); [title] its title as the list has it, a
 * bot's name or a plain chat's title, null while there is none. [text] is the row's text, cut short when the whole
 * push would be over the server's push size limit.
 */
data class AppPush(
    val conversationKey: String,
    val kind: String,
    val title: String?,
    val messageId: Long,
    val text: String,
)

/**
 * What a notification of conversation [conversationKey] shows: the chat [chatId] it opens, the bot's name or the
 * plain chat's [title] (null for the BellaClaw chat and an untitled chat), and the message's [text].
 * [isAssistant]: an assistant answers in the chat, BellaClaw or a bot.
 */
data class ChatNotification(
    val conversationKey: String,
    val chatId: String,
    val title: String?,
    val text: String,
    val isAssistant: Boolean,
)
