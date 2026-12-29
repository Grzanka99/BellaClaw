package one.scary.bellaclaw

import android.content.Context
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import one.scary.bellaclaw.data.AccountRepository
import one.scary.bellaclaw.data.ChatRepository
import one.scary.bellaclaw.data.FactsRepository
import one.scary.bellaclaw.data.ListsRepository
import one.scary.bellaclaw.data.RemindersRepository
import one.scary.bellaclaw.data.ResearchRepository
import one.scary.bellaclaw.data.ServerRepository
import one.scary.bellaclaw.data.SettingsRepository
import one.scary.bellaclaw.data.UpdateRepository
import one.scary.bellaclaw.data.local.ChatStore
import one.scary.bellaclaw.data.local.ContentPickedImages
import one.scary.bellaclaw.data.local.ImageCache
import one.scary.bellaclaw.data.local.SessionStore
import one.scary.bellaclaw.data.local.ThemeStore
import one.scary.bellaclaw.data.push.FirebasePushTokens
import one.scary.bellaclaw.data.push.PushNotifications
import one.scary.bellaclaw.data.push.PushRepository
import one.scary.bellaclaw.data.push.loadDeviceKeys
import one.scary.bellaclaw.data.remote.ApiClient

/** Creates and holds the app's repositories, one instance each for the whole process. */
class AppContainer(context: Context) {
    /** Lives as long as the process; repositories run work in it that must outlive a screen. */
    private val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val sessionStore = SessionStore(File(context.filesDir, "session.json"))
    private val apiClient = ApiClient(sessionStore)
    private val deviceLock = Mutex()

    /** True while the app is on screen; `MainActivity` reports it. The live stream is open only then. */
    val foreground = MutableStateFlow(false)

    val settingsRepository = SettingsRepository(
        apiClient,
        sessionStore.session,
        ThemeStore(File(context.filesDir, "theme.json")),
        applicationScope,
    )
    private val chatStore = ChatStore(File(context.filesDir, "chats.json"))
    val listsRepository = ListsRepository(apiClient, sessionStore.session, chatStore, applicationScope)
    val serverRepository = ServerRepository(apiClient, sessionStore.session, applicationScope)
    val remindersRepository = RemindersRepository(apiClient, sessionStore.session, applicationScope)
    val factsRepository = FactsRepository(apiClient)
    val chatRepository = ChatRepository(
        api = apiClient,
        session = sessionStore.session,
        foreground = foreground,
        settings = settingsRepository.settings,
        chatStore = chatStore,
        pickedImages = ContentPickedImages(context.contentResolver),
        imageCache = ImageCache(File(context.cacheDir, "images")),
        scope = applicationScope,
        onListsChanged = listsRepository::refresh,
        onResearchChanged = { researchRepository.refresh(it) },
        onResearchChatChanged = { researchRepository.refreshMissingAnswer(it) },
        onServerChanged = serverRepository::refresh,
        onRemindersChanged = remindersRepository::refresh,
    )
    val researchRepository: ResearchRepository = ResearchRepository(apiClient, sessionStore.session, chatRepository.researchKeys, chatStore, applicationScope)
    val updateRepository = UpdateRepository(BuildConfig.VERSION_CODE, applicationScope, { apk, size -> installApk(context, apk, size) })
    val accountRepository = AccountRepository(apiClient, sessionStore, allowCleartext = BuildConfig.DEBUG, deviceLock)
    val pushRepository = PushRepository(
        apiClient,
        sessionStore.session,
        lazy { loadDeviceKeys(File(context.filesDir, "push_auth_secret")) },
        FirebasePushTokens(context),
        deviceLock,
        applicationScope,
    )

    init {
        PushNotifications(pushRepository.pushes, chatRepository, sessionStore.session, foreground, AndroidNotifier(context), applicationScope)
    }
}
