package one.scary.bellaclaw.ui.settings.models

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.RoleModel
import one.scary.bellaclaw.model.ServiceTier
import one.scary.bellaclaw.ui.appContainer

/**
 * Reads the models again when the screen opens; shows what the server answered, never what was asked for. A tap on a
 * role's model, effort or tier sends it at once; none is taken while a change is being verified.
 */
class ModelsViewModel(private val settingsRepository: SettingsRepository) : ViewModel() {
    val uiState: StateFlow<ModelsUiState> = settingsRepository.settings.map { settings ->
        when (val loaded = settings.models) {
            Loadable.Loading -> ModelsUiState(isLoading = true)
            is Loadable.Failed -> ModelsUiState(isLoading = false, loadError = loaded.error)
            is Loadable.Loaded -> {
                val models = loaded.value
                ModelsUiState(
                    isLoading = false,
                    providers = models.providers,
                    providerId = models.providerId,
                    models = models.models,
                    roles = ModelRole.entries.mapNotNull { role ->
                        models.roles[role]?.let {
                            val model = models.models.firstOrNull { entry -> entry.id == it.model }
                            RoleRow(
                                role = role,
                                model = it.model,
                                modelName = models.modelName(it.model),
                                effort = it.effort,
                                serviceTier = it.serviceTier,
                                efforts = listOf(null) + model?.efforts.orEmpty(),
                                showsServiceTier = model?.supportsServiceTier == true,
                            )
                        }
                    },
                    isChanging = settings.isChangingModels,
                    changeError = settings.modelsChangeError,
                )
            }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ModelsUiState())

    init {
        retry()
    }

    fun retry() {
        settingsRepository.reloadModels()
    }

    fun selectProvider(providerId: String) {
        settingsRepository.setProvider(providerId)
    }

    /** An effort the new model does not support falls back to the model's own default. */
    fun selectModel(role: ModelRole, modelId: String) {
        val efforts = settingsRepository.settings.value.models.valueOrNull?.models?.firstOrNull { it.id == modelId }?.efforts.orEmpty()
        change(role) {
            var effort = it.effort
            if (effort !in efforts) {
                effort = null
            }
            it.copy(model = modelId, effort = effort)
        }
    }

    fun selectEffort(role: ModelRole, effort: Effort?) {
        change(role) { it.copy(effort = effort) }
    }

    fun selectServiceTier(role: ModelRole, serviceTier: ServiceTier) {
        change(role) { it.copy(serviceTier = serviceTier) }
    }

    fun resetRole(role: ModelRole) {
        settingsRepository.resetRole(role)
    }

    /** Sends the role's model as the server has it, changed by [edit]; the repository sends only what differs. */
    private fun change(role: ModelRole, edit: (RoleModel) -> RoleModel) {
        val current = settingsRepository.settings.value.models.valueOrNull?.roles?.get(role) ?: return
        settingsRepository.setRoleModel(role, edit(current))
    }

    companion object {
        val Factory = viewModelFactory {
            initializer { ModelsViewModel(appContainer().settingsRepository) }
        }
    }
}
