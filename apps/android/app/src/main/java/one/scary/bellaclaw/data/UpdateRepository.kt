package one.scary.bellaclaw.data

import java.io.IOException
import java.io.InputStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request
import one.scary.bellaclaw.data.local.lenientJson
import one.scary.bellaclaw.model.AppUpdate

/** Where CI publishes the signed APK and its `version.json`. */
const val RELEASE_URL = "https://github.com/Grzanka99/BellaClaw/releases/download/android-latest"

/**
 * The app's update from the rolling release at [baseUrl]: newer when its `versionCode` is above
 * [currentVersionCode]. [installApk] hands the downloaded APK (and its size, -1 when unknown) to
 * Android's installer, whose outcome comes back through [installFailed] or by the app being replaced.
 * Its own OkHttp client, so no request to GitHub carries the session token; it follows redirects, as
 * release downloads redirect to another host.
 */
class UpdateRepository(
    private val currentVersionCode: Int,
    private val scope: CoroutineScope,
    private val installApk: (apk: InputStream, size: Long) -> Unit,
    private val baseUrl: String = RELEASE_URL,
) {
    private val http = OkHttpClient()
    private val state = MutableStateFlow<AppUpdate>(AppUpdate.Checking)
    val update: StateFlow<AppUpdate> = state.asStateFlow()

    /** Whether a newer release was seen, so a failed install retries the install rather than the check. */
    private var hasNewer = false

    /** Reads `version.json`; does nothing while an update downloads. */
    fun check() {
        if (state.value == AppUpdate.Downloading) {
            return
        }
        state.value = AppUpdate.Checking
        scope.launch {
            val latest = withContext(Dispatchers.IO) { readLatest() }
            hasNewer = latest != null && latest.versionCode > currentVersionCode
            state.value = when {
                latest == null -> AppUpdate.Failed
                hasNewer -> AppUpdate.Available(latest.versionName)
                else -> AppUpdate.UpToDate
            }
        }
    }

    /** Downloads the APK and hands it to the installer. */
    fun install() {
        state.value = AppUpdate.Downloading
        scope.launch {
            val handedOver = withContext(Dispatchers.IO) { downloadAndInstall() }
            if (!handedOver) {
                state.value = AppUpdate.Failed
            }
        }
    }

    /** After a failure: the install again when a newer release was seen, else the check. */
    fun retry() {
        if (hasNewer) {
            install()
        } else {
            check()
        }
    }

    /** Android's installer refused or the person cancelled. */
    fun installFailed() {
        state.value = AppUpdate.Failed
    }

    private fun readLatest(): ReleaseVersion? = try {
        http.newCall(Request.Builder().url("$baseUrl/version.json").build()).execute().use { response ->
            if (response.isSuccessful) {
                lenientJson.decodeFromString(ReleaseVersion.serializer(), response.body.string())
            } else {
                null
            }
        }
    } catch (_: IOException) {
        null
    } catch (_: SerializationException) {
        null
    }

    private fun downloadAndInstall(): Boolean = try {
        http.newCall(Request.Builder().url("$baseUrl/bellaclaw.apk").build()).execute().use { response ->
            if (response.isSuccessful) {
                installApk(response.body.byteStream(), response.body.contentLength())
            }
            response.isSuccessful
        }
    } catch (_: IOException) {
        false
    }
}

@Serializable
private class ReleaseVersion(val versionCode: Int, val versionName: String)
