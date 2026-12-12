package com.fieldsurvey.s5.transport

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * IPC client for Fukui Computer FTConnect (`jp.co.fukuicompu.FTConnect.Service`),
 * allowing Trimble S5 / S9 / FOCUS 35 / FOCUS 50 control via the installed FTConnect
 * Android Messenger service without needing proprietary 0xA1 SLIP keys directly.
 */
class FtConnectTransport(
    private val context: Context,
    private val scope: CoroutineScope
) {
    companion object {
        const val FTCONNECT_PACKAGE = "jp.co.fukuicompu.ftconnect"
        const val FTCONNECT_SERVICE = "jp.co.fukuicompu.FTConnect.Service"

        // Handshake & Session
        const val MSG_CHECK_PERMISSION = 10015
        const val MSG_CHECK_PERMISSION_RESPONSE = 10016
        const val MSG_CONNECT_TS_BLUETOOTH = 10050
        const val MSG_CONNECT_TS_BLUETOOTH_RADIO = 10051
        const val MSG_CONNECT_TS_BLUETOOTH_RESPONSE = 10055
        const val MSG_CONNECT_TS_WIFI = 10060
        const val MSG_CONNECT_TS_WIFI_RESPONSE = 10065
        const val MSG_REQUEST_RECONNECT_WIFI = 10066
        const val MSG_DISCONNECT_TRIMBLE_TS = 10100
        const val MSG_DISCONNECT_TRIMBLE_TS_RESPONSE = 10101
        const val MSG_LINKDOWN_TRIMBLE_TS = 10102
        const val MSG_ERROR_RESPONSE_MODE = 20000

        // Parameters & Target / Lights
        const val MSG_GET_SETTING_PARAM = 10200
        const val MSG_GET_SETTING_PARAM_RESPONSE = 10201
        const val MSG_SET_SETTING_PARAM = 10210
        const val MSG_SET_SETTING_PARAM_RESPONSE = 10211
        const val MSG_SET_LOCK_MODE = 10244
        const val MSG_SET_LOCK_MODE_RESPONSE = 10245
        const val MSG_CHANGE_PRISM_TARGET = 10250
        const val MSG_CHANGE_PRISM_TARGET_RESPONSE = 10251
        const val MSG_GET_PRISM_TARGET = 10252
        const val MSG_GET_PRISM_TARGET_RESPONSE = 10253
        const val MSG_PRISM_WORKINGMODE_FIX = 10255
        const val MSG_PRISM_WORKINGMODE_FIX_RESPONSE = 10256
        const val MSG_SET_GUIDELIGHT = 10260
        const val MSG_SET_GUIDELIGHT_RESPONSE = 10261
        const val MSG_SET_STATUS_LIGHT = 10280
        const val MSG_SET_STATUS_LIGHT_RESPONSE = 10281
        const val MSG_SET_ZERO_HORIZON_ANGLE = 10290
        const val MSG_SET_SEARCH_RANGE = 10291

        // Search & Observation
        const val MSG_SEARCH_START = 10300
        const val MSG_SEARCH_START_RESPONSE = 10301
        const val MSG_SEARCH_STATE = 10305
        const val MSG_SEARCH_STOP = 10350
        const val MSG_SEARCH_STOP_RESPONSE = 10351
        const val MSG_OBSERVE_VHSD = 10500
        const val MSG_OBSERVE_VH = 10501
        const val MSG_OBSERVE_RESPONSE = 10510
        const val MSG_OBSERVE_STOP = 10520
        const val MSG_OBSERVE_STOP_RESPONSE = 10521

        // Tracking & Monitoring
        const val MSG_TRACKING_START = 10550
        const val MSG_TRACKING_START_RESPONSE = 10551
        const val MSG_TRACKING_STATE_CHANGED = 10556
        const val MSG_TRACKING_STOP = 10600
        const val MSG_TRACKING_STOP_RESPONSE = 10601
        const val MSG_MONITORING_START = 10800
        const val MSG_MONITORING_START_RESPONSE = 10801
        const val MSG_MONITORING_STOP = 10805
        const val MSG_MONITORING_STOP_RESPONSE = 10806
        const val MSG_MONITORING_GET = 10810

        // Servo & Joystick
        const val MSG_JOYSTICK_TURN_START = 10700
        const val MSG_JOYSTICK_TURN_START_RESPONSE = 10701
        const val MSG_JOYSTICK_TURN_STOP = 10702
        const val MSG_JOYSTICK_TURN_STOP_RESPONSE = 10703
        const val MSG_ROTATE_START = 10900
        const val MSG_ROTATE_START_RESPONSE = 10901
        const val MSG_ROTATE_TO_STOP = 10910
        const val MSG_ROTATE_TO_STOP_RESPONSE = 10911
        const val MSG_ROTATE_BY_START = 10920
        const val MSG_ROTATE_BY_START_RESPONSE = 10921
    }

    private val _events = MutableSharedFlow<String>(extraBufferCapacity = 128)
    val events: SharedFlow<String> = _events

    @Volatile
    var isConnected: Boolean = false
        private set

    @Volatile
    var connectionLabel: String = "FTConnect未接続"
        private set

    private var serviceMessenger: Messenger? = null
    private var serviceBound = false
    private var bindDeferred: CompletableDeferred<Boolean>? = null
    private val pendingResponses = ConcurrentHashMap<Int, CompletableDeferred<Bundle?>>()
    private val requestToResponseMap = ConcurrentHashMap<Int, Int>()
    private val sendMutex = Mutex()
    private val opMutex = Mutex()
    private val joystickMutex = Mutex()

    private val joystickStartEpoch = AtomicLong(0L)
    private val joystickStopEpoch = AtomicLong(0L)
    @Volatile private var lastJoystickStopAtMs: Long = 0L
    @Volatile private var activeJoystickDir: Int = Int.MIN_VALUE
    @Volatile private var activeJoystickSpeed: Int = Int.MIN_VALUE

    @Volatile private var wantMonitoring: Boolean = false
    @Volatile private var isMonitoringActive: Boolean = false
    @Volatile private var loggedFirstMonitoringBundle: Boolean = false
    @Volatile private var isTrackingSessionActive: Boolean = false
    @Volatile private var isTrackingRpcStarted: Boolean = false
    @Volatile private var isJoystickActive: Boolean = false
    @Volatile private var isRotating: Boolean = false
    @Volatile private var isSearching: Boolean = false
    @Volatile private var isObserving: Boolean = false
    private val observeEpoch = AtomicLong(0L)
    @Volatile private var lastTargetSwitchAtMs: Long = 0L

    // Cached FTConnect settings from MSG_GET_SETTING_PARAM_RESPONSE
    @Volatile private var cachedTargetType: Int = 0
    @Volatile private var cachedActiveTargetId: Int = 0
    @Volatile private var cachedUseLaser: Boolean = false
    @Volatile private var cachedGuideLight: Boolean = true
    @Volatile private var cachedTargetLockMode: Int = 1

    private val incomingHandler = object : Handler(Looper.getMainLooper()) {
        override fun handleMessage(msg: Message) {
            val data = msg.data?.apply { classLoader = context.classLoader }
            val waiter = pendingResponses.remove(msg.what)
            if (waiter != null) {
                waiter.complete(data)
            } else {
                val mappedRespWhat = requestToResponseMap.remove(msg.what)
                if (mappedRespWhat != null) {
                    pendingResponses.remove(mappedRespWhat)?.complete(data)
                }
            }
            handleServiceNotification(msg.what, msg.arg1, msg.arg2, data)
        }
    }

    private val clientMessenger = Messenger(incomingHandler)

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            serviceMessenger = Messenger(service)
            serviceBound = true
            bindDeferred?.complete(true)
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            serviceMessenger = null
            serviceBound = false
            val wasConnected = isConnected
            isConnected = false
            wantMonitoring = false
            isMonitoringActive = false
            loggedFirstMonitoringBundle = false
            isTrackingSessionActive = false
            isTrackingRpcStarted = false
            isJoystickActive = false
            isRotating = false
            isSearching = false
            isObserving = false
            observeEpoch.incrementAndGet()
            pendingResponses.values.forEach { it.cancel() }
            pendingResponses.clear()
            requestToResponseMap.clear()
            bindDeferred?.complete(false)
            if (wasConnected) {
                emitJsonEvent("linkdown") {
                    put("reason", "FTConnectサービスとの接続が切断されました")
                }
            }
        }
    }

    fun isInstalled(): Boolean {
        return runCatching {
            val pm = context.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(FTCONNECT_PACKAGE, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(FTCONNECT_PACKAGE, 0)
            }
            true
        }.getOrDefault(false)
    }

    private fun emitJsonEvent(type: String, builder: JSONObject.() -> Unit) {
        val json = JSONObject().apply {
            put("type", type)
            builder()
        }.toString()
        scope.launch {
            _events.emit(json)
        }
    }

    private fun readDoubleCompat(data: Bundle, key: String): Double {
        if (!data.containsKey(key)) return Double.NaN
        @Suppress("DEPRECATION")
        val raw = data.get(key) ?: return Double.NaN
        return when (raw) {
            is Double -> raw
            is Float -> raw.toDouble()
            is Number -> raw.toDouble()
            is String -> raw.toDoubleOrNull() ?: Double.NaN
            else -> Double.NaN
        }
    }

    private fun summarizeBundle(data: Bundle?): String {
        if (data == null) return "null"
        return runCatching {
            val keys = data.keySet().orEmpty()
            if (keys.isEmpty()) return@runCatching "{}"
            keys.joinToString(", ") { k ->
                @Suppress("DEPRECATION")
                val v = data.get(k)
                "$k=$v"
            }
        }.getOrDefault("{bundle}")
    }

    private fun appendExtraTiltAndErrorFields(target: JSONObject, arg1: Int, arg2: Int, data: Bundle?) {
        if (arg1 != 0) target.put("arg1", arg1)
        if (arg2 != 0) target.put("arg2", arg2)
        if (data == null) return
        val knownKeys = setOf(
            "observe_angle_h",
            "observe_angle_v",
            "observe_slant_distance",
            "auto_lock_state",
            "battery_state",
            "error_message"
        )
        for (k in data.keySet().orEmpty()) {
            if (k in knownKeys) continue
            val lower = k.lowercase()
            @Suppress("DEPRECATION")
            val raw = data.get(k) ?: continue
            if (lower.contains("tilt") || lower.contains("level") || lower.contains("comp") || lower.contains("bubble")) {
                when (raw) {
                    is Boolean -> if (raw && (lower.contains("err") || lower.contains("out") || lower.contains("warn") || lower.contains("tilt"))) {
                        target.put("tiltOutOfRange", true)
                    }
                    is Number -> {
                        val d = raw.toDouble()
                        if (lower.contains("x") && d.isFinite()) target.put("tiltXSec", d)
                        else if (lower.contains("y") && d.isFinite()) target.put("tiltYSec", d)
                        else if ((lower.contains("err") || lower.contains("state")) && raw.toInt() != 0) {
                            target.put("extraState", "$k=${raw.toInt()}")
                        }
                    }
                    is String -> if (raw.isNotBlank()) target.put("extraTilt", "$k=$raw")
                }
            } else if ((lower.contains("err") || lower.contains("warn") || lower.contains("status")) && raw.toString().isNotBlank()) {
                if (raw is Number && raw.toInt() != 0) {
                    target.put("errorCode", raw.toInt())
                } else if (raw is String) {
                    val existing = target.optString("error", "")
                    if (existing.isEmpty()) target.put("error", raw)
                }
            }
        }
    }

    private fun handleServiceNotification(what: Int, arg1: Int, arg2: Int, data: Bundle?) {
        val monErr = if (what == MSG_MONITORING_GET) data?.getString("error_message") else null
        if (what != MSG_MONITORING_GET || (!loggedFirstMonitoringBundle && data != null) || !monErr.isNullOrEmpty() || arg1 != 0 || arg2 != 0) {
            if (what == MSG_MONITORING_GET && data != null) loggedFirstMonitoringBundle = true
            emitJsonEvent("ft_log") {
                put("message", "IPC RX what=$what arg1=$arg1 arg2=$arg2 ${summarizeBundle(data)}")
            }
        }

        when (what) {
            MSG_MONITORING_GET -> {
                if (data == null) return
                emitJsonEvent("monitoring") {
                    val ha = readDoubleCompat(data, "observe_angle_h")
                    val va = readDoubleCompat(data, "observe_angle_v")
                    if (ha.isFinite()) put("haRad", ha)
                    if (va.isFinite()) put("vaRad", va)
                    if (data.containsKey("auto_lock_state")) {
                        put("prismLocked", data.getBoolean("auto_lock_state"))
                    }
                    if (data.containsKey("battery_state")) {
                        val battStr = data.getString("battery_state")
                        battStr?.toIntOrNull()?.let { put("batteryPct", it) }
                    }
                    val err = data.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_OBSERVE_RESPONSE -> {
                if (data == null) return
                emitJsonEvent("observe") {
                    val ha = readDoubleCompat(data, "observe_angle_h")
                    val va = readDoubleCompat(data, "observe_angle_v")
                    val sd = readDoubleCompat(data, "observe_slant_distance")
                    if (ha.isFinite()) put("haRad", ha)
                    if (va.isFinite()) put("vaRad", va)
                    if (sd.isFinite() && sd > 0.001) put("sd", sd)
                    if (data.containsKey("auto_lock_state")) {
                        put("prismLocked", data.getBoolean("auto_lock_state"))
                    }
                    if (data.containsKey("battery_state")) {
                        data.getString("battery_state")?.toIntOrNull()?.let { put("batteryPct", it) }
                    }
                    val err = data.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_GET_SETTING_PARAM_RESPONSE -> {
                if (data != null) {
                    cachedTargetType = data.getInt("target_type", cachedTargetType)
                    cachedActiveTargetId = data.getInt("active_target_id", cachedActiveTargetId)
                    cachedUseLaser = data.getBoolean("use_laser", cachedUseLaser)
                    cachedGuideLight = data.getBoolean("guide_light", cachedGuideLight)
                    cachedTargetLockMode = data.getInt("target_lock_mode", cachedTargetLockMode)
                    emitJsonEvent("settings") {
                        put("targetType", cachedTargetType)
                        put("activeTargetId", cachedActiveTargetId)
                        put("useLaser", cachedUseLaser)
                        put("guideLight", cachedGuideLight)
                        put("targetLockMode", cachedTargetLockMode)
                    }
                }
            }

            MSG_SEARCH_STATE -> {
                emitJsonEvent("search_state") {
                    if (data?.containsKey("auto_lock_state") == true) {
                        put("prismLocked", data.getBoolean("auto_lock_state"))
                    }
                    val err = data?.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_TRACKING_STATE_CHANGED -> {
                emitJsonEvent("tracking_state") {
                    if (data != null) {
                        val ha = readDoubleCompat(data, "observe_angle_h")
                        val va = readDoubleCompat(data, "observe_angle_v")
                        val sd = readDoubleCompat(data, "observe_slant_distance")
                        if (ha.isFinite()) put("haRad", ha)
                        if (va.isFinite()) put("vaRad", va)
                        if (sd.isFinite() && sd > 0.001) put("sd", sd)
                    }
                    if (data?.containsKey("auto_lock_state") == true) {
                        put("prismLocked", data.getBoolean("auto_lock_state"))
                    }
                    if (data?.containsKey("battery_state") == true) {
                        data.getString("battery_state")?.toIntOrNull()?.let { put("batteryPct", it) }
                    }
                    val err = data?.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_LINKDOWN_TRIMBLE_TS -> {
                isConnected = false
                wantMonitoring = false
                isMonitoringActive = false
                loggedFirstMonitoringBundle = false
                isTrackingSessionActive = false
                isTrackingRpcStarted = false
                isJoystickActive = false
                isRotating = false
                isSearching = false
                isObserving = false
                observeEpoch.incrementAndGet()
                pendingResponses.values.forEach { it.cancel() }
                pendingResponses.clear()
                requestToResponseMap.clear()
                emitJsonEvent("linkdown") {
                    put("reason", "FTConnect経由のTS通信が切断されました (LINKDOWN)")
                }
            }

            MSG_REQUEST_RECONNECT_WIFI -> {
                emitJsonEvent("warning") {
                    put("message", "FTConnectからWi-Fi再接続要求を受信しました")
                }
            }

            else -> {
                val err = data?.getString("error_message")
                if (!err.isNullOrEmpty()) {
                    emitJsonEvent("ft_error") {
                        put("what", what)
                        put("message", err)
                    }
                }
            }
        }
    }

    private suspend fun ensureBound(): Boolean {
        if (serviceBound && serviceMessenger != null) return true
        if (!isInstalled()) {
            throw IllegalStateException("FTConnectアプリ (jp.co.fukuicompu.ftconnect) がインストールされていません")
        }

        val deferred = CompletableDeferred<Boolean>()
        bindDeferred = deferred
        val intent = Intent().apply {
            component = ComponentName(FTCONNECT_PACKAGE, FTCONNECT_SERVICE)
        }
        val started = runCatching {
            context.bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE)
        }.getOrElse { err ->
            bindDeferred = null
            throw IllegalStateException("FTConnectサービスへのバインドに失敗しました: ${err.message}")
        }
        if (!started) {
            bindDeferred = null
            throw IllegalStateException("FTConnectサービスを起動できませんでした")
        }

        val ok = withTimeout(6000) { deferred.await() }
        bindDeferred = null
        return ok && serviceMessenger != null
    }

    private suspend fun sendFireAndForget(what: Int, bundle: Bundle? = null) {
        sendMutex.withLock {
            val messenger = serviceMessenger ?: throw IllegalStateException("FTConnect未バインド")
            val msg = Message.obtain(null, what).apply {
                replyTo = clientMessenger
                data = bundle ?: Bundle()
            }
            messenger.send(msg)
        }
    }

    private suspend fun requestRaw(
        what: Int,
        responseWhat: Int,
        bundle: Bundle? = null,
        timeoutMs: Long = 8000
    ): Bundle? {
        val deferred = CompletableDeferred<Bundle?>()
        pendingResponses.remove(responseWhat)?.cancel()
        pendingResponses[responseWhat] = deferred
        requestToResponseMap[what] = responseWhat
        try {
            sendFireAndForget(what, bundle)
            return withTimeout(timeoutMs) { deferred.await() }
        } catch (t: Throwable) {
            pendingResponses.remove(responseWhat, deferred)
            throw t
        } finally {
            requestToResponseMap.remove(what, responseWhat)
        }
    }

    private suspend fun request(
        what: Int,
        responseWhat: Int,
        bundle: Bundle? = null,
        timeoutMs: Long = 8000
    ): Bundle? = opMutex.withLock {
        requestRaw(what, responseWhat, bundle, timeoutMs)
    }

    private fun ensureConnected() {
        if (!isConnected || !serviceBound || serviceMessenger == null) {
            throw IllegalStateException("FTConnect TS未接続のため指示できません")
        }
    }

    suspend fun connectBluetooth(address: String, deviceType: Int = 2): String {
        if (!ensureBound()) {
            throw IllegalStateException("FTConnectサービスとの接続に失敗しました")
        }

        // 1. Check FTConnect permission
        val permRes = request(MSG_CHECK_PERMISSION, MSG_CHECK_PERMISSION_RESPONSE, null, 6000)
        val permOk = permRes?.getBoolean("check_permission_result", false) ?: false
        if (!permOk) {
            val err = permRes?.getString("error_message")
            throw IllegalStateException(
                if (!err.isNullOrEmpty()) "FTConnect権限エラー: $err"
                else "FTConnectのライセンス/利用権限チェックに失敗しました (FTConnectアプリ側で初期設定を確認してください)"
            )
        }

        // 2. Enable detailed error message strings
        runCatching {
            sendFireAndForget(MSG_ERROR_RESPONSE_MODE, Bundle().apply {
                putBoolean("error_response_flag", true)
            })
        }

        // 3. Connect Bluetooth TS via FTConnect
        val connBundle = Bundle().apply {
            putString("connect_bluetooth_address", address)
            putInt("connect_device_type", deviceType)
        }
        val connRes = request(
            MSG_CONNECT_TS_BLUETOOTH,
            MSG_CONNECT_TS_BLUETOOTH_RESPONSE,
            connBundle,
            35000
        )
        val connOk = connRes?.getBoolean("connect_bluetooth_result", false) ?: false
        if (!connOk) {
            val errMsg = connRes?.getString("error_message")
            throw IllegalStateException(
                if (!errMsg.isNullOrEmpty()) "FTConnect BT接続失敗: $errMsg"
                else "FTConnect経由でTS ($address) に接続できませんでした"
            )
        }

        isConnected = true
        val modelName = when (deviceType) {
            0 -> "FOCUS 35"
            1 -> "FOCUS 50"
            else -> "Trimble S5/S9"
        }
        connectionLabel = "FTConnect ($modelName · $address)"

        // 4. Query current instrument settings and start live angle monitoring
        wantMonitoring = true
        loggedFirstMonitoringBundle = false
        runCatching {
            request(MSG_GET_SETTING_PARAM, MSG_GET_SETTING_PARAM_RESPONSE, null, 5000)
        }
        val monRes = runCatching {
            request(MSG_MONITORING_START, MSG_MONITORING_START_RESPONSE, null, 5000)
        }.getOrNull()
        isMonitoringActive = monRes != null

        return connectionLabel
    }

    private suspend fun pauseMonitoringLocked() {
        if (!isMonitoringActive) return
        runCatching {
            requestRaw(MSG_MONITORING_STOP, MSG_MONITORING_STOP_RESPONSE, null, 900)
        }
        isMonitoringActive = false
        kotlinx.coroutines.delay(140)
    }

    private suspend fun resumeMonitoringLocked() {
        if (!wantMonitoring || isMonitoringActive || isTrackingSessionActive || !isConnected) return
        val res = runCatching {
            requestRaw(MSG_MONITORING_START, MSG_MONITORING_START_RESPONSE, null, 1500)
        }.getOrNull()
        isMonitoringActive = res != null
    }

    private suspend fun stopActiveJoystickLocked() {
        val wasActive = isJoystickActive
        joystickStartEpoch.incrementAndGet()
        joystickStopEpoch.incrementAndGet()
        isJoystickActive = false
        activeJoystickDir = Int.MIN_VALUE
        activeJoystickSpeed = Int.MIN_VALUE
        if (!wasActive) {
            val sinceStop = System.currentTimeMillis() - lastJoystickStopAtMs
            if (lastJoystickStopAtMs > 0L && sinceStop in 0L until 240L) {
                kotlinx.coroutines.delay(240L - sinceStop)
            }
            return
        }
        runCatching { requestRaw(MSG_JOYSTICK_TURN_STOP, MSG_JOYSTICK_TURN_STOP_RESPONSE, null, 700) }
        lastJoystickStopAtMs = System.currentTimeMillis()
        kotlinx.coroutines.delay(240)
    }

    suspend fun startTrackingSession(enableAutolock: Boolean = true): JSONObject = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        if (enableAutolock && cachedTargetLockMode == 0) {
            runCatching {
                val lockRes = requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                    putInt("target_lock_mode", 1)
                }, 3000)
                if (lockRes?.getBoolean("working_mode_change_result", false) == true) {
                    cachedTargetLockMode = 1
                    emitJsonEvent("settings") {
                        put("targetType", cachedTargetType)
                        put("activeTargetId", cachedActiveTargetId)
                        put("useLaser", cachedUseLaser)
                        put("guideLight", cachedGuideLight)
                        put("targetLockMode", cachedTargetLockMode)
                    }
                }
            }
        }
        val trkRes = runCatching {
            requestRaw(MSG_TRACKING_START, MSG_TRACKING_START_RESPONSE, null, 2500)
        }.getOrNull()
        val trkOk = trkRes?.getBoolean("tracking_start_result", trkRes.getBoolean("result", false)) ?: false
        isTrackingSessionActive = trkOk
        isTrackingRpcStarted = trkOk
        if (!trkOk) {
            resumeMonitoringLocked()
        }
        emitJsonEvent("ft_log") {
            put("message", "IPC TX TRACKING_START(10550) ok=$trkOk (fastObserve=$trkOk)")
        }
        return@withLock JSONObject().apply {
            put("ok", true)
            put("trackingStarted", trkOk)
        }
    }

    suspend fun stopTrackingSession(): JSONObject = opMutex.withLock {
        val hadTrk = isTrackingRpcStarted
        isTrackingSessionActive = false
        isTrackingRpcStarted = false
        if (hadTrk && isConnected) {
            runCatching {
                requestRaw(MSG_TRACKING_STOP, MSG_TRACKING_STOP_RESPONSE, null, 1500)
            }
        }
        if (isConnected) {
            runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 500) }
            resumeMonitoringLocked()
        }
        emitJsonEvent("ft_log") {
            put("message", "IPC TX TRACKING_STOP(10600) resumedMonitoring=$isMonitoringActive")
        }
        return@withLock JSONObject().apply {
            put("ok", true)
        }
    }

    private suspend fun setLockModeRaw(lockMode: Int): Boolean {
        val lockRes = runCatching {
            requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                putInt("target_lock_mode", lockMode)
            }, 3500)
        }.getOrNull()
        val ok = lockRes?.getBoolean("working_mode_change_result", false) == true
        if (ok) {
            cachedTargetLockMode = lockMode
        }
        return ok
    }

    private fun extractRotateResult(res: Bundle): Boolean {
        val err = res.getString("error_message")
        if (res.containsKey("rotate_result")) return res.getBoolean("rotate_result", false)
        if (res.containsKey("rotate_to_result")) return res.getBoolean("rotate_to_result", false)
        if (res.containsKey("rotate_start_result")) return res.getBoolean("rotate_start_result", false)
        if (res.containsKey("rotate_by_result")) return res.getBoolean("rotate_by_result", false)
        if (res.containsKey("result")) return res.getBoolean("result", false)
        return err.isNullOrEmpty()
    }

    suspend fun stopObserve() {
        observeEpoch.incrementAndGet()
        isObserving = false
        pendingResponses.remove(MSG_OBSERVE_RESPONSE)?.complete(
            Bundle().apply { putBoolean("aborted", true) }
        )
        if (isConnected) {
            val stopSent = runCatching {
                requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 700)
                true
            }.getOrDefault(false)
            if (!stopSent) {
                runCatching { sendFireAndForget(MSG_OBSERVE_STOP, null) }
            }
        }
        isJoystickActive = false
        activeJoystickDir = Int.MIN_VALUE
        activeJoystickSpeed = Int.MIN_VALUE
    }

    suspend fun observe(withDistance: Boolean): JSONObject {
        val myObserveEpoch = observeEpoch.get()
        return opMutex.withLock {
            ensureConnected()
            if (observeEpoch.get() != myObserveEpoch) {
                throw CancellationException("観測を中止しました")
            }
            stopActiveJoystickLocked()
            val what = if (withDistance) MSG_OBSERVE_VHSD else MSG_OBSERVE_VH
            if (cachedTargetType == 1 && isTrackingSessionActive) {
                isTrackingSessionActive = false
                isTrackingRpcStarted = false
                runCatching { requestRaw(MSG_TRACKING_STOP, MSG_TRACKING_STOP_RESPONSE, null, 1200) }
                kotlinx.coroutines.delay(100)
            }
            val fastMode = isTrackingSessionActive
            if (!fastMode) {
                emitJsonEvent("ft_log") {
                    put("message", "IPC TX OBSERVE what=$what (withDistance=$withDistance, targetType=$cachedTargetType, lockMode=$cachedTargetLockMode, monitoring=$isMonitoringActive)")
                }
                // Pause monitoring briefly so continuous angle polling does not collide with EDM shot
                pauseMonitoringLocked()
            }
            val sinceSwitch = System.currentTimeMillis() - lastTargetSwitchAtMs
            if (lastTargetSwitchAtMs > 0L && sinceSwitch in 0L until 350L) {
                kotlinx.coroutines.delay(350L - sinceSwitch)
            }
            val timeoutMs = if (fastMode) 7000L else if (cachedTargetType == 1) 15000L else 12000L
            val retryTimeoutMs = if (cachedTargetType == 1) 13000L else 10000L
            var retried = false
            isObserving = true
            try {
                if (observeEpoch.get() != myObserveEpoch) {
                    throw CancellationException("観測を中止しました")
                }
                pendingResponses.remove(MSG_OBSERVE_RESPONSE)?.cancel()
                var res = try {
                    requestRaw(what, MSG_OBSERVE_RESPONSE, null, timeoutMs)
                } catch (_: TimeoutCancellationException) {
                    if (observeEpoch.get() != myObserveEpoch) {
                        throw CancellationException("観測を中止しました")
                    }
                    emitJsonEvent("ft_log") {
                        put("message", "IPC OBSERVE what=$what タイムアウト(${timeoutMs}ms) -> STOP後に1回再試行")
                    }
                    runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                    if (!withDistance) {
                        throw IllegalStateException("FTConnect 測角応答タイムアウト")
                    }
                    retried = true
                    kotlinx.coroutines.delay(220)
                    if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                    try {
                        requestRaw(what, MSG_OBSERVE_RESPONSE, null, retryTimeoutMs)
                    } catch (_: TimeoutCancellationException) {
                        runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                        if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                        throw IllegalStateException("FTConnect 観測応答タイムアウト (視準・ターゲット・測距モードを確認してください)")
                    }
                } catch (_: CancellationException) {
                    throw CancellationException("観測を中止しました")
                } ?: throw IllegalStateException("FTConnect 観測応答タイムアウト (what=$what)")

                if (observeEpoch.get() != myObserveEpoch || res.getBoolean("aborted", false)) {
                    throw CancellationException("観測を中止しました")
                }

                var err = res.getString("error_message")
                var haVal = readDoubleCompat(res, "observe_angle_h")
                var vaVal = readDoubleCompat(res, "observe_angle_v")
                var sdVal = readDoubleCompat(res, "observe_slant_distance")
                var hasHa = haVal.isFinite()
                var hasSd = sdVal.isFinite() && sdVal > 0.001

                // Never mutate target_lock_mode or target_type during observe();
                // if the first response returned without SD and without an instrument error (e.g. stale angle-only packet), retry once cleanly.
                if (withDistance && !hasSd && !retried && err.isNullOrEmpty() && observeEpoch.get() == myObserveEpoch) {
                    runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 500) }
                    kotlinx.coroutines.delay(200)
                    if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                    res = try {
                        requestRaw(what, MSG_OBSERVE_RESPONSE, null, retryTimeoutMs) ?: res
                    } catch (_: TimeoutCancellationException) {
                        runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                        if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                        throw IllegalStateException("FTConnect 観測応答タイムアウト (視準・ターゲット・測距モードを確認してください)")
                    }
                    if (observeEpoch.get() != myObserveEpoch || res.getBoolean("aborted", false)) {
                        throw CancellationException("観測を中止しました")
                    }
                    err = res.getString("error_message")
                    haVal = readDoubleCompat(res, "observe_angle_h")
                    vaVal = readDoubleCompat(res, "observe_angle_v")
                    sdVal = readDoubleCompat(res, "observe_slant_distance")
                    hasHa = haVal.isFinite()
                    hasSd = sdVal.isFinite() && sdVal > 0.001
                }

                if (!err.isNullOrEmpty()) {
                    throw IllegalStateException(err)
                }
                if (withDistance && !hasSd) {
                    throw IllegalStateException("FTConnect 測距値(SD)を取得できませんでした")
                }

                return@withLock JSONObject().apply {
                    if (hasHa) put("haRad", haVal)
                    if (vaVal.isFinite()) put("vaRad", vaVal)
                    if (hasSd) put("sd", sdVal)
                    if (res.containsKey("auto_lock_state")) put("prismLocked", res.getBoolean("auto_lock_state"))
                    res.getString("battery_state")?.toIntOrNull()?.let { put("batteryPct", it) }
                }
            } finally {
                isObserving = false
                withContext(NonCancellable) {
                    withTimeoutOrNull(1200) {
                        resumeMonitoringLocked()
                    }
                }
            }
        }
    }

    suspend fun search(hRangeDeg: Float = 15.0f, vRangeDeg: Float = 15.0f): Boolean = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        isSearching = true
        try {
            if (cachedTargetLockMode == 0) {
                runCatching {
                    val lockRes = requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                        putInt("target_lock_mode", 1)
                    }, 3000)
                    if (lockRes?.getBoolean("working_mode_change_result", false) == true) {
                        cachedTargetLockMode = 1
                        emitJsonEvent("settings") {
                            put("targetType", cachedTargetType)
                            put("activeTargetId", cachedActiveTargetId)
                            put("useLaser", cachedUseLaser)
                            put("guideLight", cachedGuideLight)
                            put("targetLockMode", cachedTargetLockMode)
                        }
                    }
                }
            }
            val res = requestRaw(MSG_SEARCH_START, MSG_SEARCH_START_RESPONSE, Bundle().apply {
                putFloat("search_param_h", hRangeDeg)
                putFloat("search_param_v", vRangeDeg)
            }, 24000) ?: throw IllegalStateException("FTConnect プリズムサーチ応答タイムアウト")
            val err = res.getString("error_message")
            val ok = res.getBoolean("search_start_result", false)
            if (!ok && !err.isNullOrEmpty()) {
                throw IllegalStateException(err)
            }
            return@withLock ok
        } finally {
            isSearching = false
            resumeMonitoringLocked()
        }
    }

    suspend fun stopSearch(): Boolean {
        if (!isSearching) return true
        isSearching = false
        val res = runCatching {
            requestRaw(MSG_SEARCH_STOP, MSG_SEARCH_STOP_RESPONSE, null, 1500)
        }.getOrNull()
        return res?.getBoolean("search_stop_result", false) ?: false
    }

    suspend fun turnTo(haRad: Double, vaRad: Double): Boolean = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        val wasTracking = isTrackingSessionActive
        if (wasTracking) {
            isTrackingSessionActive = false
            runCatching { requestRaw(MSG_TRACKING_STOP, MSG_TRACKING_STOP_RESPONSE, null, 1200) }
            runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 500) }
        }
        pauseMonitoringLocked()
        isRotating = true
        var restoreLockMode: Int? = null
        try {
            emitJsonEvent("ft_log") {
                put("message", "IPC TX ROTATE_START(10900) ha=${"%.5f".format(haRad)} va=${"%.5f".format(vaRad)} lock=$cachedTargetLockMode wasTrk=$wasTracking")
            }
            val bundle = Bundle().apply {
                putDouble("observe_angle_h", haRad)
                putDouble("observe_angle_v", vaRad)
            }
            var res = requestRaw(MSG_ROTATE_START, MSG_ROTATE_START_RESPONSE, bundle, 14000)
                ?: throw IllegalStateException("FTConnect 自動旋回応答タイムアウト")
            var ok = extractRotateResult(res)
            var err = res.getString("error_message")

            // If Autolock / Finelock prevents slewing away from prism, temporarily drop lockMode to Manual (0) and retry once
            if (!ok && cachedTargetLockMode != 0) {
                val prevLock = cachedTargetLockMode
                emitJsonEvent("ft_log") {
                    put("message", "IPC ROTATE_START(10900) 初回失敗 (err=${err ?: "false"}) -> lockMode=0 で再試行")
                }
                if (setLockModeRaw(0)) {
                    restoreLockMode = prevLock
                    kotlinx.coroutines.delay(50)
                    res = requestRaw(MSG_ROTATE_START, MSG_ROTATE_START_RESPONSE, Bundle().apply {
                        putDouble("observe_angle_h", haRad)
                        putDouble("observe_angle_v", vaRad)
                    }, 14000) ?: res
                    ok = extractRotateResult(res)
                    err = res.getString("error_message")
                }
            }

            emitJsonEvent("ft_log") {
                put("message", "IPC RX ROTATE_START_RESPONSE ok=$ok ${summarizeBundle(res)}")
            }
            if (!ok) {
                throw IllegalStateException(
                    err?.takeIf { it.isNotEmpty() } ?: "FTConnect 自動旋回が拒否または完了しませんでした"
                )
            }
            return@withLock true
        } finally {
            isRotating = false
            restoreLockMode?.let { prevLock ->
                if (isConnected) {
                    kotlinx.coroutines.delay(120)
                    if (!setLockModeRaw(prevLock)) {
                        kotlinx.coroutines.delay(180)
                        setLockModeRaw(prevLock)
                    }
                }
            }
            if (wasTracking && isConnected) {
                val trkRes = runCatching {
                    requestRaw(MSG_TRACKING_START, MSG_TRACKING_START_RESPONSE, null, 2000)
                }.getOrNull()
                val trkOk = trkRes?.getBoolean("tracking_start_result", trkRes.getBoolean("result", false)) ?: false
                isTrackingSessionActive = trkOk
                if (!trkOk) resumeMonitoringLocked()
            } else {
                resumeMonitoringLocked()
            }
        }
    }

    suspend fun turnBy(
        deltaHaRad: Double,
        deltaVaRad: Double,
        allowLockFallback: Boolean = true
    ): Boolean = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        val wasTracking = isTrackingSessionActive
        if (wasTracking) {
            isTrackingSessionActive = false
            runCatching { requestRaw(MSG_TRACKING_STOP, MSG_TRACKING_STOP_RESPONSE, null, 1200) }
            runCatching { requestRaw(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 500) }
        }
        pauseMonitoringLocked()
        isRotating = true
        var restoreLockMode: Int? = null
        try {
            emitJsonEvent("ft_log") {
                put("message", "IPC TX ROTATE_BY_START(10920) dHa=${"%.5f".format(deltaHaRad)} dVa=${"%.5f".format(deltaVaRad)} lock=$cachedTargetLockMode wasTrk=$wasTracking")
            }
            var res = requestRaw(MSG_ROTATE_BY_START, MSG_ROTATE_BY_START_RESPONSE, Bundle().apply {
                putDouble("observe_angle_h", deltaHaRad)
                putDouble("observe_angle_v", deltaVaRad)
            }, 14000) ?: throw IllegalStateException("FTConnect 相対旋回応答タイムアウト")
            var ok = extractRotateResult(res)
            var err = res.getString("error_message")

            if (allowLockFallback && !ok && cachedTargetLockMode != 0) {
                val prevLock = cachedTargetLockMode
                emitJsonEvent("ft_log") {
                    put("message", "IPC ROTATE_BY_START(10920) 初回失敗 (err=${err ?: "false"}) -> lockMode=0 で再試行")
                }
                if (setLockModeRaw(0)) {
                    restoreLockMode = prevLock
                    kotlinx.coroutines.delay(50)
                    res = requestRaw(MSG_ROTATE_BY_START, MSG_ROTATE_BY_START_RESPONSE, Bundle().apply {
                        putDouble("observe_angle_h", deltaHaRad)
                        putDouble("observe_angle_v", deltaVaRad)
                    }, 14000) ?: res
                    ok = extractRotateResult(res)
                    err = res.getString("error_message")
                }
            }

            emitJsonEvent("ft_log") {
                put("message", "IPC RX ROTATE_BY_START_RESPONSE ok=$ok ${summarizeBundle(res)}")
            }
            if (!ok) {
                throw IllegalStateException(
                    err?.takeIf { it.isNotEmpty() } ?: "FTConnect 相対旋回が拒否または完了しませんでした"
                )
            }
            return@withLock true
        } finally {
            isRotating = false
            restoreLockMode?.let { prevLock ->
                if (isConnected) {
                    kotlinx.coroutines.delay(120)
                    if (!setLockModeRaw(prevLock)) {
                        kotlinx.coroutines.delay(180)
                        setLockModeRaw(prevLock)
                    }
                }
            }
            if (wasTracking && isConnected) {
                val trkRes = runCatching {
                    requestRaw(MSG_TRACKING_START, MSG_TRACKING_START_RESPONSE, null, 2000)
                }.getOrNull()
                val trkOk = trkRes?.getBoolean("tracking_start_result", trkRes.getBoolean("result", false)) ?: false
                isTrackingSessionActive = trkOk
                if (!trkOk) resumeMonitoringLocked()
            } else {
                resumeMonitoringLocked()
            }
        }
    }

    suspend fun startJoystick(direction: Int, speed: Int): Boolean {
        ensureConnected()
        val clampedSpeed = speed.coerceIn(0, 3)
        val myStartEpoch = joystickStartEpoch.incrementAndGet()
        val stopEpochAtEntry = joystickStopEpoch.get()
        return joystickMutex.withLock {
            if (joystickStopEpoch.get() != stopEpochAtEntry || joystickStartEpoch.get() != myStartEpoch) {
                return@withLock false
            }
            if (isObserving || isRotating || isSearching) {
                emitJsonEvent("ft_log") {
                    put("message", "IPC JOYSTICK skipped while operation busy (obs=$isObserving rot=$isRotating search=$isSearching dir=$direction speed=$clampedSpeed)")
                }
                return@withLock false
            }
            isJoystickActive = true
            activeJoystickDir = direction
            activeJoystickSpeed = clampedSpeed
            emitJsonEvent("ft_log") {
                put("message", "IPC TX JOYSTICK dir=$direction speed=$clampedSpeed")
            }
            val res = runCatching {
                requestRaw(MSG_JOYSTICK_TURN_START, MSG_JOYSTICK_TURN_START_RESPONSE, Bundle().apply {
                    putInt("joystick_turn_direction", direction)
                    putInt("joystick_turn_speed", clampedSpeed)
                }, 2500)
            }.getOrNull()
            // Only send STOP if an explicit stop was requested while startJoystick was in flight;
            // never stop the servo when superseded by a newer startJoystick (keep-alive or direction change).
            if (joystickStopEpoch.get() != stopEpochAtEntry) {
                isJoystickActive = false
                activeJoystickDir = Int.MIN_VALUE
                activeJoystickSpeed = Int.MIN_VALUE
                runCatching { requestRaw(MSG_JOYSTICK_TURN_STOP, MSG_JOYSTICK_TURN_STOP_RESPONSE, null, 700) }
                lastJoystickStopAtMs = System.currentTimeMillis()
                return@withLock false
            }
            val err = res?.getString("error_message")
            val explicitOk = when {
                res == null -> false
                res.containsKey("joystick_turn_start_result") -> res.getBoolean("joystick_turn_start_result", false)
                res.containsKey("result") -> res.getBoolean("result", false)
                else -> err.isNullOrEmpty()
            }
            if (!err.isNullOrEmpty()) {
                isJoystickActive = false
                activeJoystickDir = Int.MIN_VALUE
                activeJoystickSpeed = Int.MIN_VALUE
                emitJsonEvent("ft_error") {
                    put("what", MSG_JOYSTICK_TURN_START)
                    put("message", err)
                }
                return@withLock false
            }
            if (res != null && !explicitOk) {
                isJoystickActive = false
                activeJoystickDir = Int.MIN_VALUE
                activeJoystickSpeed = Int.MIN_VALUE
                emitJsonEvent("ft_log") {
                    put("message", "IPC RX JOYSTICK_START rejected (dir=$direction speed=$clampedSpeed) ${summarizeBundle(res)}")
                }
                return@withLock false
            }
            if (res != null && !res.isEmpty) {
                emitJsonEvent("ft_log") {
                    put("message", "IPC RX JOYSTICK_START ${summarizeBundle(res)}")
                }
            }
            res != null
        }
    }

    suspend fun stopJoystick() {
        joystickStartEpoch.incrementAndGet()
        joystickStopEpoch.incrementAndGet()
        val wasRotating = isRotating
        val wasSearching = isSearching
        isJoystickActive = false
        activeJoystickDir = Int.MIN_VALUE
        activeJoystickSpeed = Int.MIN_VALUE
        isRotating = false
        isSearching = false
        if (!isConnected) return
        // Never block on joystickMutex or opMutex so release-stop always fires immediately
        runCatching { requestRaw(MSG_JOYSTICK_TURN_STOP, MSG_JOYSTICK_TURN_STOP_RESPONSE, null, 700) }
        lastJoystickStopAtMs = System.currentTimeMillis()
        if (wasRotating) {
            runCatching { requestRaw(MSG_ROTATE_TO_STOP, MSG_ROTATE_TO_STOP_RESPONSE, null, 700) }
        }
        if (wasSearching) {
            runCatching { requestRaw(MSG_SEARCH_STOP, MSG_SEARCH_STOP_RESPONSE, null, 700) }
        }
    }

    suspend fun setLockMode(lockMode: Int): JSONObject = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        try {
            emitJsonEvent("ft_log") {
                put("message", "IPC TX SET_LOCK_MODE lockMode=$lockMode (cached=$cachedTargetLockMode)")
            }
            val res = requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                putInt("target_lock_mode", lockMode)
            }, 5000) ?: throw IllegalStateException("FTConnect 追尾モード変更タイムアウト")
            val ok = res.getBoolean("working_mode_change_result", false)
            val err = res.getString("error_message")
            if (ok) {
                cachedTargetLockMode = lockMode
            } else if (!err.isNullOrEmpty()) {
                throw IllegalStateException(err)
            } else {
                throw IllegalStateException("FTConnect 追尾モード変更が拒否されました (lockMode=$lockMode)")
            }
            return@withLock JSONObject().apply {
                put("ok", ok)
                put("targetLockMode", lockMode)
            }
        } finally {
            resumeMonitoringLocked()
        }
    }

    suspend fun setTargetAndLaser(
        targetType: Int,
        activeTargetId: Int,
        useLaser: Boolean,
        guideLight: Boolean,
        targetLockMode: Int? = null
    ): JSONObject = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        try {
            val resolvedTargetId = if (activeTargetId > 0) activeTargetId else cachedActiveTargetId
            var appliedTargetId = resolvedTargetId
            var effectiveLockMode = if (targetType == 1) 0 else (targetLockMode ?: cachedTargetLockMode)
            if (targetType == 1 && (cachedTargetLockMode != 0 || cachedTargetType != 1)) {
                val lockRes = runCatching {
                    requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                        putInt("target_lock_mode", 0)
                    }, 3500)
                }.getOrNull()
                if (lockRes?.getBoolean("working_mode_change_result", false) == true) {
                    cachedTargetLockMode = 0
                }
                effectiveLockMode = 0
                kotlinx.coroutines.delay(120)
            }

            emitJsonEvent("ft_log") {
                put(
                    "message",
                    "IPC TX SET_SETTING_PARAM targetType=$targetType targetId=$resolvedTargetId useLaser=$useLaser guideLight=$guideLight lockMode=$effectiveLockMode"
                )
            }

            suspend fun sendSettingParam(tType: Int, lMode: Int, tId: Int = resolvedTargetId): Bundle? {
                return requestRaw(MSG_SET_SETTING_PARAM, MSG_SET_SETTING_PARAM_RESPONSE, Bundle().apply {
                    putInt("target_type", tType)
                    putInt("active_target_id", tId)
                    putBoolean("use_laser", useLaser)
                    putBoolean("guide_light", guideLight)
                    putInt("target_lock_mode", lMode)
                }, 5000)
            }

            var appliedTargetType = targetType
            var res = sendSettingParam(targetType, effectiveLockMode, resolvedTargetId)
                ?: throw IllegalStateException("FTConnect ターゲット/レーザー設定タイムアウト")
            var ok = res.getBoolean("set_parameter_result", false)
            var err = res.getString("error_message")

            emitJsonEvent("ft_log") {
                put("message", "IPC RX SET_SETTING_PARAM ok=$ok targetType=$targetType ${summarizeBundle(res)}")
            }

            // DR (non-prism) fallback: retry with active_target_id = 0 when a prism target id is rejected
            if (!ok && targetType == 1 && resolvedTargetId != 0) {
                val drRetryRes = sendSettingParam(1, 0, 0)
                if (drRetryRes != null) {
                    emitJsonEvent("ft_log") {
                        put("message", "IPC RX SET_SETTING_PARAM(DR targetId=0) ${summarizeBundle(drRetryRes)}")
                    }
                    if (drRetryRes.getBoolean("set_parameter_result", false)) {
                        appliedTargetType = 1
                        appliedTargetId = 0
                        effectiveLockMode = 0
                        ok = true
                        err = null
                    } else {
                        err = drRetryRes.getString("error_message") ?: err
                    }
                }
            }

            // Reflective sheet fallback: try manual lock (0) or standard targetType=0 if rejected
            if (!ok && targetType == 2) {
                if (effectiveLockMode != 0) {
                    val lockRes = runCatching {
                        requestRaw(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                            putInt("target_lock_mode", 0)
                        }, 3000)
                    }.getOrNull()
                    if (lockRes?.getBoolean("working_mode_change_result", false) == true) {
                        effectiveLockMode = 0
                        cachedTargetLockMode = 0
                    }
                    res = sendSettingParam(2, effectiveLockMode, resolvedTargetId) ?: res
                    ok = res.getBoolean("set_parameter_result", false)
                    err = res.getString("error_message")
                }
                if (!ok) {
                    val fallbackRes = sendSettingParam(0, effectiveLockMode, resolvedTargetId)
                    if (fallbackRes?.getBoolean("set_parameter_result", false) == true) {
                        appliedTargetType = 0
                        ok = true
                        err = null
                    }
                }
            }

            if (ok) {
                cachedTargetType = appliedTargetType
                cachedActiveTargetId = appliedTargetId
                cachedUseLaser = useLaser
                cachedGuideLight = guideLight
                cachedTargetLockMode = effectiveLockMode
                lastTargetSwitchAtMs = System.currentTimeMillis()
            } else {
                throw IllegalStateException(
                    if (!err.isNullOrEmpty()) err else "FTConnect ターゲット/レーザー設定が拒否されました"
                )
            }
            return@withLock JSONObject().apply {
                put("ok", ok)
                put("targetType", appliedTargetType)
                put("activeTargetId", appliedTargetId)
                put("useLaser", useLaser)
                put("guideLight", guideLight)
                put("targetLockMode", cachedTargetLockMode)
            }
        } finally {
            resumeMonitoringLocked()
        }
    }

    suspend fun setGuideLight(enabled: Boolean): JSONObject = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        try {
            emitJsonEvent("ft_log") {
                put("message", "IPC TX SET_GUIDELIGHT enabled=$enabled")
            }
            val res = runCatching {
                requestRaw(MSG_SET_GUIDELIGHT, MSG_SET_GUIDELIGHT_RESPONSE, Bundle().apply {
                    putBoolean("guide_light", enabled)
                }, 4000)
            }.getOrNull()
            val directOk = res?.getBoolean("guide_light_result", false) ?: false
            val directErr = res?.getString("error_message")

            if (directOk) {
                cachedGuideLight = enabled
                return@withLock JSONObject().apply {
                    put("ok", true)
                    put("guideLight", enabled)
                    put("method", "MSG_SET_GUIDELIGHT")
                }
            }

            // Fallback: Some Trimble S5 / FTConnect builds apply guide_light via MSG_SET_SETTING_PARAM (10210)
            emitJsonEvent("ft_log") {
                put(
                    "message",
                    "IPC SET_GUIDELIGHT(10260) 未成功 (ok=$directOk err=${directErr ?: "timeout"}) -> SET_SETTING_PARAM(10210) へフォールバック"
                )
            }
            val safeLockMode = if (cachedTargetType == 1) 0 else cachedTargetLockMode
            val paramRes = requestRaw(MSG_SET_SETTING_PARAM, MSG_SET_SETTING_PARAM_RESPONSE, Bundle().apply {
                putInt("target_type", cachedTargetType)
                putInt("active_target_id", cachedActiveTargetId)
                putBoolean("use_laser", cachedUseLaser)
                putBoolean("guide_light", enabled)
                putInt("target_lock_mode", safeLockMode)
            }, 4500)
            val paramOk = paramRes?.getBoolean("set_parameter_result", false) ?: false
            val paramErr = paramRes?.getString("error_message")
            if (paramOk) {
                cachedGuideLight = enabled
                return@withLock JSONObject().apply {
                    put("ok", true)
                    put("guideLight", enabled)
                    put("method", "MSG_SET_SETTING_PARAM")
                }
            }

            val errMsg = paramErr?.takeIf { it.isNotEmpty() }
                ?: directErr?.takeIf { it.isNotEmpty() }
                ?: "FTConnect ガイドライト設定が応答しませんでした (10260/10210)"
            throw IllegalStateException(errMsg)
        } finally {
            resumeMonitoringLocked()
        }
    }

    suspend fun setStatusLight(enabled: Boolean): JSONObject = opMutex.withLock {
        ensureConnected()
        stopActiveJoystickLocked()
        pauseMonitoringLocked()
        try {
            val res = requestRaw(MSG_SET_STATUS_LIGHT, MSG_SET_STATUS_LIGHT_RESPONSE, Bundle().apply {
                putBoolean("status_light", enabled)
            }, 4500) ?: throw IllegalStateException("FTConnect ステータスライト応答タイムアウト")
            val ok = res.getBoolean("status_light_result", false)
            val err = res.getString("error_message")
            if (!ok) {
                throw IllegalStateException(
                    if (!err.isNullOrEmpty()) err else "FTConnect ステータスライト設定が拒否されました"
                )
            }
            return@withLock JSONObject().apply {
                put("ok", true)
                put("statusLight", enabled)
            }
        } finally {
            resumeMonitoringLocked()
        }
    }

    suspend fun setZeroHorizonAngle(angleRad: Double) {
        ensureConnected()
        sendFireAndForget(MSG_SET_ZERO_HORIZON_ANGLE, Bundle().apply {
            putDouble("zero_horizon_Angle", angleRad)
        })
    }

    suspend fun close() {
        val wasConnected = isConnected
        isConnected = false
        wantMonitoring = false
        isMonitoringActive = false
        loggedFirstMonitoringBundle = false
        isTrackingSessionActive = false
        isTrackingRpcStarted = false
        joystickStartEpoch.incrementAndGet()
        joystickStopEpoch.incrementAndGet()
        isJoystickActive = false
        activeJoystickDir = Int.MIN_VALUE
        activeJoystickSpeed = Int.MIN_VALUE
        isRotating = false
        isSearching = false
        isObserving = false
        observeEpoch.incrementAndGet()
        if (serviceBound && serviceMessenger != null) {
            if (wasConnected) {
                runCatching { requestRaw(MSG_MONITORING_STOP, MSG_MONITORING_STOP_RESPONSE, null, 1000) }
                runCatching { requestRaw(MSG_DISCONNECT_TRIMBLE_TS, MSG_DISCONNECT_TRIMBLE_TS_RESPONSE, null, 1500) }
            }
            runCatching { context.unbindService(serviceConnection) }
        }
        serviceBound = false
        serviceMessenger = null
        pendingResponses.values.forEach { it.cancel() }
        pendingResponses.clear()
        requestToResponseMap.clear()
        connectionLabel = "FTConnect未接続"
    }
}
