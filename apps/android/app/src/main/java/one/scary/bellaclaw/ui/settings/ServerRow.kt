package one.scary.bellaclaw.ui.settings

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Server
import one.scary.bellaclaw.model.ServerUpdateState
import one.scary.bellaclaw.ui.components.TransparentListItemColors

/** The server's commit, its update's latest step, and the Update button, off while a run runs. */
@Composable
fun ServerRow(server: Server, onUpdate: () -> Unit) {
    ListItem(
        headlineContent = { Text(stringResource(R.string.server_version, server.commit)) },
        supportingContent = server.update?.let { update ->
            {
                if (update.state == ServerUpdateState.FAILED) {
                    Text(update.text, color = MaterialTheme.colorScheme.error)
                } else {
                    Text(update.text)
                }
            }
        },
        leadingContent = { Icon(Icons.Outlined.Dns, contentDescription = null) },
        trailingContent = {
            FilledTonalButton(onClick = onUpdate, enabled = server.update?.state != ServerUpdateState.RUNNING) { Text(stringResource(R.string.server_update)) }
        },
        colors = TransparentListItemColors,
    )
}
