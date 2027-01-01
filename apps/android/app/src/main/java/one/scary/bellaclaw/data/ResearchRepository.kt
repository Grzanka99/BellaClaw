package one.scary.bellaclaw.data

import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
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
 * The latest research run of each chat with research, BellaClaw's and each bot's, from the gateway, by conversation
 * key, held in memory for the current [session]. A chat's run is read once [researchKeys] names its key, and again
 * whenever [refresh] is called: the live stream's `check` and its chat's `research` events; and, while a completed run
 * has no answer yet, on a change of its conversation ([refreshMissingAnswer]). Reads and cancels go one request at
 * a time in the application [scope]. A Answer tile dismissed is remembered through [chatStore], on this phone only.
 */
class ResearchRepository(
    private val api: ApiClient,
    session: StateFlow<Session?>,
    researchKeys: Flow<Set<String>>,
    private val chatStore: ChatStore,
    private val scope: CoroutineScope,
) {
    /**
     * [runs]: each chat's run last read, by conversation key; [cancelling]: the runs Cancel was tapped on,
     * until they end or the cancel fails.
     */
    private data class State(
        val generation: Int = 0,
        val runs: Map<String, ResearchRun?> = emptyMap(),
        val cancelling: Set<String> = emptySet(),
    )

    private val state = MutableStateFlow(State())
    private val requests = Mutex()

    init {
        scope.launch {
            session.map { it?.token }.distinctUntilChanged().collect {
                state.update { State(generation = it.generation + 1) }
            }
        }
        scope.launch {
            var known = emptySet<String>()
            researchKeys.collect { keys ->
                (keys - known).forEach(::refresh)
                known = keys
            }
        }
    }

    /** The research of the chat [conversationKey]. */
    fun research(conversationKey: String): Flow<Research> =
        combine(state, chatStore.chats.map { it.dismissedResearchRuns[conversationKey] }.distinctUntilChanged()) { current, dismissed ->
            val run = current.runs[conversationKey]
            Research(
                run = run,
                isCancelling = run != null && run.id in current.cancelling && run.state == ResearchState.RUNNING,
                isDismissed = run != null && run.id == dismissed,
            )
        }.distinctUntilChanged()

    /** Reads the run of [conversationKey] again. */
    fun refresh(conversationKey: String) {
        scope.launch { requests.withLock { read(conversationKey) } }
    }

    /**
     * Reads the run of [conversationKey] again if it completed without its answer: the answer's row is written after
     * the run ends, and its conversation changes then. Checked after a read on its way, which may bring the completion.
     */
    fun refreshMissingAnswer(conversationKey: String) {
        scope.launch {
            requests.withLock {
                val run = state.value.runs[conversationKey]
                if (run != null && run.state == ResearchState.COMPLETED && run.answerMessageId == null) {
                    read(conversationKey)
                }
            }
        }
    }

    /** Asks the server to cancel the running run of [conversationKey]; a refusal or failure reads it again. */
    fun cancel(conversationKey: String) {
        val run = state.value.runs[conversationKey] ?: return
        val generation = state.value.generation
        state.update { it.copy(cancelling = it.cancelling + run.id) }
        scope.launch {
            requests.withLock {
                val result = api.postSignedIn<EmptyBody, ResearchBody>("/api/conversations/$conversationKey/research/cancel", EmptyBody)
                if (result is ApiResult.Success) {
                    state.update { if (it.generation == generation) it.copy(runs = it.runs + (conversationKey to result.value.run())) else it }
                    return@withLock
                }
                state.update { if (it.generation == generation) it.copy(cancelling = it.cancelling - run.id) else it }
                read(conversationKey)
            }
        }
    }

    /** Hides the Answer tile of the run [runId] in the chat [conversationKey] on this phone. */
    fun dismiss(conversationKey: String, runId: String) {
        scope.launch { chatStore.dismissResearch(conversationKey, runId) }
    }

    private suspend fun read(conversationKey: String) {
        val generation = state.value.generation
        val result = api.getSignedIn<ResearchBody>("/api/conversations/$conversationKey/research")
        if (result is ApiResult.Success) {
            state.update { if (it.generation == generation) it.copy(runs = it.runs + (conversationKey to result.value.run())) else it }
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
