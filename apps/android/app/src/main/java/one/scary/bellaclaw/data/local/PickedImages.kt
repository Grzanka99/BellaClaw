package one.scary.bellaclaw.data.local

import android.content.Context
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import one.scary.bellaclaw.BuildConfig

/** A picked file's type and size in bytes (-1 when the provider does not say). */
class PickedFile(val mimeType: String, val size: Long)

/** Reads images picked with the photo picker or pasted; [ContentPickedImages] in the app, a fake in tests. */
interface PickedImages {
    /** The type and size of the file at [uri], or null when it cannot be read. */
    suspend fun describe(uri: String): PickedFile?

    /** The first [limit] bytes of the file at [uri] (all of them when it is shorter), or null when it cannot be read. */
    suspend fun read(uri: String, limit: Int): ByteArray?

    /** Copies the first [limit] bytes of the file at [uri] to a file of the app and answers its uri, or null when it cannot be read. */
    suspend fun copy(uri: String, limit: Int): String?
}

/**
 * Reads picked images through [context]'s resolver; the photo picker's grant lasts as long as the process.
 * Copies are in the image cache's directory as a folder of no account, so `ImageCache.keepOnly` deletes them
 * at the next start or session change.
 */
class ContentPickedImages(private val context: Context) : PickedImages {
    private val resolver = context.contentResolver

    override suspend fun describe(uri: String): PickedFile? = withContext(Dispatchers.IO) {
        try {
            val type = resolver.getType(uri.toUri()) ?: return@withContext null
            val size = resolver.openAssetFileDescriptor(uri.toUri(), "r")?.use { it.length } ?: return@withContext null
            PickedFile(type, size)
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }

    override suspend fun read(uri: String, limit: Int): ByteArray? = withContext(Dispatchers.IO) {
        try {
            resolver.openInputStream(uri.toUri())?.use { it.readNBytes(limit) }
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }

    override suspend fun copy(uri: String, limit: Int): String? = withContext(Dispatchers.IO) {
        val bytes = read(uri, limit) ?: return@withContext null
        try {
            // The provider tells a file's type by its extension.
            val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver.getType(uri.toUri()))
            val file = File(context.cacheDir, "images/pasted/${UUID.randomUUID()}.$extension")
            file.parentFile?.mkdirs()
            file.writeBytes(bytes)
            FileProvider.getUriForFile(context, "${BuildConfig.APPLICATION_ID}.files", file).toString()
        } catch (_: IOException) {
            null
        }
    }
}
