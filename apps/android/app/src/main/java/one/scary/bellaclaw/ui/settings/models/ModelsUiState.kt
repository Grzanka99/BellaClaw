package one.scary.bellaclaw.ui.settings.models

import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.AiModel
import one.scary.bellaclaw.model.Effort
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.ServiceTier

/**
 * A role as the server has it: its [model] by id with its [modelName], its [effort] (null: the model's own default) and
 * [serviceTier], and what its row offers: [efforts], the model's own default (null) then those the model supports, and
 * the tier only when [showsServiceTier].
 */
data class RoleRow(
    val role: ModelRole,
    val model: String,
    val modelName: String,
    val effort: Effort?,
    val serviceTier: ServiceTier,
    val efforts: List<Effort?>,
    val showsServiceTier: Boolean,
)

data class ModelsUiState(
    val isLoading: Boolean = true,
    val loadError: AccountError? = null,
    val providers: List<String> = emptyList(),
    val providerId: String = "",
    /** The provider's models, which every role's row offers. */
    val models: List<AiModel> = emptyList(),
    val roles: List<RoleRow> = emptyList(),
    /** True while the server verifies a change; the screen takes no other. */
    val isChanging: Boolean = false,
    /** Why the server refused the last change. */
    val changeError: AccountError? = null,
)
