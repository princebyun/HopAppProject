package com.planbyun.hop

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.content.res.AssetManager
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.core.content.IntentCompat
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.JSObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.Locale
import java.util.UUID

@InvokeArg
class CreateSaveDocumentArgs {
    var suggestedName: String? = null
    var mimeType: String? = null
}

@InvokeArg
class WriteFileToUriArgs {
    var sourcePath: String? = null
    var contentUri: String? = null
}

@InvokeArg
class ReadUriToCacheArgs {
    var contentUri: String? = null
}

@InvokeArg
class PrintWebviewArgs {
    var title: String? = null
}

@InvokeArg
class OpenContentUriExternalArgs {
    var contentUri: String? = null
    var mimeType: String? = null
}

object AndroidUiText {
    private fun isKorean(): Boolean =
        Locale.getDefault().language.lowercase(Locale.ROOT).startsWith("ko")

    fun msg(ko: String, en: String): String = if (isKorean()) ko else en
}

data class PendingIntentItem(
    val uri: Uri,
    val writable: Boolean,
)

object PendingIntentStore {
    private val lock = Any()
    private val pendingItems = ArrayList<PendingIntentItem>()

    @Volatile
    var onPendingChanged: (() -> Unit)? = null

    fun enqueueFromIntent(intent: Intent?) {
        if (intent == null) return
        val item = when (intent.action) {
            Intent.ACTION_VIEW -> {
                val uri = intent.data ?: return
                val writable = (intent.flags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0
                PendingIntentItem(uri, writable)
            }
            Intent.ACTION_SEND -> {
                val uri = IntentCompat.getParcelableExtra(
                    intent,
                    Intent.EXTRA_STREAM,
                    Uri::class.java
                ) ?: return
                PendingIntentItem(uri, writable = false)
            }
            else -> null
        } ?: return

        synchronized(lock) {
            pendingItems.add(item)
        }
        onPendingChanged?.invoke()
    }

    fun drain(): List<PendingIntentItem> {
        synchronized(lock) {
            if (pendingItems.isEmpty()) return emptyList()
            val copy = ArrayList(pendingItems)
            pendingItems.clear()
            return copy
        }
    }
}

object AndroidDocumentStorage {
    private const val DOCS_STALE_THRESHOLD_MS = 12L * 60L * 60L * 1000L
    private const val STAGING_STALE_THRESHOLD_MS = 15L * 60L * 1000L

    fun cleanupStaleCacheDirs(cacheDir: File) {
        val now = System.currentTimeMillis()
        cleanupDirOlderThan(File(cacheDir, "android-docs"), now - DOCS_STALE_THRESHOLD_MS)
        cleanupDirOlderThan(File(cacheDir, "android-staging"), now - STAGING_STALE_THRESHOLD_MS)
    }

    private fun cleanupDirOlderThan(dir: File, cutoffMillis: Long) {
        val children = dir.listFiles() ?: return
        for (child in children) {
            if (child.lastModified() < cutoffMillis) {
                child.deleteRecursively()
            }
        }
    }

    fun tryPersistUriPermission(activity: Activity, uri: Uri, intentFlags: Int) {
        val rwFlags = intentFlags and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        val takeFlags = if (rwFlags != 0) rwFlags else Intent.FLAG_GRANT_READ_URI_PERMISSION
        try {
            activity.contentResolver.takePersistableUriPermission(uri, takeFlags)
        } catch (_: SecurityException) {
            // One-time share providers do not support persistable URI grants.
        }
    }

