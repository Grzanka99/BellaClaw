package one.scary.bellaclaw.ui.navigation

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.toSize
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavDestination.Companion.hasRoute
import kotlin.math.abs

/*
 * The sign-in graph's screen motion. Forward, the new screen slides in from the right over the old one, which
 * moves a quarter to the left (400 ms, emphasized decelerate); back is the reverse, a bit faster (300 ms,
 * standard). The back gesture moves the same way, following the finger.
 */
private val forwardSpec = tween<IntOffset>(durationMillis = 400, easing = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f))
private val backSpec = tween<IntOffset>(durationMillis = 300, easing = CubicBezierEasing(0.2f, 0f, 0f, 1f))

// The back gesture seeks this by its progress, so a linear one keeps the screen under the finger.
private val gestureSpec = tween<IntOffset>(durationMillis = 300, easing = LinearEasing)

internal val enterSlide: AnimatedContentTransitionScope<NavBackStackEntry>.() -> EnterTransition = {
    slideInHorizontally(forwardSpec) { it }
}

internal val exitSlide: AnimatedContentTransitionScope<NavBackStackEntry>.() -> ExitTransition = {
    slideOutHorizontally(forwardSpec) { -it / 4 }
}

internal val popEnterSlide: AnimatedContentTransitionScope<NavBackStackEntry>.() -> EnterTransition = {
    slideInHorizontally(backSpec) { -it / 4 }
}

internal val popExitSlide: AnimatedContentTransitionScope<NavBackStackEntry>.() -> ExitTransition = {
    slideOutHorizontally(backSpec) { it }
}

internal val predictivePopEnterSlide: AnimatedContentTransitionScope<NavBackStackEntry>.(Int) -> EnterTransition = {
    slideInHorizontally(gestureSpec) { -it / 4 }
}

internal val predictivePopExitSlide: AnimatedContentTransitionScope<NavBackStackEntry>.(Int) -> ExitTransition = {
    slideOutHorizontally(gestureSpec) { it }
}

/*
 * The signed-in graph's screen motion. A screen grows out of the thing that was tapped and shrinks back into it
 * ([GrowingScreen]); the screen under it stays still. The login link's screen, which nothing on screen opens, fades.
 */
private val linkFade = tween<Float>(durationMillis = 240, easing = FastOutSlowInEasing)

internal val screenEnter: AnimatedContentTransitionScope<NavBackStackEntry>.() -> EnterTransition = {
    if (targetState.destination.hasRoute<LinkDestination>()) {
        fadeIn(linkFade)
    } else {
        EnterTransition.None
    }
}

internal val screenExit: AnimatedContentTransitionScope<NavBackStackEntry>.() -> ExitTransition = {
    if (initialState.destination.hasRoute<LinkDestination>()) {
        fadeOut(linkFade)
    } else {
        ExitTransition.None
    }
}

/** The things a screen opens from. At most one of each is on screen. */
enum class OpenedFrom { SETTINGS, LIST, NEW_BOT, BOT, MODELS, PERSONALITY, MEMORIES }

/** A thing a screen opens from, as last laid out and drawn, with its tap. */
internal class Origin(val layer: GraphicsLayer) {
    var coordinates: LayoutCoordinates? = null
    var shape: Shape = RectangleShape
    var color: Color = Color.Transparent
    var onOpen: () -> Unit = {}

    /** Laid out, drawn, and nothing of it cut off by a parent or the window. */
    val isShown: Boolean
        get() {
            val coordinates = coordinates?.takeIf { it.isAttached } ?: return false
            if (coordinates.size.width == 0 || coordinates.size.height == 0) {
                return false
            }
            val size = coordinates.size.toSize()
            val whole = Rect(coordinates.localToWindow(Offset.Zero), coordinates.localToWindow(Offset(size.width, size.height)))
            val seen = coordinates.boundsInWindow()
            return abs(whole.width - seen.width) < 1f && abs(whole.height - seen.height) < 1f
        }
}

/**
 * The things on screen that screens open from, and for each the screen that grew out of it and how far it is grown,
 * so a screen opened again while it closes turns round from where it is.
 */
internal class ScreenOrigins {
    private val origins = HashMap<OpenedFrom, Origin>()
    private val screens = HashMap<OpenedFrom, Any>()
    private val progress = HashMap<OpenedFrom, Progress>()
    private var isNextCloseFaded = false

    fun register(from: OpenedFrom, origin: Origin) {
        origins[from] = origin
    }

    fun unregister(from: OpenedFrom, origin: Origin) {
        if (origins[from] === origin) {
            origins.remove(from)
        }
    }

    /**
     * [screen] opens from [from]: it starts as far grown, and as veiled, as one still closing there, which then shows
     * no more; with none, it is null.
     */
    fun takeOver(from: OpenedFrom, screen: Any): Progress? {
        isNextCloseFaded = false
        val start = progress[from]?.let { Progress(it.grown.coerceIn(0f, 1f), it.veil) }
        screens[from] = screen
        progress.remove(from)
        return start
    }

