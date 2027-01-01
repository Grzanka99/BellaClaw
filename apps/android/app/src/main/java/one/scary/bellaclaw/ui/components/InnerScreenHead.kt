package one.scary.bellaclaw.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.ui.theme.loud

/**
 * An inner screen's head under the status bar: a tonal round Back, then [actions] at its end. A screen that is cancelled
 * rather than left gives Back its own [backIcon] and [backLabel].
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun InnerScreenHead(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    backIcon: ImageVector = Icons.AutoMirrored.Filled.ArrowBack,
    backLabel: String = stringResource(R.string.action_back),
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .height(56.dp)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        IconButton(
            onClick = onBack,
            shapes = IconButtonDefaults.shapes(),
            colors = IconButtonDefaults.iconButtonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
            modifier = Modifier.size(48.dp),
        ) {
            Icon(backIcon, contentDescription = backLabel)
        }
        Spacer(Modifier.weight(1f))
        actions()
    }
}

/** An inner screen's large title, under its head or at the top of its content. */
@Composable
fun InnerScreenTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.displaySmall.copy(fontSize = 42.sp, lineHeight = 46.sp).loud(),
        modifier = modifier
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 20.dp)
            .semantics { heading() },
    )
}
