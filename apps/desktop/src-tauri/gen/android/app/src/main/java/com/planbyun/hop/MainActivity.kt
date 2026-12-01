package com.planbyun.hop

import android.content.Intent
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.lang.ref.WeakReference
import kotlin.math.roundToInt

class MainActivity : TauriActivity() {
    override val handleBackNavigation: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        if (savedInstanceState == null) {
            PendingIntentStore.enqueueFromIntent(intent)
        }
        super.onCreate(savedInstanceState)

        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            val imeOpen = windowInsets.isVisible(WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val top = (insets.top / density).roundToInt()
            val bottom = (insets.bottom / density).roundToInt()
            val left = (insets.left / density).roundToInt()
            val right = (insets.right / density).roundToInt()
            updateInsetCss(top, bottom, left, right, imeOpen)
            ViewCompat.onApplyWindowInsets(view, windowInsets)
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val webView = activeWebView
                    if (webView == null) {
                        finish()
                        return
                    }
                    webView.evaluateJavascript(
                        "(function(){return typeof window.__hopHandleAndroidBack==='function'?Boolean(window.__hopHandleAndroidBack()):false;})()"
                    ) { result ->
                        if (result != "true") {
                            runOnUiThread {
                                isEnabled = false
                                onBackPressedDispatcher.onBackPressed()
                                isEnabled = true
                            }
                        }
                    }
                }
            }
        )
    }

    override fun onNewIntent(intent: Intent) {
        setIntent(intent)
        PendingIntentStore.enqueueFromIntent(intent)
        super.onNewIntent(intent)
    }

    override fun onDestroy() {
        val current = activeWebView
        if (current == null || current.context === this) {
            activeWebViewRef = null
        }
        lastInsetsKey = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        private var activeWebViewRef: WeakReference<WebView>? = null

        val activeWebView: WebView?
            get() = activeWebViewRef?.get()

        @Volatile
        private var latestInsetsScript: String? = null

        @Volatile
        private var lastInsetsKey: String? = null

        fun attachWebView(webView: WebView) {
            activeWebViewRef = WeakReference(webView)
            val script = latestInsetsScript ?: return
            webView.post {
                webView.evaluateJavascript(script, null)
            }
        }

        private fun updateInsetCss(
            top: Int,
            bottom: Int,
            left: Int,
            right: Int,
            imeOpen: Boolean,
        ) {
            val key = "$top:$bottom:$left:$right:$imeOpen"
            if (key == lastInsetsKey) return
            lastInsetsKey = key

            val imeFlag = if (imeOpen) "true" else "false"
            val script = buildString {
                append("(function(){var root=document.documentElement;if(!root||!root.style)return;")
                append("var s=root.style;")
                append("s.setProperty('--android-inset-top','${top}px');")
                append("s.setProperty('--android-inset-bottom','${bottom}px');")
                append("s.setProperty('--android-inset-left','${left}px');")
                append("s.setProperty('--android-inset-right','${right}px');")
                append("var prev=root.dataset.imeOpen;")
                append("root.dataset.imeOpen='${imeFlag}';")
                append("if(prev!=='${imeFlag}'){")
                append("window.dispatchEvent(new CustomEvent('hop-ime-visibility',{detail:{open:${imeFlag}}}));")
                append("}})();")
            }
            latestInsetsScript = script
            val webView = activeWebView ?: return
            webView.post {
                webView.evaluateJavascript(script, null)
            }
        }
    }
}
