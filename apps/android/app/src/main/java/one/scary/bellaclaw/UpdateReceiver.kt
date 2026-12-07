package one.scary.bellaclaw

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import java.io.InputStream

/** Streams [apk] into an installer session that replaces this app, and commits it; [UpdateReceiver] gets the outcome. */
fun installApk(context: Context, apk: InputStream, size: Long) {
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(context.packageName)
        setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val sessionId = installer.createSession(params)
    installer.openSession(sessionId).use { session ->
        session.openWrite("bellaclaw.apk", 0, size).use { out ->
            apk.copyTo(out)
            session.fsync(out)
        }
        // Mutable: the installer adds the status and, when it needs the person, the confirmation intent.
        val outcome = PendingIntent.getBroadcast(
            context,
            sessionId,
            Intent(context, UpdateReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
        session.commit(outcome.intentSender)
    }
}

/** The installer's outcome: asks the person when Android wants a confirmation, shows a failure in Settings. Success replaces the app. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirmation = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                if (confirmation != null) {
                    context.startActivity(confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> (context.applicationContext as BellaClawApplication).container.updateRepository.installFailed()
        }
    }
}
