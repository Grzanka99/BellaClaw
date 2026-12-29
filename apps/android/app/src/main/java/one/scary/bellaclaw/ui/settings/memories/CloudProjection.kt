package one.scary.bellaclaw.ui.settings.memories

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

// The memory cloud's maths, as the design draws it; the PWA's CloudProjection.ts is its twin. Lengths are dp.

private const val FOCAL = 3.9f
private const val FIT_WIDTH = 0.406f
private const val FIT_HEIGHT = 3.12f
private const val FIT_MARGIN = 40f
private const val CENTRE_LIFT = 12f
private const val ESSENTIAL_SCALE = 1.27f
private const val HIT_MIN = 19f
private const val HIT_SLACK = 5f
private const val MIN_ZOOM = 0.58f
private const val MAX_ZOOM = 2.4f
private const val YAW_PER_DP = 0.009f
private const val PITCH_PER_DP = 0.008f
private const val MAX_VELOCITY = 0.09f
private const val FRAME_MS = 1000f / 60f
private const val MIN_MOVE_MS = 4f
private const val COAST_DECAY = 0.94f
private const val COAST_STOP = 0.0005f
private const val COAST_WINDOW_MS = 90L
private const val DESIGN_COUNT = 60
private const val MIN_DOT_SCALE = 0.5f

/**
 * The view of the cloud: turned by [yaw] about the upright axis and tilted by [pitch], both in radians, scaled by
 * [zoom]. [velocity] is the yaw a coast adds per 60 Hz frame.
 */
class CloudCamera {
    var yaw = 0f
        private set
    var pitch = 0f
        private set
    var zoom = 1f
        private set
    var velocity = 0f
        private set
    private var lastMoveAt = Long.MIN_VALUE / 2

    /** A one-finger drag by [dx], [dy] dp at [timeMs]: turns and tilts, and sets the speed a release coasts at. */
    fun drag(dx: Float, dy: Float, timeMs: Long) {
        val turn = dx * YAW_PER_DP
        yaw += turn
        pitch -= dy * PITCH_PER_DP
        val elapsed = max((timeMs - lastMoveAt).toFloat(), MIN_MOVE_MS)
        velocity = (turn * FRAME_MS / elapsed).coerceIn(-MAX_VELOCITY, MAX_VELOCITY)
        lastMoveAt = timeMs
    }

    /** Two fingers moved [ratio] times as far apart. */
    fun pinch(ratio: Float) {
        zoom = (zoom * ratio).coerceIn(MIN_ZOOM, MAX_ZOOM)
        velocity = 0f
    }

    /** Whether a release at [timeMs] coasts: the last drag was moving just before it. */
    fun canCoast(timeMs: Long): Boolean = timeMs - lastMoveAt < COAST_WINDOW_MS && velocity != 0f

    /** Advances a coast by [elapsedMs]; false once it has stopped. */
    fun coast(elapsedMs: Float): Boolean {
        val frames = elapsedMs / FRAME_MS
        velocity *= COAST_DECAY.pow(frames)
        yaw += velocity * frames
        if (abs(velocity) <= COAST_STOP) {
            velocity = 0f
        }
        return velocity != 0f
    }

    fun stop() {
        velocity = 0f
    }
}

/**
 * Where the cloud's [size] facts land for one camera, from the canvas's top left: [x], [y], the [depth] (0.05 far to 1
 * near) that fades and sizes them, and the dot's [radius]. [order] holds the facts' indices from the farthest to the
 * nearest, the order they are drawn in. Filled by [project] and reused from frame to frame.
 */
class CloudProjection(val size: Int) {
    val x = FloatArray(size)
    val y = FloatArray(size)
    val depth = FloatArray(size)
    val radius = FloatArray(size)
    val order = IntArray(size) { it }
}

/**
 * How much smaller the dots are drawn for [count] facts: as designed up to the design's 60, then shrinking with the
 * square root of the count, so the cloud's ink stays about the same, down to half size.
 */
fun dotScale(count: Int): Float = sqrt(DESIGN_COUNT.toFloat() / maxOf(count, DESIGN_COUNT)).coerceAtLeast(MIN_DOT_SCALE)

/**
 * Projects the facts at [points] (x, y, z of each, one after another; [essential] per fact) for [camera] onto a canvas
 * [width] by [height], into [into]: rotated, seen in perspective and scaled so the cloud fits.
 */
fun project(points: FloatArray, essential: BooleanArray, camera: CloudCamera, width: Float, height: Float, into: CloudProjection) {
    val unit = camera.zoom * minOf(width * FIT_WIDTH, (height - FIT_MARGIN) / FIT_HEIGHT)
    val centreX = width / 2
    val centreY = height / 2 - CENTRE_LIFT
    val cosYaw = cos(camera.yaw)
    val sinYaw = sin(camera.yaw)
    val cosPitch = cos(camera.pitch)
    val sinPitch = sin(camera.pitch)
    val grow = sqrt(camera.zoom) * dotScale(into.size)
    for (index in 0 until into.size) {
        val px = points[index * 3]
        val py = points[index * 3 + 1]
        val pz = points[index * 3 + 2]
        val across = px * cosYaw + pz * sinYaw
        val toward = pz * cosYaw - px * sinYaw
        val near = toward * cosPitch + py * sinPitch
        val perspective = FOCAL / (FOCAL - near)
        val depth = (0.52f + near * 0.46f).coerceIn(0.05f, 1f)
        into.x[index] = centreX + unit * across * perspective
        into.y[index] = centreY + unit * (py * cosPitch - toward * sinPitch) * perspective
        into.depth[index] = depth
        into.radius[index] = (3 + 5 * depth) * (if (essential[index]) ESSENTIAL_SCALE else 1f) * grow
    }
    // Insertion sort: the order barely changes from one frame to the next, so this is close to one pass.
    val order = into.order
    for (sorted in 1 until into.size) {
        val moving = order[sorted]
        var slot = sorted
        while (slot > 0 && into.depth[order[slot - 1]] > into.depth[moving]) {
            order[slot] = order[slot - 1]
            slot--
        }
        order[slot] = moving
    }
}

/** The index of the fact a tap at [x], [y] picks: the nearest dot, the front one of a tie, if the tap is close enough; else -1. */
fun hitTest(projection: CloudProjection, x: Float, y: Float): Int {
    var best = -1
    var bestDistance = Float.POSITIVE_INFINITY
    for (position in projection.size - 1 downTo 0) {
        val index = projection.order[position]
        val distance = hypot(x - projection.x[index], y - projection.y[index])
        if (distance < bestDistance) {
            best = index
            bestDistance = distance
        }
    }
    if (bestDistance >= max(HIT_MIN, projection.radius[best] + HIT_SLACK)) {
        return -1
    }
    return best
}
