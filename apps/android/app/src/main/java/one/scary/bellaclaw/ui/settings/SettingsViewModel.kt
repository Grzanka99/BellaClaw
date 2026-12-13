package one.scary.bellaclaw.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import one.scary.bellaclaw.data.AccountRepository
import one.scary.bellaclaw.BuildConfig
import one.scary.bellaclaw.data.ServerRepository
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.data.UpdateRepository
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.ModelRole
import one.scary.bellaclaw.model.ServerUpdateState
import one.scary.bellaclaw.ui.appContainer

class SettingsViewModel(
    settingsRepository: SettingsRepository,
    private val accountRepository: AccountRepository,
    private val updateRepository: UpdateRepository,
    private val serverRepository: ServerRepository,
) : ViewModel() {
    private val signOut = MutableStateFlow(SignOut())

    val uiState: StateFlow<SettingsUiState> = combine(
        settingsRepository.settings,
        accountRepository.session,
        signOut,
        updateRepository.update,
        serverRepository.server,
    ) { settings, session, signOut, update, server ->
        SettingsUiState(
            models = settings.models.map { ModelsSummary(it.providerId, it.roles[ModelRole.MAIN]?.let { main -> it.modelName(main.model) }.orEmpty()) },
            personalityInChats = settings.personality.map { it.useInChats },
            themeMode = settings.theme.mode,
            dynamicColor = settings.theme.dynamicColor,
            username = session?.username.orEmpty(),
            serverUrl = session?.serverUrl.orEmpty(),
            isSigningOut = signOut.isRunning,
            signOutError = signOut.error,
            versionName = BuildConfig.VERSION_NAME,
            update = update,
            server = if (server != null && server.canUpdate && server.commit != null) {
                ServerRowState(
                    server.commit,
                    server.update?.text,
                    isFailed = server.update?.state == ServerUpdateState.FAILED,
                    isRunning = server.update?.state == ServerUpdateState.RUNNING,
                )
            } else {
                null
            },
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SettingsUiState())

    init {
        updateRepository.check()
        serverRepository.refresh()
    }

    fun updateServer() {
        serverRepository.update()
    }

    fun update() {
        updateRepository.install()
    }

    fun retryUpdate() {
        updateRepository.retry()
    }

    /** A success or a `401` ends the session, which returns the app to sign-in; another failure keeps it and shows why. */
    fun signOut() {
        if (signOut.value.isRunning) {
            return
        }
        signOut.value = SignOut(isRunning = true)
        viewModelScope.launch {
            signOut.value = SignOut(error = accountRepository.signOut())
        }
    }

    private data class SignOut(val isRunning: Boolean = false, val error: AccountError? = null)

    companion object {
        val Factory = viewModelFactory {
            initializer {
                val container = appContainer()
                SettingsViewModel(container.settingsRepository, container.accountRepository, container.updateRepository, container.serverRepository)
            }
        }
    }
}
