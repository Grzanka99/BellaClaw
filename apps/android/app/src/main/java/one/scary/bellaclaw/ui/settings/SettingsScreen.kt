package one.scary.bellaclaw.ui.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Face
import androidx.compose.material.icons.outlined.Hub
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Psychology
import androidx.compose.material.icons.outlined.Wallpaper
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AppUpdate
import one.scary.bellaclaw.model.Loadable
import one.scary.bellaclaw.model.Server
import one.scary.bellaclaw.model.ServerUpdateState
import one.scary.bellaclaw.model.ThemeMode
import one.scary.bellaclaw.ui.components.GroupedRow
import one.scary.bellaclaw.ui.components.GroupedRows
import one.scary.bellaclaw.ui.components.InnerScreenHead
import one.scary.bellaclaw.ui.components.InnerScreenTitle
import one.scary.bellaclaw.ui.components.SegmentedChoice
import one.scary.bellaclaw.ui.components.ToggleSwitch
import one.scary.bellaclaw.ui.components.TonalButton
import one.scary.bellaclaw.ui.components.groupedRowShape
import one.scary.bellaclaw.ui.components.label
import one.scary.bellaclaw.ui.components.text
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.BellaClawTheme

class SettingsEvents(
    val onBack: () -> Unit,
    val onOpenModels: () -> Unit,
    val onOpenPersonality: () -> Unit,
    val onOpenMemories: () -> Unit,
    val onSelectThemeMode: (ThemeMode) -> Unit,
    val onDynamicColorChange: (Boolean) -> Unit,
    val onOpenNotifications: () -> Unit,
    val onSignOut: () -> Unit,
    val onUpdate: () -> Unit,
    val onRetryUpdate: () -> Unit,
    val onUpdateServer: () -> Unit,
)

/** Groups of rows: BellaClaw's models, personality and memories; theme, Dynamic color and notifications; the versions; the account. */
@Composable
fun SettingsScreen(state: SettingsUiState, events: SettingsEvents, modifier: Modifier = Modifier) {
    Scaffold(
        modifier = modifier,
        topBar = { InnerScreenHead(events.onBack) },
    ) { padding ->
        // The rows scroll under the navigation bar, edge to edge.
        Column(modifier = Modifier.padding(top = padding.calculateTopPadding()).verticalScroll(rememberScrollState())) {
            InnerScreenTitle(stringResource(R.string.settings_title))
            Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 22.dp).navigationBarsPadding()) {
                BellaClawRows(state, events)
                AppRows(state, events)
                VersionRows(state, events)
                AccountRows(state, events)
            }
        }
    }
}

@Composable
private fun Chevron() {
    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
}

@Composable
private fun BellaClawRows(state: SettingsUiState, events: SettingsEvents) {
    GroupedRows {
        GroupedRow(
            index = 0,
            count = 3,
            title = stringResource(R.string.models_title),
            icon = Icons.Outlined.Psychology,
            supporting = {
                when (val models = state.models) {
                    Loadable.Loading -> Text(stringResource(R.string.settings_loading))
                    is Loadable.Failed -> Text(models.error.text())
                    is Loadable.Loaded -> Text(stringResource(R.string.models_summary, models.value.provider, models.value.mainModel))
                }
            },
            trailing = { Chevron() },
            action = Modifier.clickable(onClick = events.onOpenModels),
            modifier = Modifier.screenOrigin(OpenedFrom.MODELS, groupedRowShape(0, 3), MaterialTheme.colorScheme.surfaceContainer, events.onOpenModels),
        )
        GroupedRow(
            index = 1,
            count = 3,
            title = stringResource(R.string.personality_title),
            icon = Icons.Outlined.Face,
            supporting = {
                when (val inChats = state.personalityInChats) {
                    Loadable.Loading -> Text(stringResource(R.string.settings_loading))
                    is Loadable.Failed -> Text(inChats.error.text())
                    is Loadable.Loaded -> if (inChats.value) {
                        Text(stringResource(R.string.personality_summary_shared))
                    } else {
                        Text(stringResource(R.string.personality_summary_separate))
                    }
                }
            },
            trailing = { Chevron() },
            action = Modifier.clickable(onClick = events.onOpenPersonality),
            modifier = Modifier.screenOrigin(OpenedFrom.PERSONALITY, groupedRowShape(1, 3), MaterialTheme.colorScheme.surfaceContainer, events.onOpenPersonality),
        )
        GroupedRow(
            index = 2,
            count = 3,
            title = stringResource(R.string.memories_title),
            icon = Icons.Outlined.Hub,
            supporting = { Text(stringResource(R.string.memories_summary)) },
            trailing = { Chevron() },
            action = Modifier.clickable(onClick = events.onOpenMemories),
            modifier = Modifier.screenOrigin(OpenedFrom.MEMORIES, groupedRowShape(2, 3), MaterialTheme.colorScheme.surfaceContainer, events.onOpenMemories),
        )
    }
}