    fun canWriteDocumentUri(activity: Activity, uri: Uri, defaultWritable: Boolean = true): Boolean {
        if (!defaultWritable) return false
        try {
            if (DocumentsContract.isDocumentUri(activity, uri)) {
                activity.contentResolver.query(
                    uri,
                    arrayOf(DocumentsContract.Document.COLUMN_FLAGS),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val idx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS)
                        if (idx >= 0 && !cursor.isNull(idx)) {
                            val docFlags = cursor.getInt(idx)
                            return (docFlags and DocumentsContract.Document.FLAG_SUPPORTS_WRITE) != 0
                        }
                    }
                }
            }
        } catch (_: Exception) {
            // Non-DocumentsProvider URIs fall back to defaultWritable.
        }
        return defaultWritable
    }

    fun materializeUriToCache(activity: Activity, uri: Uri, writable: Boolean = true): JSObject {
        val docsRoot = File(activity.cacheDir, "android-docs").apply { mkdirs() }
        val docDir = File(docsRoot, UUID.randomUUID().toString()).apply { mkdirs() }

        val rawName = resolveDisplayName(activity, uri) ?: "document"
        val tempFile = File(docDir, "payload.tmp")
        activity.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(tempFile).use { out ->
                input.copyTo(out, DEFAULT_BUFFER_SIZE)
            }
        } ?: throw IllegalStateException(
            AndroidUiText.msg("문서 스트림을 열 수 없습니다: $uri", "Cannot open document stream: $uri")
        )

        val normalizedName = normalizeDocumentFileName(rawName, tempFile)
        val finalFile = File(docDir, normalizedName)
        if (!tempFile.renameTo(finalFile)) {
            tempFile.copyTo(finalFile, overwrite = true)
            tempFile.delete()
        }

        return JSObject().apply {
            put("cachePath", finalFile.absolutePath)
            put("contentUri", uri.toString())
            put("fileName", normalizedName)
            put("writable", writable)
        }
    }

    fun copyFileToContentUri(activity: Activity, sourceFile: File, uri: Uri) {
        val outStream = activity.contentResolver.openOutputStream(uri, "wt")
            ?: activity.contentResolver.openOutputStream(uri, "w")
            ?: throw IllegalStateException(
                AndroidUiText.msg(
                    "저장 대상 URI를 열 수 없습니다: $uri",
                    "Cannot open target URI for writing: $uri"
                )
            )
        outStream.use { out ->
            FileInputStream(sourceFile).use { input ->
                input.copyTo(out, DEFAULT_BUFFER_SIZE)
            }
            out.flush()
        }
    }

    fun openUriWithExternalChooser(activity: Activity, contentUri: String, mimeType: String) {
        val parsedUri = Uri.parse(contentUri)
        val clip = ClipData.newRawUri("", parsedUri)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(parsedUri, mimeType)
            clipData = clip
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(viewIntent, null).apply {
            clipData = clip
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(chooser)
    }

    fun extractPdfFontAsset(activity: Activity, fontFileName: String): File? {
        val outDir = File(activity.filesDir, "fonts/pdf").apply { mkdirs() }
        val targetFile = File(outDir, fontFileName)
        if (targetFile.isFile && targetFile.length() > 0L) {
            return outDir
        }
        val stream = openDirectAsset(activity.assets, "fonts/pdf/$fontFileName")
            ?: findAssetFile(activity.assets, "", fontFileName)?.let { activity.assets.open(it) }
            ?: return null

        val tempFile = File(outDir, "$fontFileName.tmp")
        stream.use { input ->
            FileOutputStream(tempFile).use { out ->
                input.copyTo(out, DEFAULT_BUFFER_SIZE)
            }
        }
        if (!tempFile.renameTo(targetFile)) {
            tempFile.copyTo(targetFile, overwrite = true)
            tempFile.delete()
        }
        return if (targetFile.isFile && targetFile.length() > 0L) outDir else null
    }

    private fun openDirectAsset(assets: AssetManager, path: String): InputStream? =
        try {
            assets.open(path)
        } catch (_: Exception) {
            null
        }

    fun resolveDisplayName(activity: Activity, uri: Uri): String? {
        try {
            activity.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
        } catch (_: Exception) {
            // Fallback to URI last path segment
        }
        return uri.lastPathSegment?.substringAfterLast('/')
    }

    private fun normalizeDocumentFileName(rawName: String, file: File): String {
        val sanitized = rawName
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n]"), "_")
            .trim()
            .ifBlank { "document" }
        val lower = sanitized.lowercase(Locale.ROOT)
        if (lower.endsWith(".hwp") || lower.endsWith(".hwpx")) {
            return sanitized
        }
        val detectedExt = detectExtensionFromMagic(file) ?: "hwp"
        return "$sanitized.$detectedExt"
    }

    private fun detectExtensionFromMagic(file: File): String? {
        val header = ByteArray(4)
        val read = FileInputStream(file).use { it.read(header) }
        if (read < 4) return null
        if (header[0] == 0xD0.toByte() &&
            header[1] == 0xCF.toByte() &&
            header[2] == 0x11.toByte() &&
            header[3] == 0xE0.toByte()
        ) {
            return "hwp"
        }
        if (header[0] == 0x50.toByte() &&
            header[1] == 0x4B.toByte() &&
            header[2] == 0x03.toByte() &&
            header[3] == 0x04.toByte()
        ) {
            return "hwpx"
        }
        return null
    }

    private fun findAssetFile(assets: AssetManager, dir: String, fileName: String): String? {
        val list = assets.list(dir) ?: return null
        for (entry in list) {
            val childPath = if (dir.isEmpty()) entry else "$dir/$entry"
            if (entry == fileName) return childPath
            val nested = findAssetFile(assets, childPath, fileName)
            if (nested != null) return nested
        }
        return null
    }
}
