package one.scary.bellaclaw.data

import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.data.remote.ApiResult
import one.scary.bellaclaw.data.remote.EmptyBody
import one.scary.bellaclaw.data.remote.RemindersBody
import one.scary.bellaclaw.model.Reminder
import one.scary.bellaclaw.model.Session

/**
 * The account's due nagging reminders from the gateway, by first fire, held in memory for the current [session]. They
 * are read again whenever [refresh] is called: the live stream's `check` and `reminders` events. Done and snooze show
 * the reminders the server answers after them; a refused or failed one reads them again, since an update in chat
 * replaces a reminder's id. Requests go one at a time in the application [scope].
 */
class RemindersRepository(
    private val api: ApiClient,
    session: StateFlow<Session?>,
    private val scope: CoroutineScope,
) {
    private data class State(val generation: Int = 0, val reminders: List<Reminder> = emptyList())

    private val state = MutableStateFlow(State())
    private val requests = Mutex()

    init {
        scope.launch {
            session.map { it?.token }.distinctUntilChanged().collect {
                state.update { State(generation = it.generation + 1) }
            }
        }
    }

    val reminders: Flow<List<Reminder>> = state.map { it.reminders }.distinctUntilChanged()

    /** Reads the reminders again. */
    fun refresh() {
        scope.launch { requests.withLock { read() } }
    }

    /** Stops the reminder [id]: its repeats end and its done receipt goes into its chat. */
    fun done(id: Long) {
        act(id, "done")
    }

    /** Hides the reminder [id]'s card until its next fire. */
    fun snooze(id: Long) {
        act(id, "snooze")
    }

    private fun act(id: Long, action: String) {
        val generation = state.value.generation
        scope.launch {
            requests.withLock {
                val result = api.postSignedIn<EmptyBody, RemindersBody>("/api/reminders/$id/$action", EmptyBody)
                if (result is ApiResult.Success) {
                    state.update { if (it.generation == generation) it.copy(reminders = result.value.reminders()) else it }
                    return@withLock
                }
                read()
            }
        }
    }

    private suspend fun read() {
        val generation = state.value.generation
        val result = api.getSignedIn<RemindersBody>("/api/reminders")
        if (result is ApiResult.Success) {
            state.update { if (it.generation == generation) it.copy(reminders = result.value.reminders()) else it }
        }
    }

    private fun RemindersBody.reminders() = reminders.map {
        Reminder(it.id, it.conversationKey, it.title, Instant.ofEpochMilli(it.nextRunAt), Instant.ofEpochMilli(it.firstFiredAt), it.snoozed)
    }
}
