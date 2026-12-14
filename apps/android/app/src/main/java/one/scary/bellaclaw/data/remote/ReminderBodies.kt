package one.scary.bellaclaw.data.remote

import kotlinx.serialization.Serializable

// Answer bodies of the gateway's reminder routes.

/** GET /api/reminders, and POST /api/reminders/{id}/done or /snooze after the action: the account's due reminders, by first fire. */
@Serializable
data class RemindersBody(val reminders: List<ReminderBody>)

/** [nextRunAt]: epoch ms. */
@Serializable
data class ReminderBody(
    val id: Long,
    val conversationKey: String,
    val title: String,
    val nextRunAt: Long,
    val snoozed: Boolean,
)
