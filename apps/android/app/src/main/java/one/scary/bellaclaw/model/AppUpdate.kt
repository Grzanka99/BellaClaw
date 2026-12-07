package one.scary.bellaclaw.model

/** The app's own update from the rolling GitHub release. */
sealed interface AppUpdate {
    data object Checking : AppUpdate

    data object UpToDate : AppUpdate

    data class Available(val versionName: String) : AppUpdate

    data object Downloading : AppUpdate

    data object Failed : AppUpdate
}