/** Theme, chosen in its row; Dynamic color; and Android's notification settings. */
@Composable
private fun AppRows(state: SettingsUiState, events: SettingsEvents) {
    GroupedRows {
        GroupedRow(
            index = 0,
            count = 3,
            title = stringResource(R.string.theme_title),
            icon = Icons.Outlined.Palette,
            below = {
                SegmentedChoice(
                    options = ThemeMode.entries,
                    selected = state.themeMode,
                    name = stringResource(R.string.theme_title),
                    label = { stringResource(it.label) },
                    onSelect = events.onSelectThemeMode,
                )
            },
        )
        GroupedRow(
            index = 1,
            count = 3,
            title = stringResource(R.string.theme_dynamic_color),
            icon = Icons.Outlined.Wallpaper,
            supporting = { Text(stringResource(R.string.theme_dynamic_color_summary)) },
            trailing = { ToggleSwitch(checked = state.dynamicColor, onCheckedChange = null) },
            action = Modifier.toggleable(value = state.dynamicColor, onValueChange = events.onDynamicColorChange, role = Role.Switch),
        )
        GroupedRow(
            index = 2,
            count = 3,
            title = stringResource(R.string.notifications_title),
            icon = Icons.Outlined.Notifications,
            supporting = { Text(stringResource(R.string.notifications_summary)) },
            trailing = { Chevron() },
            action = Modifier.clickable(onClick = events.onOpenNotifications),
        )
    }
}

/** The server's version, when the account may update it, and the app's, each beside its action. */
@Composable
private fun VersionRows(state: SettingsUiState, events: SettingsEvents) {
    val server = state.server
    var count = 1
    if (server != null) {
        count = 2
    }
    GroupedRows {
        if (server != null) {
            ServerRow(server, events.onUpdateServer, count)
        }
        UpdateRow(state.versionName, state.update, events.onUpdate, events.onRetryUpdate, index = count - 1, count = count)
    }
}

/** The server's commit, its update's latest step, and Update, off while a run runs. */
@Composable
private fun ServerRow(server: Server, onUpdate: () -> Unit, count: Int) {
    val update = server.update
    GroupedRow(
        index = 0,
        count = count,
        title = stringResource(R.string.server_version, server.commit),
        icon = Icons.Outlined.Dns,
        supporting = update?.let {
            {
                if (update.state == ServerUpdateState.FAILED) {
                    Text(update.text, color = MaterialTheme.colorScheme.error)
                } else {
                    Text(update.text)
                }
            }
        },
        trailing = {
            TonalButton(stringResource(R.string.server_update), onUpdate, enabled = update?.state != ServerUpdateState.RUNNING)
        },
    )
}

/** The app's version and its update: checking, up to date, Update, downloading, or failed (a tap retries). */
@Composable
private fun UpdateRow(versionName: String, update: AppUpdate, onUpdate: () -> Unit, onRetry: () -> Unit, index: Int, count: Int) {
    GroupedRow(
        index = index,
        count = count,
        title = stringResource(R.string.app_version, versionName),
        icon = Icons.Outlined.PhoneAndroid,
        supporting = when (update) {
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
        trailing = if (update is AppUpdate.Available) {
            { TonalButton(stringResource(R.string.update_to, update.versionName), onUpdate) }
        } else {
            null
        },
        action = Modifier.clickable(enabled = update == AppUpdate.Failed, onClick = onRetry),
    )
}

/** The signed-in account and its server, and Sign out with its failure. */
@Composable
private fun AccountRows(state: SettingsUiState, events: SettingsEvents) {
    GroupedRows {
        GroupedRow(
            index = 0,
            count = 1,
            title = state.username,
            icon = Icons.Outlined.AccountCircle,
            supporting = {
                Column {
                    Text(state.serverUrl)
                    state.signOutError?.let { error ->
                        Text(error.text(), color = MaterialTheme.colorScheme.error)
                    }
                }
            },
            trailing = {
                if (state.isSigningOut) {
                    CircularProgressIndicator(modifier = Modifier.padding(horizontal = 14.dp).size(20.dp), strokeWidth = 2.dp)
                } else {
                    TonalButton(stringResource(R.string.sign_out), events.onSignOut)
                }
            },
        )
    }
}

@Preview
@Composable
private fun SettingsScreenPreview() {
    BellaClawTheme {
        SettingsScreen(
            state = SettingsUiState(
                Loadable.Loaded(ModelsSummary("opencode-go", "Kimi K3.1 Pro")),
                Loadable.Loaded(true),
                ThemeMode.SYSTEM,
                true,
                username = "ada",
                serverUrl = "https://bellaclaw.example.com",
                versionName = "0.1.57",
                update = AppUpdate.Available("0.1.60"),
            ),
            events = SettingsEvents({}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}),
        )
    }
}
