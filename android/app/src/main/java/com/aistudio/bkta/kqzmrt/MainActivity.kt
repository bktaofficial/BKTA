package com.aistudio.bkta.kqzmrt

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.aistudio.bkta.kqzmrt.databinding.ActivityMainBinding
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var cameraPhotoUri: Uri? = null
    private var isPageLoaded = false
    @Volatile
    private var lastKnownBuildId: String? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        if (result.resultCode != RESULT_OK) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris = mutableListOf<Uri>()
        if (data?.clipData != null) {
            val count = data.clipData!!.itemCount
            for (i in 0 until count) {
                uris.add(data.clipData!!.getItemAt(i).uri)
            }
        } else if (data?.data != null) {
            uris.add(data.data!!)
        } else if (cameraPhotoUri != null) {
            uris.add(cameraPhotoUri!!)
        }

        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        // Proceed with chooser regardless; gallery remains available if camera denied
        openMediaChooser(null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        super.onCreate(savedInstanceState)

        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        splashScreen.setKeepOnScreenCondition { !isPageLoaded && isNetworkAvailable() }

        setupSwipeRefresh()
        setupWebView()
        setupBackNavigation()
        setupOfflineRetry()

        val initialUrl = resolveStartUrl(intent)
        if (isNetworkAvailable()) {
            showOfflineOverlay(false)
            binding.webView.loadUrl(initialUrl)
        } else {
            isPageLoaded = true
            showOfflineOverlay(true)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLinkUrl = resolveDeepLinkOnly(intent)
        if (deepLinkUrl != null) {
            binding.webView.loadUrl(deepLinkUrl)
        }
    }

    override fun onResume() {
        super.onResume()
        if (isNetworkAvailable()) {
            checkForSoftwareUpdate()
        }
    }

    private fun checkForSoftwareUpdate() {
        Thread {
            try {
                val baseUrl = BuildConfig.BKTA_BASE_URL.trimEnd('/')
                val conn = (URL("$baseUrl/api/app-version").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 5000
                    readTimeout = 5000
                    useCaches = false
                    setRequestProperty("Cache-Control", "no-cache")
                }
                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(body)
                    val latestBuildId = json.optString("buildId", "").trim()
                    if (latestBuildId.isNotEmpty()) {
                        val previous = lastKnownBuildId
                        lastKnownBuildId = latestBuildId
                        if (previous != null && previous != latestBuildId) {
                            runOnUiThread {
                                binding.webView.clearCache(false)
                                binding.webView.reload()
                                Toast.makeText(
                                    this,
                                    "BKTA App updated to latest live version.",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        }
                    }
                }
                conn.disconnect()
            } catch (_: Exception) {
                // Non-fatal; WebView continues working normally with Firestore real-time sync
            }
        }.start()
    }

    private fun resolveStartUrl(intent: Intent?): String {
        return resolveDeepLinkOnly(intent) ?: BuildConfig.BKTA_BASE_URL
    }

    private fun resolveDeepLinkOnly(intent: Intent?): String? {
        val data = intent?.data ?: return null
        val host = data.host?.lowercase(Locale.ROOT) ?: return null
        val allowedHosts = setOf(
            BuildConfig.BKTA_CUSTOM_DOMAIN.lowercase(Locale.ROOT),
            "bktalentagency.com",
            Uri.parse(BuildConfig.BKTA_BASE_URL).host?.lowercase(Locale.ROOT) ?: ""
        )
        return if (host in allowedHosts) data.toString() else null
    }

    private fun setupSwipeRefresh() {
        binding.swipeRefresh.setColorSchemeColors(
            ContextCompat.getColor(this, R.color.bkta_gold),
            ContextCompat.getColor(this, R.color.bkta_gold_bright)
        )
        binding.swipeRefresh.setProgressBackgroundColorSchemeColor(
            ContextCompat.getColor(this, R.color.bkta_obsidian_elevated)
        )
        binding.swipeRefresh.setOnRefreshListener {
            if (isNetworkAvailable()) {
                showOfflineOverlay(false)
                binding.webView.reload()
            } else {
                binding.swipeRefresh.isRefreshing = false
                showOfflineOverlay(true)
            }
        }
        binding.webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            binding.swipeRefresh.isEnabled = scrollY == 0
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val settings = binding.webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.setSupportMultipleWindows(true)
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.cacheMode = if (isNetworkAvailable()) {
            WebSettings.LOAD_DEFAULT
        } else {
            WebSettings.LOAD_CACHE_ELSE_NETWORK
        }

        // Remove WebView "; wv" marker so Google Sign-In & Firebase Auth work cleanly
        val defaultUa = settings.userAgentString ?: ""
        settings.userAgentString = defaultUa.replace("; wv", "")

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(binding.webView, true)

        binding.webView.addJavascriptInterface(BktaJsBridge(), "BktaAndroid")

        binding.webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                binding.progressBar.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                isPageLoaded = true
                binding.progressBar.visibility = View.GONE
                binding.swipeRefresh.isRefreshing = false
                showOfflineOverlay(false)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true && !isNetworkAvailable()) {
                    isPageLoaded = true
                    binding.swipeRefresh.isRefreshing = false
                    showOfflineOverlay(true)
                }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url?.toString() ?: return false
                return handleExternalOrSpecialUrl(url)
            }
        }

        binding.webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                binding.progressBar.progress = newProgress
                if (newProgress >= 100) {
                    binding.progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val hasCameraPerm = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED

                if (!hasCameraPerm) {
                    pendingAcceptTypes = fileChooserParams?.acceptTypes
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    openMediaChooser(fileChooserParams?.acceptTypes)
                }
                return true
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val result = view?.hitTestResult
                val targetUrl = result?.extra
                if (!targetUrl.isNullOrBlank()) {
                    if (isOAuthOrPaymentUrl(targetUrl)) {
                        openCustomTab(targetUrl)
                    } else {
                        handleExternalOrSpecialUrl(targetUrl)
                    }
                    return false
                }

                // Fallback popup WebView to capture dynamic window.open OAuth URLs
                val popupWebView = WebView(this@MainActivity)
                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        v: WebView?,
                        req: WebResourceRequest?
                    ): Boolean {
                        val url = req?.url?.toString() ?: return false
                        if (isOAuthOrPaymentUrl(url)) {
                            openCustomTab(url)
                        } else if (!handleExternalOrSpecialUrl(url)) {
                            binding.webView.loadUrl(url)
                        }
                        popupWebView.destroy()
                        return true
                    }
                }
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        binding.webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.startsWith("data:") || url.startsWith("blob:")) {
                saveDataUrlFile(url, contentDisposition, mimeType)
            } else {
                try {
                    val request = DownloadManager.Request(Uri.parse(url))
                    request.setMimeType(mimeType)
                    request.addRequestHeader("User-Agent", userAgent)
                    val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                    request.setTitle(filename)
                    request.setDescription("Downloading from BKTA Portal")
                    request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                    )
                    request.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS,
                        filename
                    )
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.enqueue(request)
                    Toast.makeText(this, "Downloading $filename...", Toast.LENGTH_SHORT).show()
                } catch (_: Exception) {
                    openExternalIntent(url)
                }
            }
        }
    }

    private var pendingAcceptTypes: Array<String>? = null

    private fun openMediaChooser(acceptTypes: Array<String>?) {
        val types = acceptTypes ?: pendingAcceptTypes
        pendingAcceptTypes = null

        val acceptsVideo = types?.any { it.contains("video", ignoreCase = true) } == true
        val acceptsImage = types?.any { it.contains("image", ignoreCase = true) } != false

        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = when {
                acceptsVideo && acceptsImage -> "*/*"
                acceptsVideo -> "video/*"
                else -> "image/*"
            }
            if (acceptsVideo && acceptsImage) {
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
            }
        }

        val initialIntents = mutableListOf<Intent>()
        if (acceptsImage && ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.CAMERA
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            try {
                val timeStamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
                val photoFile = File.createTempFile("BKTA_${timeStamp}_", ".jpg", cacheDir)
                val uri = FileProvider.getUriForFile(
                    this,
                    "${BuildConfig.APPLICATION_ID}.fileprovider",
                    photoFile
                )
                cameraPhotoUri = uri
                val captureIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                }
                initialIntents.add(captureIntent)
            } catch (_: Exception) {
                cameraPhotoUri = null
            }
        }

        val chooser = Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, contentIntent)
            putExtra(Intent.EXTRA_TITLE, "Select Photo, CNIC or Video")
            if (initialIntents.isNotEmpty()) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, initialIntents.toTypedArray())
            }
        }
        fileChooserLauncher.launch(chooser)
    }

    private fun handleExternalOrSpecialUrl(url: String): Boolean {
        val uri = Uri.parse(url)
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: ""
        val host = uri.host?.lowercase(Locale.ROOT) ?: ""

        if (scheme == "tel" || scheme == "mailto" || scheme == "whatsapp" || scheme == "geo" || scheme == "intent") {
            openExternalIntent(url)
            return true
        }

        if (host == "wa.me" || host == "api.whatsapp.com" ||
            host == "maps.google.com" || host == "www.google.com" && (uri.path?.startsWith("/maps") == true)
        ) {
            openExternalIntent(url)
            return true
        }

        val internalHosts = setOf(
            BuildConfig.BKTA_CUSTOM_DOMAIN.lowercase(Locale.ROOT),
            "bktalentagency.com",
            Uri.parse(BuildConfig.BKTA_BASE_URL).host?.lowercase(Locale.ROOT) ?: ""
        )
        if (host in internalHosts || host.endsWith(".firebaseapp.com")) {
            return false
        }

        // Open external social links, developer docs, or third-party payment redirects in Custom Tabs
        if (scheme == "http" || scheme == "https") {
            openCustomTab(url)
            return true
        }

        return false
    }

    private fun isOAuthOrPaymentUrl(url: String): Boolean {
        val host = Uri.parse(url).host?.lowercase(Locale.ROOT) ?: ""
        return host.contains("accounts.google.com") ||
            host.contains("facebook.com") ||
            host.contains("tiktok.com") ||
            host.contains("jazzcash") ||
            host.contains("easypaisa")
    }

    private fun openCustomTab(url: String) {
        try {
            val colors = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(ContextCompat.getColor(this, R.color.bkta_obsidian))
                .build()
            val customTabsIntent = CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(colors)
                .setShowTitle(true)
                .build()
            customTabsIntent.launchUrl(this, Uri.parse(url))
        } catch (_: Exception) {
            openExternalIntent(url)
        }
    }

    private fun openExternalIntent(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No compatible app found to open link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun saveDataUrlFile(dataUrl: String, contentDisposition: String?, mimeType: String?) {
        try {
            val commaIdx = dataUrl.indexOf(',')
            if (commaIdx <= 0) return
            val header = dataUrl.substring(0, commaIdx)
            val dataPart = dataUrl.substring(commaIdx + 1)
            val bytes = if (header.contains(";base64")) {
                Base64.decode(dataPart, Base64.DEFAULT)
            } else {
                Uri.decode(dataPart).toByteArray(Charsets.UTF_8)
            }
            val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType) ?: "bin"
            val name = URLUtil.guessFileName("bkta_export.$ext", contentDisposition, mimeType)
            val target = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                name
            )
            FileOutputStream(target).use { it.write(bytes) }
            Toast.makeText(this, "Saved to Downloads/$name", Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Unable to save exported file.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (binding.webView.canGoBack()) {
                    binding.webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun setupOfflineRetry() {
        binding.btnRetryConnection.setOnClickListener {
            if (isNetworkAvailable()) {
                showOfflineOverlay(false)
                val current = binding.webView.url
                if (current.isNullOrBlank()) {
                    binding.webView.loadUrl(BuildConfig.BKTA_BASE_URL)
                } else {
                    binding.webView.reload()
                }
            } else {
                Toast.makeText(this, "Still offline. Please check mobile data or Wi-Fi.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun showOfflineOverlay(visible: Boolean) {
        binding.offlineOverlay.visibility = if (visible) View.VISIBLE else View.GONE
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    inner class BktaJsBridge {
        @JavascriptInterface
        fun printCurrentPage() {
            runOnUiThread {
                val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
                val adapter = binding.webView.createPrintDocumentAdapter("BKTA-Document")
                printManager.print(
                    "BKTA-Document",
                    adapter,
                    PrintAttributes.Builder().build()
                )
            }
        }

        @JavascriptInterface
        fun getAndroidPackageName(): String = BuildConfig.APPLICATION_ID

        @JavascriptInterface
        fun getKnownBuildId(): String = lastKnownBuildId ?: ""
    }
}
