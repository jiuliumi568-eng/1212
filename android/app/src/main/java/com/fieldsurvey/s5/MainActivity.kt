package com.fieldsurvey.s5

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.util.Base64
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import android.bluetooth.BluetoothDevice
import com.fieldsurvey.s5.transport.BleS5Transport
import com.fieldsurvey.s5.transport.BluetoothDeviceInfo
import com.fieldsurvey.s5.transport.BluetoothSppTransport
import com.fieldsurvey.s5.transport.FtConnectTransport
import com.fieldsurvey.s5.transport.S5Transport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.Locale

class MainActivity : ComponentActivity(), TextToSpeech.OnInitListener {

    private lateinit var btTransport: BluetoothSppTransport
    private lateinit var bleTransport: BleS5Transport
    private lateinit var ftConnectTransport: FtConnectTransport
    private var activeTransport: S5Transport? = null
    private var connectJob: Job? = null
    private var rxCollectorJob: Job? = null
    private var lostCollectorJob: Job? = null
    private var txWorkerJob: Job? = null
    private var nativeKeepaliveJob: Job? = null
    private var txChannel: Channel<ByteArray>? = null
    @Volatile
    private var lastTxAtMs: Long = 0L
    private var ftEventCollectorJob: Job? = null
    private var ftJoystickJob: Job? = null
    private var ftObserveJob: Job? = null
    @Volatile
    private var ftJoystickDir: Int = Int.MIN_VALUE
    @Volatile
    private var ftJoystickSpeed: Int = Int.MIN_VALUE

    private var tts: TextToSpeech? = null
    @Volatile
    private var ttsReady: Boolean = false
    private var defaultJaVoice: Voice? = null
    private var pendingTtsText: String? = null
    private var pendingTtsGender: String = "female"
    private var pendingTtsVolume: Float = 1.0f
    private var pendingTtsRate: Float = 1.05f
    private var pendingTtsPitch: Float = 1.08f
    private var pendingTtsVoiceName: String = "auto"

    private lateinit var webView: WebView
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null
    private var pendingSaveContent: String? = null
    private var pendingSaveFilename: String? = null
    @Volatile
    private var remoteShutterInterceptEnabled: Boolean = true
    @Volatile
    private var remoteKeyCaptureActive: Boolean = false
    @Volatile
    private var immersiveLockEnabled: Boolean = false
    private var lastReportedPinned: Boolean? = null
    private var awaitingPinDialogResult: Boolean = false
    private var pinCheckJob: Job? = null

