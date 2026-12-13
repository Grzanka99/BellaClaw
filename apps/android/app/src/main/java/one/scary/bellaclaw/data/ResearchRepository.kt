package one.scary.bellaclaw.data

import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import one.scary.bellaclaw.data.local.ChatStore
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.data.remote.ApiResult
import one.scary.bellaclaw.data.remote.EmptyBody
import one.scary.bellaclaw.data.remote.ResearchBody
import one.scary.bellaclaw.model.Research
import one.scary.bellaclaw.model.ResearchRun
import one.scary.bellaclaw.model.ResearchState
import one.scary.bellaclaw.model.ResearchStep
import one.scary.bellaclaw.model.Session

/**
 * BellaClaw's chat's latest research run from the gateway, held in memory for the current [session]. It is read by
 * [bellaKey], the Bella conversation's key, once the conversation list names it, and again whenever [refresh] is
 * called: the live stream's `check` and BellaClaw's `research` events; and, while a completed run has no answer yet,
 * on a change of BellaClaw's conversation ([refreshMissingAnswer]). Reads and the cancel go one request at
 * a time in the application [scope]. A Done pill dismissed is remembered through [chatStore], on this phone only.
 */
class ResearchRepository(
    private val api: ApiClient,
    session: StateFlow<Session?>,
    bellaKey: Flow<String?>,
    private val chatStore: ChatStore,
    private val scope: CoroutineScope,
) {
    /** [run]: the run last read; [cancelling]: the run Cancel was tapped on, until it ends or the cancel fails. */
    private data class State(
        val generation: Int = 0,
        val run: ResearchRun? = null,
        val cancelling: String? = null,
    )

    private val state = MutableStateFlow(State())
    private val requests = Mutex()
    private val bellaKey = bellaKey.stateIn(scope, SharingStarted.Eagerly, null)

    init {
        scope.launch {
            session.map { it?.token }.distinctUntilChanged().collect {
                state.update { State(generation = it.generation + 1) }
            }
        }
        scope.launch { this@ResearchRepository.bellaKey.filterNotNull().collect { refresh() } }
    }

    val research: Flow<Research> = combine(state, chatStore.chats.map { it.dismissedResearch }.distinctUntilChanged()) { current, dismissed ->
        val run = current.run
        Research(
            run = run,
            isCancelling = run != null && run.id == current.cancelling && run.state == ResearchState.RUNNING,
            isDismissed = run != null && run.id == dismissed,
        )
    }.distinctUntilChanged()

    /** Reads the run again. */
    fun refresh() {
        scope.launch { requests.withLock { read() } }
    }

    /**
     * Reads the run again if it completed without its answer: the answer's row is written after the run ends, and
     * BellaClaw's conversation changes then. Checked after a read on its way, which may bring the completion.
     */
    fun refreshMissingAnswer() {
        scope.launch {
            requests.withLock {
                val run = state.value.run
                if (run != null && run.state == ResearchState.COMPLETED && run.answerMessageId == null) {
                    read()
                }
            }
        }
    }

    /** Asks the server to cancel the running run; a refusal or failure reads it again. */
    fun cancel() {
        val run = state.value.run ?: return
        val key = bellaKey.value ?: return
        val generation = state.value.generation
        state.update { it.copy(cancelling = run.id) }
        scope.launch {
            requests.withLock {
                val result = api.postSignedIn<EmptyBody, ResearchBody>("/api/conversations/$key/research/cancel", EmptyBody)
                if (result is ApiResult.Success) {
                    state.update { if (it.generation == generation) it.copy(run = result.value.run()) else it }
                    return@withLock
                }
                state.update { if (it.generation == generation) it.copy(cancelling = null) else it }
                read()
            }
        }
    }

    /** Hides the Done pill of the run [runId] on this phone. */
    fun dismiss(runId: String) {
        scope.launch { chatStore.dismissResearch(runId) }
    }

    private suspend fun read() {
        val generation = state.value.generation
        val key = bellaKey.value ?: return
        val result = api.getSignedIn<ResearchBody>("/api/conversations/$key/research")
        if (result is ApiResult.Success) {
            state.update { if (it.generation == generation) it.copy(run = result.value.run()) else it }
        }
    }

    private fun ResearchBody.run(): ResearchRun? = run?.let { run ->
        ResearchRun(
            run.id,
            run.topic,
            run.state,
            Instant.ofEpochMilli(run.startedAt),
            run.endedAt?.let(Instant::ofEpochMilli),
            run.answerMessageId,
            run.steps.map { ResearchStep(it.stepId, it.tool, it.detail, it.result, it.state, Instant.ofEpochMilli(it.startedAt), it.durationMs) },
        )
    }
}
