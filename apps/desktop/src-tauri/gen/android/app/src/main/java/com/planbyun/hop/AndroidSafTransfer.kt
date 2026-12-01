package com.planbyun.hop

import android.app.Activity
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID

/**
 * Safe SAF file writer that validates the staged source file up front,
 * backs up existing URI bytes when readable, prefers non-truncating "rw"
 * overwrite + truncate + fsync, and rolls back on write failure.
 */
object AndroidSafTransfer {
    fun copyFileToContentUri(activity: Activity, sourceFile: File, uri: Uri) {
        val expectedLength = validateSourceFile(sourceFile)
        val backupFile = captureExistingUriBackup(activity, uri)
        try {
            if (!tryWriteViaRwDescriptor(activity, sourceFile, expectedLength, uri)) {
                writeViaOutputStream(activity, sourceFile, expectedLength, uri)
            }
        } catch (writeError: Throwable) {
            if (backupFile != null) {
                try {
                    restoreBackupToUri(activity, backupFile, uri)
                } catch (rollbackError: Throwable) {
                    writeError.addSuppressed(rollbackError)
                }
            }
            throw writeError
        } finally {
            backupFile?.delete()
        }
    }

    private fun validateSourceFile(sourceFile: File): Long {
        if (!sourceFile.isFile || !sourceFile.canRead()) {
            throw IOException(
                AndroidUiText.msg(
                    "저장할 임시 파일을 읽을 수 없습니다: ${sourceFile.name}",
                    "Cannot read staged file for saving: ${sourceFile.name}",
                )
            )
        }
        val length = sourceFile.length()
        if (length <= 0L) {
            throw IOException(
                AndroidUiText.msg(
                    "저장할 파일 내용이 비어 있어 저장을 중단했습니다.",
                    "Aborted saving because staged file is empty.",
                )
            )
        }
        return length
    }

    private fun captureExistingUriBackup(activity: Activity, uri: Uri): File? {
        val stagingDir = File(activity.cacheDir, "android-staging").apply { mkdirs() }
        val backupFile = File(stagingDir, "saf-backup-${UUID.randomUUID()}.tmp")
        return try {
            val copied = activity.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(backupFile).use { out ->
                    input.copyTo(out, DEFAULT_BUFFER_SIZE)
                }
            } ?: 0L
            if (copied > 0L) backupFile else {
                backupFile.delete()
                null
            }
        } catch (_: Throwable) {
            backupFile.delete()
            null
        }
    }

    private fun tryWriteViaRwDescriptor(
        activity: Activity,
        sourceFile: File,
        expectedLength: Long,
        uri: Uri,
    ): Boolean {
        val pfd: ParcelFileDescriptor = try {
            activity.contentResolver.openFileDescriptor(uri, "rw") ?: return false
        } catch (_: Throwable) {
            return false
        }

        pfd.use { descriptor ->
            FileOutputStream(descriptor.fileDescriptor).use { out ->
                val channel = out.channel
                try {
                    channel.position(0L)
                } catch (_: Throwable) {
                    return false
                }
                val written = FileInputStream(sourceFile).use { input ->
                    input.copyTo(out, DEFAULT_BUFFER_SIZE)
                }
                if (written != expectedLength) {
                    throw IOException(
                        AndroidUiText.msg(
                            "저장 바이트 수가 일치하지 않습니다 ($written / $expectedLength)",
                            "Incomplete SAF write ($written / $expectedLength bytes)",
                        )
                    )
                }
                out.flush()
                channel.truncate(written)
                channel.force(true)
            }
        }
        return true
    }

    private fun writeViaOutputStream(
        activity: Activity,
        sourceFile: File,
        expectedLength: Long,
        uri: Uri,
    ) {
        val outStream = activity.contentResolver.openOutputStream(uri, "wt")
            ?: activity.contentResolver.openOutputStream(uri, "w")
            ?: throw IllegalStateException(
                AndroidUiText.msg(
                    "저장 대상 URI를 열 수 없습니다: $uri",
                    "Cannot open target URI for writing: $uri",
                )
            )
        outStream.use { out ->
            val written = FileInputStream(sourceFile).use { input ->
                input.copyTo(out, DEFAULT_BUFFER_SIZE)
            }
            if (written != expectedLength) {
                throw IOException(
                    AndroidUiText.msg(
                        "저장 바이트 수가 일치하지 않습니다 ($written / $expectedLength)",
                        "Incomplete SAF write ($written / $expectedLength bytes)",
                    )
                )
            }
            out.flush()
        }
    }

    private fun restoreBackupToUri(activity: Activity, backupFile: File, uri: Uri) {
        val backupLength = backupFile.length()
        if (backupLength <= 0L) return
        if (!tryWriteViaRwDescriptor(activity, backupFile, backupLength, uri)) {
            writeViaOutputStream(activity, backupFile, backupLength, uri)
        }
    }
}