    private val requestBtPermissions = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val allGranted = results.values.all { it }
        evalJs("window.__onAndroidBtPermissionsResult && window.__onAndroidBtPermissionsResult(${if (allGranted) "true" else "false"})")
    }

    private var pendingWebPermissionRequest: PermissionRequest? = null

    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null

    private val requestLocationPermission = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        val origin = pendingGeoOrigin
        val cb = pendingGeoCallback
        pendingGeoOrigin = null
        pendingGeoCallback = null
        cb?.invoke(origin, granted, false)
    }

    private val requestCameraPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val pending = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (pending != null) {
            if (granted) {
                pending.grant(pending.resources)
            } else {
                pending.deny()
            }
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = fileChooserCallback
        fileChooserCallback = null
        if (cb == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK) {
            cb.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris: Array<Uri>? = when {
            data?.clipData != null -> {
                val clip = data.clipData!!
                Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
            }
            data?.data != null -> arrayOf(data.data!!)
            pendingCameraUri != null -> arrayOf(pendingCameraUri!!)
            else -> null
        }
        pendingCameraUri = null
        cb.onReceiveValue(uris)
    }

    private val createDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("*/*")
    ) { uri ->
        val content = pendingSaveContent
        val filename = pendingSaveFilename ?: "export.txt"
        pendingSaveContent = null
        pendingSaveFilename = null
        if (uri != null && content != null) {
            val writeOk = runCatching {
                val stream = contentResolver.openOutputStream(uri, "wt")
                    ?: contentResolver.openOutputStream(uri)
                    ?: throw IllegalStateException("Cannot open output stream")
                stream.use { out ->
                    out.write(content.toByteArray(Charsets.UTF_8))
                    out.flush()
                }
            }.isSuccess
            if (!writeOk) {
                shareTextFileInternal(filename, content)
            }
        } else if (uri != null && content == null) {
            evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error('ファイル保存データが見つかりません。再度出力してください')")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) {
            pendingSaveContent = savedInstanceState.getString("pendingSaveContent")
            pendingSaveFilename = savedInstanceState.getString("pendingSaveFilename")
        }

        tts = TextToSpeech(this, this)
        btTransport = BluetoothSppTransport(applicationContext, lifecycleScope)
        bleTransport = BleS5Transport(applicationContext, lifecycleScope)
        ftConnectTransport = FtConnectTransport(applicationContext, lifecycleScope)
        ftEventCollectorJob = lifecycleScope.launch {
            ftConnectTransport.events.collect { json ->
                evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($json)")
            }
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/") { path ->
                serveWebAsset(path)
            }
            .build()

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                setGeolocationEnabled(true)
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = true
                useWideViewPort = true
                loadWithOverviewMode = true
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }

            addJavascriptInterface(AndroidS5Bridge(), "AndroidS5Bridge")

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val url = request?.url ?: return null
                    if (url.host == "appassets.androidplatform.net") {
                        return assetLoader.shouldInterceptRequest(url)
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    notifyScreenPinState(force = true)
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?
                ) {
                    if (callback == null) return
                    val fineGranted = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_FINE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    val coarseGranted = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    if (fineGranted || coarseGranted) {
                        callback.invoke(origin, true, false)
                    } else {
                        pendingGeoCallback?.invoke(pendingGeoOrigin, false, false)
                        pendingGeoOrigin = origin
                        pendingGeoCallback = callback
                        requestLocationPermission.launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            )
                        )
                    }
                }

                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null) return
                    val needsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (needsCamera && ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.CAMERA
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        pendingWebPermissionRequest = request
                        requestCameraPermission.launch(Manifest.permission.CAMERA)
                    } else {
                        request.grant(request.resources)
                    }
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = filePathCallback

                    val acceptTypes = fileChooserParams?.acceptTypes.orEmpty()
                    val wantsImage = acceptTypes.any { it.contains("image") }
                    val wantsCamera = fileChooserParams?.isCaptureEnabled == true || wantsImage

                    if (wantsCamera && ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.CAMERA
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        requestCameraPermission.launch(Manifest.permission.CAMERA)
                    }

                    val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = if (wantsImage) "image/*" else "*/*"
                    }

                    var captureIntent: Intent? = null
                    if (wantsCamera) {
                        runCatching {
                            val photoFile = File(cacheDir, "site_photo_${System.currentTimeMillis()}.jpg")
                            val uri = FileProvider.getUriForFile(
                                this@MainActivity,
                                "${packageName}.fileprovider",
                                photoFile
                            )
                            pendingCameraUri = uri
                            captureIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                            }
                        }
                    }

                    val chooser = Intent(Intent.ACTION_CHOOSER).apply {
                        putExtra(Intent.EXTRA_INTENT, contentIntent)
                        captureIntent?.let { cap ->
                            putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cap))
                        }
                    }
                    runCatching {
                        fileChooserLauncher.launch(chooser)
                    }.onFailure {
                        fileChooserCallback?.onReceiveValue(null)
                        fileChooserCallback = null
                    }
                    return true
                }
            }
        }

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else if (isScreenPinnedInternal()) {
                    evalJs("window.__onAndroidScreenPinBackBlocked && window.__onAndroidScreenPinBackBlocked()")
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        // Request BT permissions cleanly on startup if missing
        ensureBluetoothPermissions(silentIfGranted = true)

        webView.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val mappedKey = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> "AudioVolumeUp"
            KeyEvent.KEYCODE_VOLUME_DOWN -> "AudioVolumeDown"
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "MediaTrackPrevious"
            KeyEvent.KEYCODE_MEDIA_NEXT -> "MediaTrackNext"
            KeyEvent.KEYCODE_MEDIA_STOP -> "MediaStop"
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            KeyEvent.KEYCODE_MEDIA_PLAY,
            KeyEvent.KEYCODE_MEDIA_PAUSE,
            KeyEvent.KEYCODE_HEADSETHOOK -> "MediaPlayPause"
            KeyEvent.KEYCODE_CAMERA -> "Camera"
            else -> null
        }

        if (mappedKey != null && (remoteShutterInterceptEnabled || remoteKeyCaptureActive)) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                val keyQuoted = JSONObject.quote(mappedKey)
                evalJs(
                    "window.dispatchEvent(new KeyboardEvent('keydown', { key: $keyQuoted, bubbles: true, cancelable: true }))"
                )
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun serveWebAsset(rawPath: String): WebResourceResponse? {
        val clean = rawPath.trimStart('/').ifEmpty { "index.html" }
        val assetPath = "web/$clean"
        val stream: InputStream = runCatching { assets.open(assetPath) }.getOrNull()
            ?: runCatching { assets.open("web/index.html") }.getOrNull()
            ?: return null

        val mime = when {
            clean.endsWith(".html", ignoreCase = true) -> "text/html"
            clean.endsWith(".js", ignoreCase = true) || clean.endsWith(".mjs", ignoreCase = true) -> "application/javascript"
            clean.endsWith(".css", ignoreCase = true) -> "text/css"
            clean.endsWith(".json", ignoreCase = true) || clean.endsWith(".webmanifest", ignoreCase = true) -> "application/json"
            clean.endsWith(".svg", ignoreCase = true) -> "image/svg+xml"
            clean.endsWith(".png", ignoreCase = true) -> "image/png"
            clean.endsWith(".jpg", ignoreCase = true) || clean.endsWith(".jpeg", ignoreCase = true) -> "image/jpeg"
            clean.endsWith(".woff2", ignoreCase = true) -> "font/woff2"
            clean.endsWith(".woff", ignoreCase = true) -> "font/woff"
            clean.endsWith(".ico", ignoreCase = true) -> "image/x-icon"
            else -> "text/plain"
        }
        return WebResourceResponse(mime, "UTF-8", stream)
    }

    private fun evalJs(script: String) {
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun isScreenPinnedInternal(): Boolean {
        return runCatching {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            am != null && am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
        }.getOrDefault(false)
    }

    private fun applyImmersiveAndKeepScreenOn(enable: Boolean) {
        runOnUiThread {
            runCatching {
                if (enable) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                val controller = WindowInsetsControllerCompat(window, window.decorView)
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (enable) {
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                } else {
                    controller.show(WindowInsetsCompat.Type.systemBars())
                }
            }
        }
    }

    private fun notifyScreenPinState(force: Boolean = false) {
        val pinned = isScreenPinnedInternal()
        if (!pinned && immersiveLockEnabled && !awaitingPinDialogResult) {
            immersiveLockEnabled = false
            applyImmersiveAndKeepScreenOn(false)
        } else if (pinned && immersiveLockEnabled) {
            applyImmersiveAndKeepScreenOn(true)
        }
        if (force || lastReportedPinned != pinned) {
            lastReportedPinned = pinned
            evalJs("window.__onAndroidScreenPinChanged && window.__onAndroidScreenPinChanged(${if (pinned) "true" else "false"})")
        }
    }

    override fun onResume() {
        super.onResume()
        notifyScreenPinState()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            if (awaitingPinDialogResult) {
                awaitingPinDialogResult = false
                pinCheckJob?.cancel()
                val pinned = isScreenPinnedInternal()
                if (!pinned && immersiveLockEnabled) {
                    immersiveLockEnabled = false
                    applyImmersiveAndKeepScreenOn(false)
                }
                notifyScreenPinState(force = true)
                evalJs("window.__onAndroidScreenPinAttemptResult && window.__onAndroidScreenPinAttemptResult(${if (pinned) "true" else "false"})")
            } else {
                notifyScreenPinState()
            }
        }
    }

    private fun attachTransport(transport: S5Transport, mode: String) {
        rxCollectorJob?.cancel()
        lostCollectorJob?.cancel()
        txWorkerJob?.cancel()
        nativeKeepaliveJob?.cancel()
        txChannel?.close()
        activeTransport = transport
        lastTxAtMs = System.currentTimeMillis()
        runOnUiThread {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        val ch = Channel<ByteArray>(Channel.UNLIMITED)
        txChannel = ch
        txWorkerJob = lifecycleScope.launch {
            for (payload in ch) {
                if (activeTransport !== transport || !transport.isConnected) continue
                val res = runCatching {
                    transport.write(payload)
                    lastTxAtMs = System.currentTimeMillis()
                }
                res.onFailure { err ->
                    val errMsg = err.message ?: "送信エラー"
                    if (!transport.isConnected) {
                        val msg = JSONObject.quote("送信エラー: $errMsg")
                        evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error($msg)")
                    }
                }
            }
        }
        nativeKeepaliveJob = lifecycleScope.launch {
            val slipKeepalive = byteArrayOf(0xFF.toByte(), 0xC0.toByte())
            while (isActive && activeTransport === transport && transport.isConnected) {
                delay(2500L)
                if (activeTransport !== transport || !transport.isConnected) break
                val idleMs = System.currentTimeMillis() - lastTxAtMs
                if (idleMs >= 2300L) {
                    ch.trySend(slipKeepalive)
                }
            }
        }

        rxCollectorJob = lifecycleScope.launch {
            transport.incomingBytes.collect { bytes ->
                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                evalJs("window.__onAndroidS5Bytes && window.__onAndroidS5Bytes('$b64')")
            }
        }
        lostCollectorJob = lifecycleScope.launch {
            transport.connectionLost.collect { reason ->
                val escaped = JSONObject.quote(reason)
                evalJs("window.__onAndroidS5Disconnected && window.__onAndroidS5Disconnected($escaped)")
            }
        }

        val labelQuoted = JSONObject.quote(transport.connectionLabel)
        evalJs("window.__onAndroidS5Connected && window.__onAndroidS5Connected('$mode', $labelQuoted)")
    }

    private fun ensureBluetoothPermissions(silentIfGranted: Boolean) {
        val needed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            listOf(
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            )
        } else {
            listOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }

        if (needed.isNotEmpty()) {
            requestBtPermissions.launch(needed.toTypedArray())
        } else if (!silentIfGranted) {
            evalJs("window.__onAndroidBtPermissionsResult && window.__onAndroidBtPermissionsResult(true)")
        }
    }

    private fun deviceToJson(d: BluetoothDeviceInfo): JSONObject {
        return JSONObject().apply {
            put("name", d.name)
            put("address", d.address)
            put("deviceType", d.deviceType)
            put("bonded", d.bonded)
            if (d.rssi != null) put("rssi", d.rssi)
        }
    }

    inner class AndroidS5Bridge {
        @JavascriptInterface
        fun isAndroidNative(): Boolean = true

        @JavascriptInterface
        fun getBluetoothStatusJson(): String {
            val arr = JSONArray()
            btTransport.getBondedDevices().forEach { arr.put(deviceToJson(it)) }
            return JSONObject().apply {
                put("supported", btTransport.isBluetoothSupported())
                put("enabled", btTransport.isBluetoothEnabled())
                put("hasPermission", btTransport.hasRequiredPermissions())
                put("devices", arr)
            }.toString()
        }

        @JavascriptInterface
        fun requestBluetoothPermissions() {
            runOnUiThread {
                ensureBluetoothPermissions(silentIfGranted = false)
            }
        }

        @JavascriptInterface
        fun openBluetoothSettings() {
            runOnUiThread {
                runCatching {
                    startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                }
            }
        }

        @JavascriptInterface
        fun startBluetoothScan() {
            runOnUiThread {
                if (!btTransport.hasRequiredPermissions()) {
                    ensureBluetoothPermissions(silentIfGranted = false)
                    evalJs("window.__onAndroidBtScanFinished && window.__onAndroidBtScanFinished()")
                    return@runOnUiThread
                }
                btTransport.startDiscovery(
                    onDeviceFound = { info ->
                        val json = deviceToJson(info).toString()
                        evalJs("window.__onAndroidBtDeviceFound && window.__onAndroidBtDeviceFound($json)")
                    },
                    onFinished = {
                        evalJs("window.__onAndroidBtScanFinished && window.__onAndroidBtScanFinished()")
                    }
                )
            }
        }

        @JavascriptInterface
        fun stopBluetoothScan() {
            runOnUiThread {
                btTransport.stopDiscovery()
            }
        }

        @JavascriptInterface
        fun connectBluetooth(address: String) {
            connectJob?.cancel()
            connectJob = lifecycleScope.launch {
                try {
                    rxCollectorJob?.cancel()
                    lostCollectorJob?.cancel()
                    activeTransport = null
                    btTransport.stopDiscovery()
                    runCatching { ftConnectTransport.close() }
                    runCatching { btTransport.close() }
                    runCatching { bleTransport.close() }

                    val device = btTransport.findDeviceByAddress(address)
                        ?: throw IllegalArgumentException("Bluetooth機器が見つかりません ($address)")

                    @SuppressLint("MissingPermission")
                    val devType = runCatching { device.type }.getOrDefault(BluetoothDevice.DEVICE_TYPE_UNKNOWN)

                    if (devType == BluetoothDevice.DEVICE_TYPE_LE) {
                        try {
                            bleTransport.connect(device)
                            attachTransport(bleTransport, "android_bt")
                        } catch (bleErr: Exception) {
                            if (bleErr is CancellationException) throw bleErr
                            // Fallback to Classic SPP in case Android cached stale LE type
                            try {
                                btTransport.connect(device)
                                attachTransport(btTransport, "android_bt")
                            } catch (sppErr: Exception) {
                                if (sppErr is CancellationException) throw sppErr
                                throw IllegalStateException("${bleErr.message} / ${sppErr.message}")
                            }
                        }
                    } else {
                        try {
                            btTransport.connect(device)
                            attachTransport(btTransport, "android_bt")
                        } catch (sppErr: Exception) {
                            if (sppErr is CancellationException) throw sppErr
                            if (devType == BluetoothDevice.DEVICE_TYPE_DUAL || devType == BluetoothDevice.DEVICE_TYPE_UNKNOWN) {
                                try {
                                    bleTransport.connect(device)
                                    attachTransport(bleTransport, "android_bt")
                                } catch (bleErr: Exception) {
                                    if (bleErr is CancellationException) throw bleErr
                                    throw IllegalStateException("${sppErr.message} / ${bleErr.message}")
                                }
                            } else {
                                throw sppErr
                            }
                        }
                    }
                } catch (ce: CancellationException) {
                    throw ce
                } catch (err: Exception) {
                    val msg = JSONObject.quote(err.message ?: "Bluetooth接続に失敗しました")
                    evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error($msg)")
                }
            }
        }

        @JavascriptInterface
        fun isFtConnectInstalled(): Boolean = ftConnectTransport.isInstalled()

        @JavascriptInterface
        fun openFtConnectApp(): Boolean {
            val launchIntent = packageManager.getLaunchIntentForPackage(FtConnectTransport.FTCONNECT_PACKAGE)
                ?: return false
            runOnUiThread {
                runCatching {
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(launchIntent)
                }
            }
            return true
        }

        @JavascriptInterface
        fun connectFtConnectBluetooth(address: String, deviceType: Int) {
            connectJob?.cancel()
            connectJob = lifecycleScope.launch {
                try {
                    rxCollectorJob?.cancel()
                    lostCollectorJob?.cancel()
                    activeTransport = null
                    btTransport.stopDiscovery()
                    runCatching { btTransport.close() }
                    runCatching { bleTransport.close() }
                    runCatching { ftConnectTransport.close() }

                    val label = ftConnectTransport.connectBluetooth(address, deviceType)
                    runOnUiThread {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                    val labelQuoted = JSONObject.quote(label)
                    evalJs("window.__onAndroidS5Connected && window.__onAndroidS5Connected('android_ftconnect', $labelQuoted)")
                } catch (ce: CancellationException) {
                    throw ce
                } catch (err: Exception) {
                    val msg = JSONObject.quote(err.message ?: "FTConnect接続に失敗しました")
                    evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error($msg)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectObserve(requestId: String, withDistance: Boolean) {
            ftObserveJob?.cancel()
            ftObserveJob = lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.observe(withDistance)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect観測エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectStartTrackingRpc(requestId: String, enableAutolock: Boolean) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.startTrackingSession(enableAutolock)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect TRK開始エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectStopTrackingRpc(requestId: String) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.stopTrackingSession()
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect TRK停止エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSearch(requestId: String, hRangeDeg: Float, vRangeDeg: Float) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    val ok = ftConnectTransport.search(hRangeDeg, vRangeDeg)
                    JSONObject().apply { put("ok", ok) }
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnectサーチエラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectTurnTo(requestId: String, haRad: Double, vaRad: Double) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    val ok = ftConnectTransport.turnTo(haRad, vaRad)
                    JSONObject().apply { put("ok", ok) }
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect旋回エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectTurnBy(requestId: String, deltaHaRad: Double, deltaVaRad: Double) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    val ok = ftConnectTransport.turnBy(deltaHaRad, deltaVaRad)
                    JSONObject().apply { put("ok", ok) }
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect相対旋回エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectTurnByNoUnlock(requestId: String, deltaHaRad: Double, deltaVaRad: Double) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    val ok = ftConnectTransport.turnBy(deltaHaRad, deltaVaRad, allowLockFallback = false)
                    JSONObject().apply { put("ok", ok) }
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect相対旋回エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectJoystick(direction: Int, speed: Int) {
            if (ftJoystickJob?.isActive == true && ftJoystickDir == direction && ftJoystickSpeed == speed) {
                return
            }
            ftJoystickDir = direction
            ftJoystickSpeed = speed
            ftJoystickJob = lifecycleScope.launch {
                runCatching {
                    ftConnectTransport.startJoystick(direction, speed)
                }.onFailure { err ->
                    if (err is CancellationException) return@onFailure
                    val ev = JSONObject().apply {
                        put("type", "ft_error")
                        put("message", err.message ?: "FTConnect ジョイスティック旋回エラー")
                    }.toString()
                    evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($ev)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectStop() {
            ftJoystickDir = Int.MIN_VALUE
            ftJoystickSpeed = Int.MIN_VALUE
            ftJoystickJob?.cancel()
            ftJoystickJob = null
            lifecycleScope.launch {
                runCatching { ftConnectTransport.stopJoystick() }
            }
        }

        @JavascriptInterface
        fun ftConnectStopSearch() {
            lifecycleScope.launch {
                runCatching { ftConnectTransport.stopSearch() }
            }
        }

        @JavascriptInterface
        fun ftConnectStopObserve() {
            ftObserveJob?.cancel()
            ftObserveJob = null
            lifecycleScope.launch {
                runCatching { ftConnectTransport.stopObserve() }
            }
        }

        @JavascriptInterface
        fun ftConnectSetLockMode(lockMode: Int) {
            lifecycleScope.launch {
                runCatching { ftConnectTransport.setLockMode(lockMode) }.onFailure { err ->
                    val ev = JSONObject().apply {
                        put("type", "ft_error")
                        put("message", err.message ?: "FTConnect 追尾モード設定エラー")
                    }.toString()
                    evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($ev)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetLockModeRpc(requestId: String, lockMode: Int) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.setLockMode(lockMode)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect 追尾モード設定エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectGetSettingsRpc(requestId: String) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.getSettings()
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect 設定取得エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetTarget(targetType: Int, activeTargetId: Int, useLaser: Boolean, guideLight: Boolean) {
            lifecycleScope.launch {
                runCatching {
                    ftConnectTransport.setTargetAndLaser(targetType, activeTargetId, useLaser, guideLight)
                }.onFailure { err ->
                    val ev = JSONObject().apply {
                        put("type", "ft_error")
                        put("message", err.message ?: "FTConnect ターゲット/レーザー設定エラー")
                    }.toString()
                    evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($ev)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetTargetRpc(
            requestId: String,
            targetType: Int,
            activeTargetId: Int,
            useLaser: Boolean,
            guideLight: Boolean
        ) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.setTargetAndLaser(targetType, activeTargetId, useLaser, guideLight)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect ターゲット/レーザー設定エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetGuideLight(enabled: Boolean) {
            lifecycleScope.launch {
                runCatching { ftConnectTransport.setGuideLight(enabled) }.onFailure { err ->
                    val ev = JSONObject().apply {
                        put("type", "ft_error")
                        put("message", err.message ?: "FTConnect ガイドライト設定エラー")
                    }.toString()
                    evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($ev)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetGuideLightRpc(requestId: String, enabled: Boolean) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.setGuideLight(enabled)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect ガイドライト設定エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetStatusLight(enabled: Boolean) {
            lifecycleScope.launch {
                runCatching { ftConnectTransport.setStatusLight(enabled) }.onFailure { err ->
                    val ev = JSONObject().apply {
                        put("type", "ft_error")
                        put("message", err.message ?: "FTConnect ステータスライト設定エラー")
                    }.toString()
                    evalJs("window.__onAndroidFtConnectEvent && window.__onAndroidFtConnectEvent($ev)")
                }
            }
        }

        @JavascriptInterface
        fun ftConnectSetStatusLightRpc(requestId: String, enabled: Boolean) {
            lifecycleScope.launch {
                val reqQuoted = JSONObject.quote(requestId)
                runCatching {
                    ftConnectTransport.setStatusLight(enabled)
                }.onSuccess { resultJson ->
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, $resultJson, null)")
                }.onFailure { err ->
                    val errQuoted = JSONObject.quote(err.message ?: "FTConnect ステータスライト設定エラー")
                    evalJs("window.__onAndroidFtConnectResponse && window.__onAndroidFtConnectResponse($reqQuoted, null, $errQuoted)")
                }
            }
        }

        @JavascriptInterface
        fun setRemoteShutterIntercept(enabled: Boolean, captureActive: Boolean) {
            remoteShutterInterceptEnabled = enabled
            remoteKeyCaptureActive = captureActive
        }

        @JavascriptInterface
        fun writeBase64(base64: String) {
            val data = runCatching { Base64.decode(base64, Base64.NO_WRAP) }.getOrNull() ?: return
            val queued = txChannel?.trySend(data)?.isSuccess == true
            if (!queued) {
                lifecycleScope.launch {
                    runCatching {
                        activeTransport?.write(data)
                        lastTxAtMs = System.currentTimeMillis()
                    }.onFailure { err ->
                        val transportDead = activeTransport?.isConnected != true
                        if (transportDead) {
                            val msg = JSONObject.quote("送信エラー: ${err.message}")
                            evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error($msg)")
                        }
                    }
                }
            }
        }

        @JavascriptInterface
        fun disconnect() {
            connectJob?.cancel()
            connectJob = null
            lifecycleScope.launch {
                rxCollectorJob?.cancel()
                lostCollectorJob?.cancel()
                txWorkerJob?.cancel()
                nativeKeepaliveJob?.cancel()
                txChannel?.close()
                txChannel = null
                activeTransport = null
                btTransport.stopDiscovery()
                runCatching { ftConnectTransport.close() }
                runCatching { btTransport.close() }
                runCatching { bleTransport.close() }
                runOnUiThread {
                    if (!immersiveLockEnabled) {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
            }
        }

        @JavascriptInterface
        fun saveTextFile(filename: String, content: String) {
            runOnUiThread {
                pendingSaveContent = content
                pendingSaveFilename = filename
                runCatching {
                    createDocumentLauncher.launch(filename)
                }.onFailure {
                    pendingSaveContent = null
                    pendingSaveFilename = null
                    shareTextFileInternal(filename, content)
                }
            }
        }

        @JavascriptInterface
        fun getJaVoicesJson(): String {
            val arr = JSONArray()
            if (!ttsReady) return arr.toString()
            runCatching {
                val voices = tts?.voices ?: return@runCatching
                voices.filter { v ->
                    v.locale?.language?.equals("ja", ignoreCase = true) == true
                }.sortedBy { it.name }.forEach { v ->
                    val netTag = if (v.isNetworkConnectionRequired) "ネット" else "オフライン"
                    val obj = JSONObject().apply {
                        put("name", v.name)
                        put("label", "${v.name} ($netTag)")
                        put("lang", v.locale?.toLanguageTag() ?: "ja-JP")
                    }
                    arr.put(obj)
                }
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun speakJa(text: String, gender: String) {
            speakJaWithOptions(
                text,
                gender,
                1.0f,
                1.05f,
                if (gender == "male") 0.85f else 1.08f,
                "auto"
            )
        }

        @JavascriptInterface
        fun speakJaWithVolume(text: String, gender: String, volume: Float) {
            speakJaWithOptions(
                text,
                gender,
                volume,
                1.05f,
                if (gender == "male") 0.85f else 1.08f,
                "auto"
            )
        }

        @JavascriptInterface
        fun speakJaWithOptions(
            text: String,
            gender: String,
            volume: Float,
            rate: Float,
            pitch: Float,
            voiceName: String
        ) {
            if (text.isBlank() || volume <= 0.001f) return
            val clampedVol = volume.coerceIn(0f, 1f)
            val clampedRate = rate.coerceIn(0.5f, 1.8f)
            val clampedPitch = pitch.coerceIn(0.5f, 2.0f)
            val safeVoice = voiceName.ifBlank { "auto" }
            runOnUiThread {
                if (!ttsReady) {
                    pendingTtsText = text
                    pendingTtsGender = gender
                    pendingTtsVolume = clampedVol
                    pendingTtsRate = clampedRate
                    pendingTtsPitch = clampedPitch
                    pendingTtsVoiceName = safeVoice
                    return@runOnUiThread
                }
                speakInternal(text, gender, clampedVol, clampedRate, clampedPitch, safeVoice)
            }
        }

        @JavascriptInterface
        fun stopSpeech() {
            runOnUiThread {
                runCatching {
                    tts?.stop()
                }
            }
        }

        @JavascriptInterface
        fun vibrateMs(durationMs: Int) {
            vibratePattern(durationMs.coerceIn(5, 2000).toString())
        }

        @JavascriptInterface
        fun vibratePattern(csvDurationsMs: String) {
            val parts = csvDurationsMs.split(",")
                .mapNotNull { it.trim().toLongOrNull() }
                .filter { it >= 0L }
            if (parts.isEmpty()) return
            runCatching {
                val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                    vm?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
                if (vibrator == null || !vibrator.hasVibrator()) return@runCatching
                if (parts.size == 1) {
                    val ms = parts[0].coerceIn(5L, 2000L)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(
                            VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
                        )
                    } else {
                        @Suppress("DEPRECATION")
                        vibrator.vibrate(ms)
                    }
                } else {
                    // JS navigator.vibrate uses [vibrate, pause, vibrate, ...]; Android waveform starts with wait=0
                    val timings = LongArray(parts.size + 1)
                    timings[0] = 0L
                    for (i in parts.indices) {
                        timings[i + 1] = parts[i].coerceIn(0L, 2000L)
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(timings, -1))
                    } else {
                        @Suppress("DEPRECATION")
                        vibrator.vibrate(timings, -1)
                    }
                }
            }
        }

        @JavascriptInterface
        fun shareTextFile(filename: String, content: String) {
            runOnUiThread {
                shareTextFileInternal(filename, content)
            }
        }

        @JavascriptInterface
        fun isScreenPinned(): Boolean = isScreenPinnedInternal()

        @JavascriptInterface
        fun isImmersiveModeEnabled(): Boolean = immersiveLockEnabled

        @JavascriptInterface
        fun startScreenPinning(enableImmersive: Boolean) {
            runOnUiThread {
                immersiveLockEnabled = enableImmersive
                awaitingPinDialogResult = true
                val result = runCatching {
                    if (enableImmersive) {
                        applyImmersiveAndKeepScreenOn(true)
                    }
                    startLockTask()
                }
                if (result.isFailure) {
                    awaitingPinDialogResult = false
                    immersiveLockEnabled = false
                    applyImmersiveAndKeepScreenOn(false)
                    val msg = JSONObject.quote(
                        result.exceptionOrNull()?.message ?: "画面固定を開始できませんでした"
                    )
                    evalJs("window.__onAndroidS5Error && window.__onAndroidS5Error($msg)")
                    evalJs("window.__onAndroidScreenPinAttemptResult && window.__onAndroidScreenPinAttemptResult(false)")
                    return@runOnUiThread
                }
                pinCheckJob?.cancel()
                pinCheckJob = lifecycleScope.launch {
                    delay(1100)
                    if (awaitingPinDialogResult && hasWindowFocus()) {
                        awaitingPinDialogResult = false
                        val pinned = isScreenPinnedInternal()
                        if (!pinned && immersiveLockEnabled) {
                            immersiveLockEnabled = false
                            applyImmersiveAndKeepScreenOn(false)
                        }
                        notifyScreenPinState(force = true)
                        evalJs("window.__onAndroidScreenPinAttemptResult && window.__onAndroidScreenPinAttemptResult(${if (pinned) "true" else "false"})")
                    }
                }
            }
        }

        @JavascriptInterface
        fun stopScreenPinning() {
            runOnUiThread {
                awaitingPinDialogResult = false
                pinCheckJob?.cancel()
                immersiveLockEnabled = false
                runCatching { stopLockTask() }
                applyImmersiveAndKeepScreenOn(false)
                notifyScreenPinState(force = true)
            }
        }

        @JavascriptInterface
        fun setImmersiveMode(enabled: Boolean) {
            runOnUiThread {
                immersiveLockEnabled = enabled
                applyImmersiveAndKeepScreenOn(enabled)
            }
        }

        @JavascriptInterface
        fun openScreenPinningSettings() {
            runOnUiThread {
                runCatching {
                    startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS))
                }.onFailure {
                    runCatching { startActivity(Intent(Settings.ACTION_SETTINGS)) }
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (pendingSaveContent != null) {
            outState.putString("pendingSaveContent", pendingSaveContent)
        }
        if (pendingSaveFilename != null) {
            outState.putString("pendingSaveFilename", pendingSaveFilename)
        }
    }

    private fun shareTextFileInternal(filename: String, content: String) {
        runCatching {
            val safeName = filename.replace(Regex("[^a-zA-Z0-9._\\-\\u3000-\\u9FFF]"), "_")
            val outFile = File(cacheDir, safeName)
            outFile.writeText(content, Charsets.UTF_8)
            val uri = FileProvider.getUriForFile(
                this@MainActivity,
                "${packageName}.fileprovider",
                outFile
            )
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, filename)
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(shareIntent, "測量データを保存・共有 ($filename)"))
        }
    }

    private fun speakInternal(
        text: String,
        gender: String,
        volume: Float,
        rate: Float,
        pitch: Float,
        voiceName: String
    ) {
        runCatching {
            val engine = tts ?: return@runCatching
            val allVoices = runCatching { engine.voices }.getOrNull()
            if (allVoices != null) {
                if (voiceName.isNotBlank() && voiceName != "auto") {
                    val exact = allVoices.firstOrNull { it.name == voiceName }
                    if (exact != null) {
                        runCatching { engine.voice = exact }
                    }
                } else {
                    val jaVoices = allVoices.filter {
                        it.locale?.language?.equals("ja", ignoreCase = true) == true
                    }
                    val picked = if (gender == "male") {
                        jaVoices.firstOrNull {
                            Regex("jad|male|man|otoya|ichiro|keita", RegexOption.IGNORE_CASE)
                                .containsMatchIn(it.name)
                        }
                    } else {
                        jaVoices.firstOrNull {
                            Regex("jac|female|woman|kyoko|haruka|nanami", RegexOption.IGNORE_CASE)
                                .containsMatchIn(it.name)
                        }
                    } ?: defaultJaVoice
                    if (picked != null) {
                        runCatching { engine.voice = picked }
                    }
                }
            }

            val params = Bundle().apply {
                putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.coerceIn(0f, 1f))
            }
            engine.setPitch(pitch.coerceIn(0.5f, 2.0f))
            engine.setSpeechRate(rate.coerceIn(0.5f, 1.8f))
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, "s5_tts_${System.currentTimeMillis()}")
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                runCatching {
                    tts?.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                }
            }
            val resJapan = tts?.setLanguage(Locale.JAPAN) ?: TextToSpeech.LANG_NOT_SUPPORTED
            var ok = resJapan != TextToSpeech.LANG_MISSING_DATA && resJapan != TextToSpeech.LANG_NOT_SUPPORTED
            if (!ok) {
                val resJa = tts?.setLanguage(Locale.JAPANESE) ?: TextToSpeech.LANG_NOT_SUPPORTED
                ok = resJa != TextToSpeech.LANG_MISSING_DATA && resJa != TextToSpeech.LANG_NOT_SUPPORTED
            }
            if (!ok) {
                val fallback = tts?.setLanguage(Locale.getDefault()) ?: TextToSpeech.LANG_NOT_SUPPORTED
                ok = fallback != TextToSpeech.LANG_MISSING_DATA && fallback != TextToSpeech.LANG_NOT_SUPPORTED
            }
            if (ok) {
                defaultJaVoice = runCatching { tts?.defaultVoice ?: tts?.voice }.getOrNull()
            }
            ttsReady = ok
            val pending = pendingTtsText
            pendingTtsText = null
            if (ok && !pending.isNullOrBlank()) {
                speakInternal(
                    pending,
                    pendingTtsGender,
                    pendingTtsVolume,
                    pendingTtsRate,
                    pendingTtsPitch,
                    pendingTtsVoiceName
                )
            }
        } else {
            ttsReady = false
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        runCatching {
            tts?.stop()
            tts?.shutdown()
        }
        tts = null
        ttsReady = false
        btTransport.stopDiscovery()
        ftEventCollectorJob?.cancel()
        lifecycleScope.launch {
            runCatching { ftConnectTransport.close() }
            runCatching { btTransport.close() }
            runCatching { bleTransport.close() }
        }
    }
}
