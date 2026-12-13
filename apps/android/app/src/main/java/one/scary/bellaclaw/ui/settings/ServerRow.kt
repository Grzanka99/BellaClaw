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
import one.scary.bellaclaw.ui.components.TransparentListItemColors

/** The server's commit, its update's latest step, and the Update button, off while a run runs. */
@Composable
fun ServerRow(server: ServerRowState, onUpdate: () -> Unit) {
    ListItem(
        headlineContent = {
            if (server.commit != null) {
                Text(stringResource(R.string.server_version, server.commit))
            } else {
                Text(stringResource(R.string.server_title))
            }
        },
        supportingContent = server.step?.let { step ->
            {
                if (server.isFailed) {
                    Text(step, color = MaterialTheme.colorScheme.error)
                } else {
                    Text(step)
                }
            }
        },
        leadingContent = { Icon(Icons.Outlined.Dns, contentDescription = null) },
        trailingContent = {
            FilledTonalButton(onClick = onUpdate, enabled = !server.isRunning) { Text(stringResource(R.string.server_update)) }
        },
        colors = TransparentListItemColors,
    )
}
