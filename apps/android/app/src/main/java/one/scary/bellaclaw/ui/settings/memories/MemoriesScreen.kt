package one.scary.bellaclaw.ui.settings.memories

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Psychology
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.center
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.Fact
import one.scary.bellaclaw.model.FactLink
import one.scary.bellaclaw.ui.components.BackButton
import one.scary.bellaclaw.ui.components.LoadFailedContent
import one.scary.bellaclaw.ui.components.LoadingContent
import one.scary.bellaclaw.ui.theme.BellaClawTheme
import one.scary.bellaclaw.ui.theme.BellaClawThemeTokens

private val TitleStyle = TextStyle(fontSize = 38.sp, lineHeight = 48.sp, letterSpacing = (-1).sp, fontWeight = FontWeight.Medium)
private val HintStyle = TextStyle(fontSize = 13.sp, lineHeight = 18.sp)
private val EmptyShape = RoundedCornerShape(topStartPercent = 50, topEndPercent = 30, bottomEndPercent = 50, bottomStartPercent = 30)
private const val SHEET_MAX_FRACTION = 0.6f
private const val GLOW_ALPHA = 0.55f

/**
 * "Drift": a large title over the facts' cloud, the counts' pill under it and, once a dot is tapped, its fact's sheet
 * over the bottom; or the loading, failed or empty state. Forget asks first in a dialog.
 */
