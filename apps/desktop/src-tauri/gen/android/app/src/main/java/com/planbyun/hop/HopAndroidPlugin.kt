package com.planbyun.hop

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

@TauriPlugin
class HopAndroidPlugin(private val activity: Activity) : Plugin(activity) {
    private val ioExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var webViewRef: WebView? = null

    override fun load(webView: WebView) {
        webViewRef = webView
        MainActivity.attachWebView(webView)
        PendingIntentStore.onPendingChanged = {
            dispatchOpenDocsEvent()
        }
        ioExecutor.execute {
            AndroidDocumentStorage.cleanupStaleCacheDirs(activity.cacheDir)
        }
    }

    @Command
    fun pickDocument(invoke: Invoke) {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                )
            }
            startActivityForResult(invoke, intent, "onPickDocumentResult")
        } catch (ex: Exception) {
            invoke.reject(
                ex.message ?: AndroidUiText.msg("문서 선택기를 열지 못했습니다", "Failed to open document picker")
            )
        }
    }

    @ActivityCallback
    fun onPickDocumentResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_CANCELED) {
            invoke.resolve(JSObject().put("doc", JSONObject.NULL))
            return
        }
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject(AndroidUiText.msg("문서 선택에 실패했습니다", "Document selection failed"))
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            invoke.resolve(JSObject().put("doc", JSONObject.NULL))
            return
        }

        val flags = result.data?.flags ?: 0
        AndroidDocumentStorage.tryPersistUriPermission(activity, uri, flags)

        ioExecutor.execute {
            try {
                val writable = AndroidDocumentStorage.canWriteDocumentUri(activity, uri)
                val docObj = AndroidDocumentStorage.materializeUriToCache(activity, uri, writable)
                invoke.resolve(JSObject().put("doc", docObj))
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("선택한 문서를 읽지 못했습니다", "Failed to read selected document")
                )
            }
        }
    }

    @Command
    fun createSaveDocument(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(CreateSaveDocumentArgs::class.java)
            val suggestedName = args.suggestedName?.takeIf { it.isNotBlank() } ?: "document.hwp"
            val mimeType = args.mimeType?.takeIf { it.isNotBlank() } ?: "application/x-hwp"

            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mimeType
                putExtra(Intent.EXTRA_TITLE, suggestedName)
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                )
            }
            startActivityForResult(invoke, intent, "onCreateSaveDocumentResult")
        } catch (ex: Exception) {
            invoke.reject(
                ex.message ?: AndroidUiText.msg("저장 위치 선택기를 열지 못했습니다", "Failed to open save picker")
            )
        }
    }

    @ActivityCallback
    fun onCreateSaveDocumentResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_CANCELED) {
            invoke.resolve(JSObject().put("doc", JSONObject.NULL))
            return
        }
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject(AndroidUiText.msg("저장 위치 선택에 실패했습니다", "Save location selection failed"))
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            invoke.resolve(JSObject().put("doc", JSONObject.NULL))
            return
        }

        val flags = result.data?.flags ?: 0
        AndroidDocumentStorage.tryPersistUriPermission(activity, uri, flags)

        val fileName = AndroidDocumentStorage.resolveDisplayName(activity, uri) ?: "document.hwp"
        val docObj = JSObject().apply {
            put("contentUri", uri.toString())
            put("fileName", fileName)
        }
        invoke.resolve(JSObject().put("doc", docObj))
    }

    @Command
    fun writeFileToUri(invoke: Invoke) {
        val args = invoke.parseArgs(WriteFileToUriArgs::class.java)
        val sourcePath = args.sourcePath
        val contentUri = args.contentUri
        if (sourcePath.isNullOrBlank() || contentUri.isNullOrBlank()) {
            invoke.reject(
                AndroidUiText.msg("sourcePath와 contentUri가 필요합니다", "sourcePath and contentUri are required")
            )
            return
        }

        ioExecutor.execute {
            try {
                val sourceFile = File(sourcePath)
                if (!sourceFile.isFile) {
                    invoke.reject(
                        AndroidUiText.msg(
                            "임시 저장 파일을 찾을 수 없습니다: $sourcePath",
                            "Staged save file not found: $sourcePath"
                        )
                    )
                    return@execute
                }
                AndroidDocumentStorage.copyFileToContentUri(activity, sourceFile, Uri.parse(contentUri))
                invoke.resolve(JSObject().put("ok", true))
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("파일 저장에 실패했습니다", "Failed to save file")
                )
            }
        }
    }

    @Command
    fun exitApp(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                invoke.resolve(JSObject().put("ok", true))
                activity.finishAndRemoveTask()
            } catch (_: Exception) {
                activity.finish()
            }
        }
    }

    @Command
    fun readUriToCache(invoke: Invoke) {
        val args = invoke.parseArgs(ReadUriToCacheArgs::class.java)
        val contentUri = args.contentUri
        if (contentUri.isNullOrBlank()) {
            invoke.reject(AndroidUiText.msg("contentUri가 필요합니다", "contentUri is required"))
            return
        }

        ioExecutor.execute {
            try {
                val uri = Uri.parse(contentUri)
                val writable = AndroidDocumentStorage.canWriteDocumentUri(activity, uri)
                val docObj = AndroidDocumentStorage.materializeUriToCache(activity, uri, writable)
                invoke.resolve(docObj)
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("문서 URI를 읽지 못했습니다", "Failed to read document URI")
                )
            }
        }
    }

    @Command
    fun takePendingOpenDocs(invoke: Invoke) {
        val items = PendingIntentStore.drain()
        if (items.isEmpty()) {
            invoke.resolve(JSObject().put("docs", JSArray()))
            return
        }

        ioExecutor.execute {
            try {
                val docs = JSArray()
                for (item in items) {
                    try {
                        val writable = AndroidDocumentStorage.canWriteDocumentUri(
                            activity,
                            item.uri,
                            defaultWritable = item.writable
                        )
                        docs.put(AndroidDocumentStorage.materializeUriToCache(activity, item.uri, writable))
                    } catch (_: Exception) {
                        // Ignore unreadable intent URI if temporary grant was revoked.
                    }
                }
                invoke.resolve(JSObject().put("docs", docs))
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("외부 파일 열기 준비에 실패했습니다", "Failed to prepare external file")
                )
            }
        }
    }

    @Command
    fun printCurrentWebview(invoke: Invoke) {
        val args = invoke.parseArgs(PrintWebviewArgs::class.java)
        val title = args.title?.takeIf { it.isNotBlank() } ?: "HOP"
        val webView = webViewRef ?: MainActivity.activeWebView
        if (webView == null) {
            invoke.reject(AndroidUiText.msg("인쇄할 WebView를 찾을 수 없습니다", "WebView not available for printing"))
            return
        }

        activity.runOnUiThread {
            try {
                val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val adapter = webView.createPrintDocumentAdapter(title)
                printManager.print(title, adapter, PrintAttributes.Builder().build())
                invoke.resolve(JSObject().put("ok", true))
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("인쇄 대화상자를 열지 못했습니다", "Failed to open print dialog")
                )
            }
        }
    }

    @Command
    fun openContentUriExternal(invoke: Invoke) {
        val args = invoke.parseArgs(OpenContentUriExternalArgs::class.java)
        val contentUri = args.contentUri
        val mimeType = args.mimeType?.takeIf { it.isNotBlank() } ?: "application/pdf"
        if (contentUri.isNullOrBlank()) {
            invoke.reject(AndroidUiText.msg("contentUri가 필요합니다", "contentUri is required"))
            return
        }

        activity.runOnUiThread {
            try {
                AndroidDocumentStorage.openUriWithExternalChooser(activity, contentUri, mimeType)
                invoke.resolve(JSObject().put("ok", true))
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("내보낸 파일을 열 수 없습니다", "Failed to open exported file")
                )
            }
        }
    }

    @Command
    fun ensurePdfFontExtracted(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val outDir = AndroidDocumentStorage.extractPdfFontAsset(activity, PDF_FONT_FILE_NAME)
                val result = JSObject()
                result.put("dirPath", outDir?.absolutePath ?: JSONObject.NULL)
                invoke.resolve(result)
            } catch (ex: Exception) {
                invoke.reject(
                    ex.message ?: AndroidUiText.msg("PDF 글꼴 추출에 실패했습니다", "Failed to extract PDF font")
                )
            }
        }
    }

    private fun dispatchOpenDocsEvent() {
        val webView = webViewRef ?: MainActivity.activeWebView ?: return
        activity.runOnUiThread {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('hop-android-open-docs'));",
                null
            )
        }
    }

    companion object {
        private const val PDF_FONT_FILE_NAME = "NotoSansKR-Regular.ttf"
    }
}
