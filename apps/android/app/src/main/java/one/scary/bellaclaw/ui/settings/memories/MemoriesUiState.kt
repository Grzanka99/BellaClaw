package one.scary.bellaclaw.ui.settings.memories

import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.Fact
import one.scary.bellaclaw.model.FactLink

data class MemoriesUiState(
    val isLoading: Boolean = true,
    val loadError: AccountError? = null,
    val facts: List<Fact> = emptyList(),
    val links: List<FactLink> = emptyList(),
    val essentialCount: Int = 0,
    /** The fact whose sheet is open. */
    val selected: Fact? = null,
    /** The confirmation of forgetting [selected] shows. */
    val isConfirmingForget: Boolean = false,
    /** A forget runs; until it ends no other fact opens. */
    val isForgetting: Boolean = false,
    /** Forgetting [selected] failed; Forget tries again. */
    val isForgetFailed: Boolean = false,
)