@Composable
fun MemoriesScreen(
    state: MemoriesUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onSelect: (Long) -> Unit,
    onStep: (Int) -> Unit,
    onClose: () -> Unit,
    onForget: () -> Unit,
    onConfirmForget: () -> Unit,
    onDismissForget: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Scaffold(
        modifier = modifier,
        topBar = { MemoriesTopBar(onBack) },
        contentWindowInsets = WindowInsets(0),
    ) { padding ->
        val content = Modifier.padding(padding).consumeWindowInsets(padding)
        val loadError = state.loadError
        if (state.isLoading) {
            LoadingContent(content.navigationBarsPadding())
        } else if (loadError != null) {
            LoadFailedContent(loadError, onRetry, content.navigationBarsPadding(), stringResource(R.string.memories_load_failed))
        } else if (state.facts.isEmpty()) {
            EmptyMemories(content.navigationBarsPadding())
        } else {
            CloudContent(state, onSelect, onStep, onClose, onForget, content)
        }
    }
    if (state.isConfirmingForget) {
        AlertDialog(
            onDismissRequest = onDismissForget,
            title = { Text(stringResource(R.string.memories_forget_title)) },
            text = { Text(stringResource(R.string.memories_forget_text)) },
            confirmButton = { TextButton(onClick = onConfirmForget) { Text(stringResource(R.string.memories_forget)) } },
            dismissButton = { TextButton(onClick = onDismissForget) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

/** Back on its own row, then the large title. */
@Composable
private fun MemoriesTopBar(onBack: () -> Unit) {
    Column(modifier = Modifier.statusBarsPadding().padding(start = 4.dp, bottom = 10.dp)) {
        BackButton(onBack)
        Text(stringResource(R.string.memories_title), style = TitleStyle, modifier = Modifier.padding(start = 18.dp))
    }
}

@Composable
private fun CloudContent(
    state: MemoriesUiState,
    onSelect: (Long) -> Unit,
    onStep: (Int) -> Unit,
    onClose: () -> Unit,
    onForget: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var isHintShown by rememberSaveable { mutableStateOf(true) }
    val scheme = MaterialTheme.colorScheme
    val fixed = BellaClawThemeTokens.staticColors
    val colors = CloudColors(dot = scheme.primary, essential = fixed.tertiary, essentialCore = fixed.tertiaryContainer)
    val glow = scheme.primaryContainer.copy(alpha = GLOW_ALPHA)
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .drawWithCache {
                        // The design's elliptical glow: a circle's gradient stretched to the box.
                        val brush = Brush.radialGradient(listOf(glow, Color.Transparent), center = size.center, radius = size.width / 2)
                        onDrawBehind {
                            scale(1f, size.height / size.width, pivot = size.center) {
                                drawRect(brush, topLeft = Offset(0f, size.center.y - size.width / 2), size = Size(size.width, size.width))
                            }
                        }
                    },
            ) {
                MemoryCloud(
                    facts = state.facts,
                    links = state.links,
                    selectedId = state.selected?.id,
                    colors = colors,
                    onTap = { id ->
                        if (id == null) {
                            onClose()
                        } else {
                            onSelect(id)
                        }
                    },
                    onStep = onStep,
                    onGesture = {
                        if (isHintShown) {
                            isHintShown = false
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
                GestureHint(isHintShown, Modifier.align(Alignment.BottomCenter).padding(bottom = 15.dp))
            }
            CountsPill(state.facts.size, state.essentialCount, colors, Modifier.align(Alignment.CenterHorizontally).navigationBarsPadding())
        }
        val selected = state.selected
        if (selected != null) {
            FactSheet(
                fact = selected,
                isForgetting = state.isForgetting,
                isForgetFailed = state.isForgetFailed,
                colors = colors,
                maxHeight = maxHeight * SHEET_MAX_FRACTION,
                onForget = onForget,
                onClose = onClose,
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }
    }
}

/** "Drag to spin · Pinch to zoom", fading once the cloud is first spun or zoomed. */
@Composable
private fun GestureHint(isShown: Boolean, modifier: Modifier = Modifier) {
    AnimatedVisibility(visible = isShown, exit = fadeOut(), modifier = modifier) {
        Text(stringResource(R.string.memories_hint), style = MaterialTheme.typography.bodySmall.merge(HintStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The total and the essential count, each after its dot as the cloud draws it. */
@Composable
private fun CountsPill(total: Int, essential: Int, colors: CloudColors, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(40.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = modifier.padding(top = 6.dp, bottom = 16.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(22.dp),
            modifier = Modifier.padding(horizontal = 26.dp, vertical = 18.dp),
        ) {
            Count(total, stringResource(R.string.memories_total)) {
                drawCircle(colors.dot)
            }
            Count(essential, stringResource(R.string.memories_essential)) {
                drawCircle(colors.essential, radius = size.minDimension / 2 + 2.dp.toPx())
                drawCircle(colors.essentialCore)
                drawCircle(colors.essential, radius = size.minDimension / 2 - 3.dp.toPx())
            }
        }
    }
}

@Composable
private fun Count(count: Int, label: String, mark: DrawScope.() -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Canvas(modifier = Modifier.size(11.dp), onDraw = mark)
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            count.toString(),
            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.width(5.dp))
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun EmptyMemories(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxSize().padding(start = 36.dp, end = 36.dp, bottom = 80.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Surface(shape = EmptyShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(108.dp)) {
            Box(contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.Psychology, contentDescription = null, modifier = Modifier.size(52.dp))
            }
        }
        Text(
            stringResource(R.string.memories_empty_title),
            style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Medium),
            modifier = Modifier.padding(top = 26.dp, bottom = 8.dp),
        )
        Text(
            stringResource(R.string.memories_empty_text),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 260.dp),
        )
    }
}

private val PreviewFacts = listOf(
    Fact(1, "I’m vegetarian.", Instant.parse("2026-11-28T10:00:00Z"), isEssential = true, x = -0.37f, y = -0.91f, z = 0.23f),
    Fact(2, "My usual breakfast is rye toast with peanut butter.", Instant.parse("2026-11-05T10:00:00Z"), isEssential = false, x = -0.1f, y = -0.69f, z = 0.3f),
    Fact(3, "My dog is called Pip.", Instant.parse("2026-10-13T10:00:00Z"), isEssential = false, x = 0.6f, y = 0.73f, z = 0.4f),
    Fact(4, "I cycle to the studio.", Instant.parse("2026-09-20T10:00:00Z"), isEssential = false, x = -0.44f, y = 0.36f, z = 0.23f),
)

@Preview
@Composable
private fun MemoriesScreenPreview() {
    BellaClawTheme {
        MemoriesScreen(
            state = MemoriesUiState(
                isLoading = false,
                facts = PreviewFacts,
                links = listOf(FactLink(1, 2), FactLink(2, 4), FactLink(3, 4)),
                essentialCount = 1,
                selected = PreviewFacts[0],
            ),
            onBack = {},
            onRetry = {},
            onSelect = {},
            onStep = {},
            onClose = {},
            onForget = {},
            onConfirmForget = {},
            onDismissForget = {},
        )
    }
}

@Preview
@Composable
private fun MemoriesEmptyPreview() {
    BellaClawTheme {
        MemoriesScreen(
            state = MemoriesUiState(isLoading = false),
            onBack = {},
            onRetry = {},
            onSelect = {},
            onStep = {},
            onClose = {},
            onForget = {},
            onConfirmForget = {},
            onDismissForget = {},
        )
    }
}
