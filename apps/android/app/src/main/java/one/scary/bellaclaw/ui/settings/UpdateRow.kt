package one.scary.bellaclaw.ui.settings

import androidx.compose.foundation.clickable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AppUpdate
import one.scary.bellaclaw.ui.components.TransparentListItemColors

/** The app's version and its update: checking, up to date, the Update button, downloading, or failed (a tap retries). */
@Composable
fun UpdateRow(versionName: String, update: AppUpdate, onUpdate: () -> Unit, onRetry: () -> Unit) {
    ListItem(
        headlineContent = { Text(stringResource(R.string.app_version, versionName)) },
        supportingContent = when (update) {
            AppUpdate.Checking -> {
                { Text(stringResource(R.string.update_checking)) }
            }
            AppUpdate.UpToDate -> {
                { Text(stringResource(R.string.update_up_to_date)) }
            }
            is AppUpdate.Available -> null
            AppUpdate.Downloading -> {
                { Text(stringResource(R.string.update_downloading)) }
            }
            AppUpdate.Failed -> {
                { Text(stringResource(R.string.update_failed), color = MaterialTheme.colorScheme.error) }
            }
        },
        leadingContent = { Icon(Icons.Outlined.SystemUpdate, contentDescription = null) },
        trailingContent = if (update is AppUpdate.Available) {
            { FilledTonalButton(onClick = onUpdate) { Text(stringResource(R.string.update_to, update.versionName)) } }
        } else {
            null
        },
        colors = TransparentListItemColors,
        modifier = Modifier.clickable(enabled = update == AppUpdate.Failed, onClick = onRetry),
    )
}
