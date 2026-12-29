package one.scary.bellaclaw.ui.settings.memories

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudProjectionTest {
    private val width = 412f
    private val height = 500f

    private fun projected(points: FloatArray, essential: BooleanArray, camera: CloudCamera = CloudCamera()) =
        CloudProjection(essential.size).also { project(points, essential, camera, width, height, it) }

    @Test
    fun `a fact at the origin lands in the middle, lifted a little`() {
        val projection = projected(floatArrayOf(0f, 0f, 0f), booleanArrayOf(false))

        assertEquals(206f, projection.x[0], 0.001f)
        assertEquals(238f, projection.y[0], 0.001f)
        assertEquals(0.52f, projection.depth[0], 0.001f)
    }

    @Test
    fun `turning a quarter brings a fact from the right to the front, larger`() {
        val camera = CloudCamera()
        val before = projected(floatArrayOf(1f, 0f, 0f), booleanArrayOf(false), camera)
        assertTrue(before.x[0] > 206f)
        // A drag of a quarter turn's width: 0.009 radians per dp.
        camera.drag((-Math.PI / 2 / 0.009).toFloat(), 0f, 0)

        val after = projected(floatArrayOf(1f, 0f, 0f), booleanArrayOf(false), camera)

        assertEquals(206f, after.x[0], 0.01f)
        assertEquals(0.98f, after.depth[0], 0.001f)
        assertTrue(after.radius[0] > before.radius[0])
    }

    @Test
    fun `an essential dot is larger than a plain one at the same depth`() {
        val projection = projected(floatArrayOf(0f, 0f, 0f, 0f, 0f, 0f), booleanArrayOf(false, true))

        assertEquals(5.6f, projection.radius[0], 0.001f)
        assertEquals(5.6f * 1.27f, projection.radius[1], 0.001f)
    }

    @Test
    fun `dots shrink above sixty facts, down to half size`() {
        assertEquals(1f, dotScale(1), 0f)
        assertEquals(1f, dotScale(60), 0f)
        assertEquals(0.707f, dotScale(120), 0.001f)
        assertEquals(0.5f, dotScale(240), 0.001f)
        assertEquals(0.5f, dotScale(1000), 0f)
    }

    @Test
    fun `the drawing order runs from the farthest to the nearest`() {
        val projection = projected(floatArrayOf(0f, 0f, 0.8f, 0f, 0f, -0.8f, 0f, 0f, 0f), booleanArrayOf(false, false, false))

        assertArrayEquals(intArrayOf(1, 2, 0), projection.order)
    }

    @Test
    fun `a tap picks the nearest dot within reach and nothing far away`() {
        val projection = projected(floatArrayOf(-0.5f, 0f, 0f, 0.5f, 0f, 0f), booleanArrayOf(false, false))

        assertEquals(0, hitTest(projection, projection.x[0] + 10f, projection.y[0] - 10f))
        assertEquals(1, hitTest(projection, projection.x[1], projection.y[1] + 18f))
        assertEquals(-1, hitTest(projection, projection.x[1], projection.y[1] + 30f))
    }

    @Test
    fun `of two dots on one spot a tap picks the front one`() {
        val projection = projected(floatArrayOf(0f, 0f, -0.5f, 0f, 0f, 0.5f), booleanArrayOf(false, false))
        projection.x[0] = 100f
        projection.y[0] = 100f
        projection.x[1] = 100f
        projection.y[1] = 100f

        assertEquals(1, hitTest(projection, 100f, 100f))
    }
}
