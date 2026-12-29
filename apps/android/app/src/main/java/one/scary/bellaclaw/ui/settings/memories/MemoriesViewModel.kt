package one.scary.bellaclaw.ui.settings.memories

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import one.scary.bellaclaw.data.FactsRepository
import one.scary.bellaclaw.model.FactCloud
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.ui.appContainer

/**
 * The facts BellaClaw remembers, read once when the screen opens; nothing updates them while it is open. A forgotten
 * fact leaves the facts at once and the others keep their places.
 */
class MemoriesViewModel(private val factsRepository: FactsRepository) : ViewModel() {
    private data class Local(
        val selectedId: Long? = null,
        val isConfirmingForget: Boolean = false,
        val isForgetting: Boolean = false,
        val isForgetFailed: Boolean = false,
    )

    private val cloud = MutableStateFlow<Loadable<FactCloud>>(Loadable.Loading)
    private val local = MutableStateFlow(Local())

    val uiState: StateFlow<MemoriesUiState> = combine(cloud, local) { cloud, local ->
        when (cloud) {
            Loadable.Loading -> MemoriesUiState(isLoading = true)
            is Loadable.Failed -> MemoriesUiState(isLoading = false, loadError = cloud.error)
            is Loadable.Loaded -> {
                val facts = cloud.value.facts
                val selected = facts.firstOrNull { it.id == local.selectedId }
                MemoriesUiState(
                    isLoading = false,
                    facts = facts,
                    links = cloud.value.links,
                    essentialCount = facts.count { it.isEssential },
                    selected = selected,
                    isConfirmingForget = local.isConfirmingForget,
                    isForgetting = local.isForgetting,
                    isForgetFailed = local.isForgetFailed && selected != null,
                )
            }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), MemoriesUiState())

    init {
        load()
    }

    fun retry() {
        load()
    }

    /** Opens the sheet of the fact [id]. */
    fun select(id: Long) {
        local.update {
            if (it.isForgetting) {
                it
            } else {
                Local(selectedId = id)
            }
        }
    }

    /** Opens the fact [step] places after the open one, around the end; with none open, the first or the last. */
    fun step(step: Int) {
        val facts = cloud.value.valueOrNull?.facts ?: return
        val current = facts.indexOfFirst { it.id == local.value.selectedId }
        val from = if (current == -1 && step > 0) -1 else maxOf(current, 0)
        select(facts[Math.floorMod(from + step, facts.size)].id)
    }

    /** Closes the sheet; a forget that runs goes on. */
    fun close() {
        local.update { it.copy(selectedId = null, isConfirmingForget = false, isForgetFailed = false) }
    }

    fun openForget() {
        local.update { it.copy(isConfirmingForget = true) }
    }

    fun dismissForget() {
        local.update { it.copy(isConfirmingForget = false) }
    }

    /** Forgets the open fact: once done its dot and links leave and its sheet closes; a failure keeps it open and says so. */
    fun confirmForget() {
        val current = local.value
        val id = current.selectedId ?: return
        if (current.isForgetting) {
            return
        }
        local.value = current.copy(isConfirmingForget = false, isForgetting = true, isForgetFailed = false)
        viewModelScope.launch {
            val error = factsRepository.forget(id)
            if (error == null) {
                cloud.update { loaded ->
                    loaded.map { cloud ->
                        FactCloud(
                            facts = cloud.facts.filter { it.id != id },
                            links = cloud.links.filter { it.source != id && it.target != id },
                        )
                    }
                }
                local.update { it.copy(isForgetting = false) }
            } else {
                local.update { it.copy(isForgetting = false, isForgetFailed = true) }
            }
        }
    }

    private fun load() {
        cloud.value = Loadable.Loading
        viewModelScope.launch {
            cloud.value = factsRepository.facts()
        }
    }

    companion object {
        val Factory = viewModelFactory {
            initializer { MemoriesViewModel(appContainer().factsRepository) }
        }
    }
}
