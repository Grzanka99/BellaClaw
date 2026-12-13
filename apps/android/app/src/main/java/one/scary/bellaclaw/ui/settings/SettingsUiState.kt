package one.scary.bellaclaw.ui.settings

import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.AppUpdate
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.ThemeMode

/** The provider and the Main role's model name. */
data class ModelsSummary(val provider: String, val mainModel: String)

/**
 * The Server row: the running [commit] and the latest run's [step], each null when absent; [isFailed] when that run
 * failed, [isRunning] while it runs.
 */
data class ServerRowState(val commit: String?, val step: String?, val isFailed: Boolean, val isRunning: Boolean)

data class SettingsUiState(
    val models: Loadable<ModelsSummary> = Loadable.Loading,
    val personalityInChats: Loadable<Boolean> = Loadable.Loading,
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val dynamicColor: Boolean = false,
    val username: String = "",
    val serverUrl: String = "",
    val isSigningOut: Boolean = false,
    val signOutError: AccountError? = null,
    val versionName: String = "",
    val update: AppUpdate = AppUpdate.Checking,
    /** Null, and the row hidden, unless the account may update the server. */
    val server: ServerRowState? = null,
)
