package one.scary.bellaclaw.model

import java.time.Instant

/**
 * A due nagging reminder: fired at [firstFiredAt] and firing again every interval until marked done. It delivers
 * to the chat [conversationKey]; [isSnoozed] hides its card until its next fire, at [nextRunAt].
 */
data class Reminder(
    val id: Long,
    val conversationKey: String,
    val title: String,
    val nextRunAt: Instant,
    val firstFiredAt: Instant,
    val isSnoozed: Boolean,
)