    fun isShowing(from: OpenedFrom, screen: Any): Boolean = screens[from] === screen

    fun report(from: OpenedFrom, screen: Any, grown: Float, veil: Float) {
        if (screens[from] === screen) {
            progress[from] = Progress(grown, veil)
        }
    }

    fun leave(from: OpenedFrom, screen: Any) {
        if (screens[from] === screen) {
            screens.remove(from)
            progress.remove(from)
        }
    }

    /** The next screen to close fades instead of shrinking: the app closes it, for a notification or a list gone. */
    fun fadeNextClose() {
        isNextCloseFaded = true
    }

    /** Whether the screen closing now fades, and it only: the app closes it. */
    fun takeFade(): Boolean {
        val isFaded = isNextCloseFaded
        isNextCloseFaded = false
        return isFaded
    }

    /** The thing [from], when it is on screen. */
    fun shown(from: OpenedFrom): Origin? = origins[from]?.takeIf { it.isShown }
}

/** How far a screen is grown, and how much of the thing it grows from still veils it. */
internal data class Progress(val grown: Float, val veil: Float)

internal val LocalScreenOrigins = staticCompositionLocalOf<ScreenOrigins?> { null }

/**
 * Makes this the thing the screen [from] opens from, drawn in [shape] on [color]; [onOpen] opens it, also when this
 * is tapped through the screen while it shrinks back into it. Outside the signed-in graph, as in previews, it does
 * nothing.
 */
@Composable
fun Modifier.screenOrigin(from: OpenedFrom, shape: Shape, color: Color, onOpen: () -> Unit): Modifier {
    val origins = LocalScreenOrigins.current ?: return this
    val layer = rememberGraphicsLayer()
    val origin = remember(layer) { Origin(layer) }
    SideEffect {
        origin.shape = shape
        origin.color = color
        origin.onOpen = onOpen
    }
    DisposableEffect(origins, from, origin) {
        origins.register(from, origin)
        onDispose { origins.unregister(from, origin) }
    }
    return this
        .onPlaced { origin.coordinates = it }
        .drawWithContent {
            layer.record { this@drawWithContent.drawContent() }
            drawLayer(layer)
        }
}

/* A screen grows with Material's slow spatial spring and shrinks back quicker, on an emphasized curve. */
private const val CLOSE_MS = 340
private val closeEasing = CubicBezierEasing(0.3f, 0f, 0.1f, 1f)

/* The copy of the tapped thing fades out in 240 ms as the screen grows; as it shrinks it fades in over its middle third. */
private const val VEIL_OUT_MS = 240
private const val VEIL_IN_DELAY_MS = 113
private const val VEIL_IN_MS = 114

/** Where a growing screen is: its own coordinates, and for the motion under way what it grows from, or that it fades. */
private class Reveal {
    var coordinates: LayoutCoordinates? = null
    var motionTo: EnterExitState? = null
    var origin: Origin? = null
    var isFaded = false
}

/**
 * A screen that grows out of the thing it opens [from] and shrinks back into it: it is clipped to that thing's box and
 * corners, growing to the full screen, with a copy of the thing on the thing's colour over it, which fades out as it
 * grows and back in as it shrinks, so at its smallest it looks exactly like the thing. The screen keeps its place and
 * size; only the clip moves. The back gesture shrinks it with the finger, and an interrupted motion turns round from
 * where it is. When the thing is not on screen, the screen fades instead. While it closes it takes no taps, but a tap
 * on the thing it shrinks into opens it again. Covered by a screen opened from it, and uncovered again, it stays
 * still: [isUnderTop] tells whether another screen is on top of it, so it leaves under that one rather than closing,
 * also by a back gesture.
 */
