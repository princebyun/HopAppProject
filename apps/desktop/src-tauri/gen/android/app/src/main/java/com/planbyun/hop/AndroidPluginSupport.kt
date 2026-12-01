package com.planbyun.hop

import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat
import app.tauri.annotation.InvokeArg
import java.util.Locale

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