@Composable
internal fun AnimatedVisibilityScope.GrowingScreen(from: OpenedFrom, isUnderTop: () -> Boolean, content: @Composable () -> Unit) {
    val origins = checkNotNull(LocalScreenOrigins.current)
    val motion = MaterialTheme.motionScheme
    val reveal = remember { Reveal() }
    var isOpened by rememberSaveable { mutableStateOf(false) }
    val isUncovered = remember { isOpened }
    SideEffect { isOpened = true }
    val start = remember { origins.takeOver(from, reveal) }
    DisposableEffect(Unit) {
        onDispose { origins.leave(from, reveal) }
    }
    // Covered or uncovered, it does not move, so it adds nothing to the motion of the screen on top.
    val isCovered = transition.targetState == EnterExitState.PostExit && isUnderTop()
    val grown by transition.animateFloat(
        transitionSpec = {
            when {
                transition.isSeeking -> tween(CLOSE_MS, easing = LinearEasing)
                targetState == EnterExitState.Visible -> motion.slowSpatialSpec()
                else -> tween(CLOSE_MS, easing = closeEasing)
            }
        },
        label = "screen grown",
    ) { state ->
        when (state) {
            EnterExitState.PreEnter -> if (isUncovered) 1f else start?.grown ?: 0f
            EnterExitState.Visible -> 1f
            EnterExitState.PostExit -> if (isCovered) 1f else 0f
        }
    }
    val veil by transition.animateFloat(
        transitionSpec = {
            if (targetState == EnterExitState.Visible && !transition.isSeeking) {
                tween(VEIL_OUT_MS, easing = FastOutSlowInEasing)
            } else {
                tween(VEIL_IN_MS, delayMillis = VEIL_IN_DELAY_MS, easing = LinearEasing)
            }
        },
        label = "screen veil",
    ) { state ->
        when (state) {
            EnterExitState.PreEnter -> if (isUncovered) 0f else start?.veil ?: 1f
            EnterExitState.Visible -> 0f
            EnterExitState.PostExit -> if (isCovered) 0f else 1f
        }
    }
    val veilLayer = rememberGraphicsLayer()
    val isClosing = transition.targetState == EnterExitState.PostExit

    Box(
        modifier = Modifier
            .fillMaxSize()
            .onPlaced { reveal.coordinates = it }
            .graphicsLayer {
                val target = transition.targetState
                if (reveal.motionTo != target) {
                    reveal.motionTo = target
                    reveal.origin = null
                    val isStill = if (target == EnterExitState.PostExit) isCovered else isUncovered
                    // A screen shown without motion, as one restored, covered or uncovered, has nothing to grow from.
                    reveal.isFaded = isStill ||
                        transition.currentState == target ||
                        (target == EnterExitState.PostExit && origins.takeFade())
                }
                // The screen under a closing one may take a few frames to lay its thing out: it is looked for until
                // the veil starts to show.
                if (reveal.origin == null && !reveal.isFaded) {
                    reveal.origin = origins.shown(from)
                    reveal.isFaded = reveal.origin == null && (target != EnterExitState.PostExit || veil > 0f)
                }
                origins.report(from, reveal, grown, veil)
                val origin = reveal.origin
                val own = reveal.coordinates
                val source = origin?.coordinates
                if (!origins.isShowing(from, reveal)) {
                    alpha = 0f
                } else if (origin == null) {
                    alpha = 1f - veil
                    clip = false
                } else if (own != null && source != null && source.isAttached && grown < 1f) {
                    alpha = 1f
                    clip = true
                    shape = revealShape(own.localBoundingBoxOf(source, clipBounds = false), origin.shape, source, grown, size, this)
                } else {
                    alpha = 1f
                    clip = false
                }
            }
            .drawWithContent {
                drawContent()
                val origin = reveal.origin
                val own = reveal.coordinates
                val source = origin?.coordinates
                if (origin == null || veil <= 0f || own == null || source == null || !source.isAttached) {
                    return@drawWithContent
                }
                drawRect(origin.color.copy(alpha = origin.color.alpha * veil))
                val at = own.localBoundingBoxOf(source, clipBounds = false).topLeft
                veilLayer.record { drawLayer(origin.layer) }
                veilLayer.topLeft = IntOffset(at.x.toInt(), at.y.toInt())
                veilLayer.alpha = veil
                drawLayer(veilLayer)
            },
    ) {
        // In its own layer, so the clip and the veil never redraw the screen; opaque, as the screen it covers.
        Box(modifier = Modifier.fillMaxSize().graphicsLayer().background(MaterialTheme.colorScheme.surface)) {
            content()
        }
        if (isClosing) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures { position ->
                            val origin = reveal.origin ?: return@detectTapGestures
                            val own = reveal.coordinates ?: return@detectTapGestures
                            val source = origin.coordinates ?: return@detectTapGestures
                            if (source.isAttached && own.localBoundingBoxOf(source, clipBounds = false).contains(position)) {
                                origin.onOpen()
                            }
                        }
                    },
            )
        }
    }
}

/**
 * The clip [grown] from the thing's [box] in the screen (0) to the full screen of [size] (1), its corners from the
 * thing's [shape] at the thing's size to square.
 */
private fun revealShape(box: Rect, shape: Shape, source: LayoutCoordinates, grown: Float, size: Size, density: Density): Shape {
    val sourceSize = source.size.toSize()
    val half = sourceSize.minDimension / 2f
    val corners = if (shape is CornerBasedShape) {
        listOf(shape.topStart, shape.topEnd, shape.bottomEnd, shape.bottomStart).map { it.toPx(sourceSize, density).coerceAtMost(half) }
    } else {
        listOf(0f, 0f, 0f, 0f)
    }
    val scale = box.width / sourceSize.width
    val rect = lerp(box, Rect(Offset.Zero, size), grown)
    val shrink = (1f - grown) * scale
    return RevealShape(rect, corners[0] * shrink, corners[1] * shrink, corners[2] * shrink, corners[3] * shrink)
}

private data class RevealShape(
    val rect: Rect,
    val topLeft: Float,
    val topRight: Float,
    val bottomRight: Float,
    val bottomLeft: Float,
) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline = Outline.Rounded(
        RoundRect(rect, CornerRadius(topLeft), CornerRadius(topRight), CornerRadius(bottomRight), CornerRadius(bottomLeft)),
    )
}
