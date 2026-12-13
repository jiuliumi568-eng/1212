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
import kotlinx.coroutines.channels.Channel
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

    private data class IpcResponse(
        val arg1: Int,
        val arg2: Int,
        val data: Bundle
    )

    private var serviceMessenger: Messenger? = null
    private var serviceBound = false
    private var bindDeferred: CompletableDeferred<Boolean>? = null
    private val pendingResponses = ConcurrentHashMap<Int, CompletableDeferred<IpcResponse>>()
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
    private val searchEpoch = AtomicLong(0L)
    @Volatile private var observeChannel: Channel<IpcResponse>? = null
    @Volatile private var searchStateChannel: Channel<IpcResponse>? = null
    @Volatile private var monitoringLockWaiter: CompletableDeferred<Boolean>? = null
    @Volatile private var lastKnownPrismLocked: Boolean? = null
    @Volatile private var lastLoggedAutoLockRaw: String? = null
    @Volatile private var lastTargetSwitchAtMs: Long = 0L

    // Cached FTConnect settings from MSG_GET_SETTING_PARAM_RESPONSE
    @Volatile private var cachedTargetType: Int = 0
    @Volatile private var cachedActiveTargetId: Int = 0
    @Volatile private var cachedPrismTargetId: Int = 0
    @Volatile private var cachedUseLaser: Boolean = false
    @Volatile private var cachedGuideLight: Boolean = true
    @Volatile private var cachedTargetLockMode: Int = 1
    @Volatile private var settingsLoadedFromService: Boolean = false

    private val incomingHandler = object : Handler(Looper.getMainLooper()) {
        override fun handleMessage(msg: Message) {
            val rawData = msg.data?.apply { classLoader = context.classLoader }
            val resp = IpcResponse(msg.arg1, msg.arg2, rawData ?: Bundle())
            val waiter = pendingResponses.remove(msg.what)
            if (waiter != null) {
                waiter.complete(resp)
            } else {
                val mappedRespWhat = requestToResponseMap.remove(msg.what)
                if (mappedRespWhat != null) {
                    pendingResponses.remove(mappedRespWhat)?.complete(resp)
                }
            }
            if (msg.what == MSG_OBSERVE_RESPONSE) {
                observeChannel?.trySend(resp)
            } else if (msg.what == MSG_SEARCH_STATE) {
                searchStateChannel?.trySend(resp)
            }
            handleServiceNotification(msg.what, msg.arg1, msg.arg2, rawData)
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

    private fun readBooleanCompat(data: Bundle, key: String, defaultValue: Boolean = false): Boolean {
        if (!data.containsKey(key)) return defaultValue
        @Suppress("DEPRECATION")
        val raw = data.get(key) ?: return defaultValue
        return when (raw) {
            is Boolean -> raw
            is Number -> raw.toInt() != 0
            is String -> {
                val s = raw.trim().lowercase()
                when {
                    s == "true" || s == "1" || s == "yes" || s == "on" || s == "ok" -> true
                    s == "false" || s == "0" || s == "no" || s == "off" || s == "ng" || s.isEmpty() -> false
                    s.contains("unlock") || s.contains("lost") || s.contains("none") -> false
                    s.contains("lock") || s.contains("catch") || s.contains("found") -> true
                    else -> s.toIntOrNull()?.let { it != 0 } ?: defaultValue
                }
            }
            else -> defaultValue
        }
    }

    private fun readIntCompat(data: Bundle, key: String, defaultValue: Int): Int {
        if (!data.containsKey(key)) return defaultValue
        @Suppress("DEPRECATION")
        val raw = data.get(key) ?: return defaultValue
        return when (raw) {
            is Number -> raw.toInt()
            is Boolean -> if (raw) 1 else 0
            is String -> raw.trim().toIntOrNull() ?: defaultValue
            else -> defaultValue
        }
    }

    private fun readBatteryPctCompat(data: Bundle): Int? {
        if (!data.containsKey("battery_state")) return null
        @Suppress("DEPRECATION")
        val raw = data.get("battery_state") ?: return null
        return when (raw) {
            is Number -> raw.toInt()
            is String -> raw.trim().toIntOrNull()
            else -> null
        }
    }

    private fun isInProgressStateString(raw: Any?): Boolean {
        val s = (raw as? String)?.trim()?.lowercase() ?: return false
        return s.contains("searching") ||
            s.contains("in_progress") ||
            s.contains("progress") ||
            s.contains("running") ||
            s.contains("busy") ||
            s.contains("wait") ||
            s == "-1"
    }

    private fun readAutoLockState(data: Bundle?): Boolean? {
        if (data == null) return null
        val keys = listOf("auto_lock_state", "lock_state", "prism_lock", "prism_lock_state")
        for (key in keys) {
            if (data.containsKey(key)) {
                @Suppress("DEPRECATION")
                val raw = data.get(key)
                if (isInProgressStateString(raw)) return null
                val parsed = readBooleanCompat(data, key)
                val rawDesc = "$key=${raw}(${raw?.javaClass?.simpleName ?: "null"})->$parsed"
                if (rawDesc != lastLoggedAutoLockRaw) {
                    lastLoggedAutoLockRaw = rawDesc
                    emitJsonEvent("ft_log") {
                        put("message", "IPC AUTO_LOCK_STATE $rawDesc")
                    }
                }
                return parsed
            }
        }
        return null
    }

    private fun readSearchOrLockState(data: Bundle?): Boolean? {
        if (data == null) return null
        readAutoLockState(data)?.let { return it }
        val extraKeys = listOf(
            "search_state",
            "search_result",
            "target_lock_state",
            "tracking_state",
            "locked",
            "prism_detected",
            "is_locked",
            "result"
        )
        for (key in extraKeys) {
            if (data.containsKey(key)) {
                @Suppress("DEPRECATION")
                val raw = data.get(key) ?: continue
                if (isInProgressStateString(raw)) return null
                if (raw is Number && raw.toInt() < 0) return null
                val parsed = readBooleanCompat(data, key)
                val rawDesc = "$key=${raw}(${raw.javaClass.simpleName})->$parsed"
                if (rawDesc != lastLoggedAutoLockRaw) {
                    lastLoggedAutoLockRaw = rawDesc
                    emitJsonEvent("ft_log") {
                        put("message", "IPC SEARCH_STATE_PARSED $rawDesc")
                    }
                }
                return parsed
            }
        }
        return null
    }

    private fun readResultFlag(data: Bundle?, vararg keys: String): Boolean? {
        if (data == null) return null
        for (key in keys) {
            if (data.containsKey(key)) {
                return readBooleanCompat(data, key, false)
            }
        }
        return null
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
                    val norm = raw.trim().lowercase()
                    val isStatusOnly = lower.contains("status") && !lower.contains("err") && !lower.contains("warn")
                    val isBenignStatus = isStatusOnly && (
                        norm == "ok" || norm == "none" || norm == "normal" ||
                            norm == "0" || norm == "1" || norm == "true" ||
                            norm == "success" || norm == "ready" || norm == "locked" ||
                            norm == "unlocked" || norm == "searching" || norm == "idle" ||
                            norm == "active" || norm == "complete" || norm == "completed" ||
                            norm == "done"
                        )
                    if (!isBenignStatus) {
                        val existing = target.optString("error", "")
                        if (existing.isEmpty()) target.put("error", raw)
                    }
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
                val locked = readAutoLockState(data)
                if (locked != null) {
                    lastKnownPrismLocked = locked
                    monitoringLockWaiter?.complete(locked)
                    monitoringLockWaiter = null
                }
                emitJsonEvent("monitoring") {
                    val ha = readDoubleCompat(data, "observe_angle_h")
                    val va = readDoubleCompat(data, "observe_angle_v")
                    if (ha.isFinite()) put("haRad", ha)
                    if (va.isFinite()) put("vaRad", va)
                    if (locked != null) {
                        put("prismLocked", locked)
                    }
                    readBatteryPctCompat(data)?.let { put("batteryPct", it) }
                    val err = data.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_OBSERVE_RESPONSE -> {
                if (data == null) return
                val locked = readAutoLockState(data)
                if (locked != null) {
                    lastKnownPrismLocked = locked
                }
                emitJsonEvent("observe") {
                    val ha = readDoubleCompat(data, "observe_angle_h")
                    val va = readDoubleCompat(data, "observe_angle_v")
                    val sd = readDoubleCompat(data, "observe_slant_distance")
                    if (ha.isFinite()) put("haRad", ha)
                    if (va.isFinite()) put("vaRad", va)
                    if (sd.isFinite() && sd > 0.001) put("sd", sd)
                    if (locked != null) {
                        put("prismLocked", locked)
                    }
                    readBatteryPctCompat(data)?.let { put("batteryPct", it) }
                    val err = data.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_GET_SETTING_PARAM_RESPONSE -> {
                if (data != null) {
                    cachedTargetType = readIntCompat(data, "target_type", cachedTargetType)
                    val gotTargetId = readIntCompat(data, "active_target_id", cachedActiveTargetId)
                    cachedActiveTargetId = gotTargetId
                    if (cachedTargetType != 1 && gotTargetId > 0) {
                        cachedPrismTargetId = gotTargetId
                    }
                    cachedUseLaser = readBooleanCompat(data, "use_laser", cachedUseLaser)
                    cachedGuideLight = readBooleanCompat(data, "guide_light", cachedGuideLight)
                    cachedTargetLockMode = readIntCompat(data, "target_lock_mode", cachedTargetLockMode)
                    settingsLoadedFromService = true
                    emitJsonEvent("settings") {
                        put("targetType", cachedTargetType)
                        put("activeTargetId", cachedActiveTargetId)
                        put("prismTargetId", cachedPrismTargetId)
                        put("useLaser", cachedUseLaser)
                        put("guideLight", cachedGuideLight)
                        put("targetLockMode", cachedTargetLockMode)
                    }
                }
            }

            MSG_GET_PRISM_TARGET_RESPONSE -> {
                if (data != null) {
                    var tid = listOf("active_target_id", "prism_target_id", "target_id", "id", "target")
                        .firstNotNullOfOrNull { k ->
                            if (data.containsKey(k)) readIntCompat(data, k, 0).takeIf { it > 0 } else null
                        } ?: 0
                    if (tid <= 0) {
                        for (arrKey in listOf("target_ids", "prism_target_ids", "targets")) {
                            if (!data.containsKey(arrKey)) continue
                            @Suppress("DEPRECATION")
                            val rawArr = data.get(arrKey)
                            val firstPos = when (rawArr) {
                                is IntArray -> rawArr.firstOrNull { it > 0 }
                                is List<*> -> rawArr.mapNotNull { (it as? Number)?.toInt() ?: it?.toString()?.toIntOrNull() }.firstOrNull { it > 0 }
                                else -> null
                            }
                            if (firstPos != null && firstPos > 0) {
                                tid = firstPos
                                break
                            }
                        }
                    }
                    if (tid > 0) {
                        cachedPrismTargetId = tid
                        if (cachedTargetType != 1) {
                            cachedActiveTargetId = tid
                        }
                    }
                }
            }

            MSG_SEARCH_STATE -> {
                val locked = readSearchOrLockState(data)
                if (locked != null) {
                    lastKnownPrismLocked = locked
                }
                emitJsonEvent("search_state") {
                    if (locked != null) {
                        put("prismLocked", locked)
                    }
                    val err = data?.getString("error_message")
                    if (!err.isNullOrEmpty()) put("error", err)
                    appendExtraTiltAndErrorFields(this, arg1, arg2, data)
                }
            }

            MSG_TRACKING_STATE_CHANGED -> {
                val locked = readSearchOrLockState(data)
                if (locked != null) {
                    lastKnownPrismLocked = locked
                }
                emitJsonEvent("tracking_state") {
                    if (data != null) {
                        val ha = readDoubleCompat(data, "observe_angle_h")
                        val va = readDoubleCompat(data, "observe_angle_v")
                        val sd = readDoubleCompat(data, "observe_slant_distance")
                        if (ha.isFinite()) put("haRad", ha)
                        if (va.isFinite()) put("vaRad", va)
                        if (sd.isFinite() && sd > 0.001) put("sd", sd)
                    }
                    if (locked != null) {
                        put("prismLocked", locked)
                    }
                    if (data != null) {
                        readBatteryPctCompat(data)?.let { put("batteryPct", it) }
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
                settingsLoadedFromService = false
                lastKnownPrismLocked = null
                lastLoggedAutoLockRaw = null
                observeEpoch.incrementAndGet()
                searchEpoch.incrementAndGet()
                observeChannel?.close()
                observeChannel = null
                searchStateChannel?.close()
                searchStateChannel = null
                monitoringLockWaiter?.cancel()
                monitoringLockWaiter = null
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

    private suspend fun requestRawIpc(
        what: Int,
        responseWhat: Int,
        bundle: Bundle? = null,
        timeoutMs: Long = 8000
    ): IpcResponse {
        val deferred = CompletableDeferred<IpcResponse>()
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

    private suspend fun requestRaw(
        what: Int,
        responseWhat: Int,
        bundle: Bundle? = null,
        timeoutMs: Long = 8000
    ): Bundle? = requestRawIpc(what, responseWhat, bundle, timeoutMs).data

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
        val permOk = permRes?.let { readBooleanCompat(it, "check_permission_result", false) } ?: false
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
        val connOk = connRes?.let { readBooleanCompat(it, "connect_bluetooth_result", false) } ?: false
        if (!connOk) {
            val errMsg = connRes?.getString("error_message")
            throw IllegalStateException(
                if (!errMsg.isNullOrEmpty()) "FTConnect BT接続失敗: $errMsg"
                else "FTConnect経由でTS ($address) に接続できませんでした"
            )
        }

        isConnected = true
        settingsLoadedFromService = false
        lastKnownPrismLocked = null
        lastLoggedAutoLockRaw = null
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
        if (cachedPrismTargetId <= 0) {
            runCatching {
                request(MSG_GET_PRISM_TARGET, MSG_GET_PRISM_TARGET_RESPONSE, null, 2000)
            }
        }
        val monRes = runCatching {
            opMutex.withLock {
                requestRawIpc(MSG_MONITORING_START, MSG_MONITORING_START_RESPONSE, null, 5000)
            }
        }.getOrNull()
        isMonitoringActive = monRes != null

        return connectionLabel
    }

    suspend fun getSettings(): JSONObject = opMutex.withLock {
        ensureConnected()
        pauseMonitoringLocked()
        try {
            runCatching {
                requestRawIpc(MSG_GET_SETTING_PARAM, MSG_GET_SETTING_PARAM_RESPONSE, null, 4000)
            }
            if (cachedPrismTargetId <= 0) {
                runCatching {
                    requestRawIpc(MSG_GET_PRISM_TARGET, MSG_GET_PRISM_TARGET_RESPONSE, null, 1800)
                }
            }
            return@withLock JSONObject().apply {
                put("ok", true)
                put("targetType", cachedTargetType)
                put("activeTargetId", cachedActiveTargetId)
                put("prismTargetId", cachedPrismTargetId)
                put("useLaser", cachedUseLaser)
                put("guideLight", cachedGuideLight)
                put("targetLockMode", cachedTargetLockMode)
                lastKnownPrismLocked?.let { put("prismLocked", it) }
            }
        } finally {
            resumeMonitoringLocked()
        }
    }

    private suspend fun pauseMonitoringLocked() {
        if (!isMonitoringActive) return
        runCatching {
            requestRawIpc(MSG_MONITORING_STOP, MSG_MONITORING_STOP_RESPONSE, null, 900)
        }
        isMonitoringActive = false
        kotlinx.coroutines.delay(80)
    }

    private suspend fun resumeMonitoringLocked() {
        if (!wantMonitoring || isMonitoringActive || isTrackingSessionActive || !isConnected) return
        val res = runCatching {
            requestRawIpc(MSG_MONITORING_START, MSG_MONITORING_START_RESPONSE, null, 1500)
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
                if (readResultFlag(lockRes, "working_mode_change_result", "lock_mode_result", "set_lock_mode_result", "result") == true) {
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
            requestRawIpc(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                putInt("target_lock_mode", lockMode)
            }, 3500)
        }.getOrNull()
        var ok = readResultFlag(
            lockRes?.data,
            "working_mode_change_result",
            "lock_mode_result",
            "set_lock_mode_result",
            "result"
        ) ?: false
        if (!ok) {
            val targetTypeForLock = if (lockMode != 0 && cachedTargetType == 1) 0 else cachedTargetType
            val targetIdForLock = if (targetTypeForLock != 1) {
                if (cachedActiveTargetId > 0) cachedActiveTargetId else cachedPrismTargetId
            } else {
                0
            }
            val paramRes = runCatching {
                requestRawIpc(MSG_SET_SETTING_PARAM, MSG_SET_SETTING_PARAM_RESPONSE, Bundle().apply {
                    putInt("target_type", targetTypeForLock)
                    putInt("active_target_id", targetIdForLock)
                    putBoolean("use_laser", cachedUseLaser)
                    putBoolean("guide_light", cachedGuideLight)
                    putInt("target_lock_mode", lockMode)
                }, 4000)
            }.getOrNull()
            ok = readResultFlag(paramRes?.data, "set_parameter_result", "result") ?: false
            if (ok) {
                cachedTargetType = targetTypeForLock
                cachedActiveTargetId = targetIdForLock
            }
        }
        if (ok) {
            cachedTargetLockMode = lockMode
            if (lockMode == 0) {
                lastKnownPrismLocked = false
            }
            emitJsonEvent("settings") {
                put("targetType", cachedTargetType)
                put("activeTargetId", cachedActiveTargetId)
                put("prismTargetId", cachedPrismTargetId)
                put("useLaser", cachedUseLaser)
                put("guideLight", cachedGuideLight)
                put("targetLockMode", cachedTargetLockMode)
            }
        }
        return ok
    }

    private fun extractRotateResult(res: Bundle): Boolean {
        val err = res.getString("error_message")
        if (res.containsKey("rotate_result")) return readBooleanCompat(res, "rotate_result", false)
        if (res.containsKey("rotate_to_result")) return readBooleanCompat(res, "rotate_to_result", false)
        if (res.containsKey("rotate_start_result")) return readBooleanCompat(res, "rotate_start_result", false)
        if (res.containsKey("rotate_by_result")) return readBooleanCompat(res, "rotate_by_result", false)
        if (res.containsKey("result")) return readBooleanCompat(res, "result", false)
        return err.isNullOrEmpty()
    }

    suspend fun stopObserve() {
        observeEpoch.incrementAndGet()
        isObserving = false
        observeChannel?.trySend(
            IpcResponse(-1, 0, Bundle().apply { putBoolean("aborted", true) })
        )
        pendingResponses.remove(MSG_OBSERVE_RESPONSE)?.complete(
            IpcResponse(-1, 0, Bundle().apply { putBoolean("aborted", true) })
        )
        if (isConnected) {
            val stopSent = runCatching {
                requestRawIpc(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 700)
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

    private suspend fun awaitObserveShot(
        what: Int,
        withDistance: Boolean,
        timeoutMs: Long,
        myObserveEpoch: Long
    ): IpcResponse {
        val ch = Channel<IpcResponse>(Channel.UNLIMITED)
        observeChannel = ch
        pendingResponses.remove(MSG_OBSERVE_RESPONSE)?.cancel()
        try {
            sendFireAndForget(what, null)
            return withTimeout(timeoutMs) {
                var lastPartial: IpcResponse? = null
                val startMs = System.currentTimeMillis()
                while (true) {
                    val remaining = timeoutMs - (System.currentTimeMillis() - startMs)
                    if (remaining <= 0L) {
                        lastPartial?.let { return@withTimeout it }
                        throw TimeoutCancellationException("Observe response timeout")
                    }
                    val waitSlice = if (lastPartial != null) minOf(remaining, 3500L) else remaining
                    val msg = withTimeoutOrNull(waitSlice) { ch.receive() }
                    if (msg == null) {
                        lastPartial?.let { return@withTimeout it }
                        throw TimeoutCancellationException("Observe response timeout")
                    }
                    if (observeEpoch.get() != myObserveEpoch || msg.data.getBoolean("aborted", false)) {
                        return@withTimeout msg
                    }
                    val err = msg.data.getString("error_message")
                    val explicitReject =
                        (msg.data.containsKey("observe_result") && !readBooleanCompat(msg.data, "observe_result", true)) ||
                            (msg.data.containsKey("result") && !readBooleanCompat(msg.data, "result", true))
                    val sdVal = readDoubleCompat(msg.data, "observe_slant_distance")
                    val hasSd = sdVal.isFinite() && sdVal > 0.001
                    if (!withDistance || !err.isNullOrEmpty() || explicitReject || hasSd) {
                        return@withTimeout msg
                    }
                    lastPartial = msg
                    emitJsonEvent("ft_log") {
                        put("message", "IPC OBSERVE 中間応答(SD未確定): ${summarizeBundle(msg.data)} -> 測距完了待機")
                    }
                }
                @Suppress("UNREACHABLE_CODE")
                throw IllegalStateException("Unreachable")
            }
        } finally {
            if (observeChannel === ch) {
                observeChannel = null
            }
            ch.close()
        }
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
                runCatching { requestRawIpc(MSG_TRACKING_STOP, MSG_TRACKING_STOP_RESPONSE, null, 1200) }
                kotlinx.coroutines.delay(100)
            }
            val fastMode = isTrackingSessionActive
            if (!fastMode) {
                emitJsonEvent("ft_log") {
                    put("message", "IPC TX OBSERVE what=$what (withDistance=$withDistance, targetType=$cachedTargetType, targetId=$cachedActiveTargetId, lockMode=$cachedTargetLockMode, monitoring=$isMonitoringActive)")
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
                var ipcRes = try {
                    awaitObserveShot(what, withDistance, timeoutMs, myObserveEpoch)
                } catch (_: TimeoutCancellationException) {
                    if (observeEpoch.get() != myObserveEpoch) {
                        throw CancellationException("観測を中止しました")
                    }
                    emitJsonEvent("ft_log") {
                        put("message", "IPC OBSERVE what=$what タイムアウト(${timeoutMs}ms) -> STOP後に1回再試行")
                    }
                    runCatching { requestRawIpc(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                    if (!withDistance) {
                        throw IllegalStateException("FTConnect 測角応答タイムアウト")
                    }
                    retried = true
                    kotlinx.coroutines.delay(200)
                    if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                    try {
                        awaitObserveShot(what, withDistance, retryTimeoutMs, myObserveEpoch)
                    } catch (_: TimeoutCancellationException) {
                        runCatching { requestRawIpc(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                        if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                        throw IllegalStateException("FTConnect 観測応答タイムアウト (視準・ターゲット・測距モードを確認してください)")
                    }
                } catch (_: CancellationException) {
                    throw CancellationException("観測を中止しました")
                }

                var res = ipcRes.data
                if (observeEpoch.get() != myObserveEpoch || res.getBoolean("aborted", false)) {
                    throw CancellationException("観測を中止しました")
                }

                var err = res.getString("error_message")
                var haVal = readDoubleCompat(res, "observe_angle_h")
                var vaVal = readDoubleCompat(res, "observe_angle_v")
                var sdVal = readDoubleCompat(res, "observe_slant_distance")
                var hasHa = haVal.isFinite()
                var hasSd = sdVal.isFinite() && sdVal > 0.001

                var explicitReject =
                    (res.containsKey("observe_result") && !readBooleanCompat(res, "observe_result", true)) ||
                        (res.containsKey("result") && !readBooleanCompat(res, "result", true))

                if (withDistance && !hasSd && !retried && err.isNullOrEmpty() && observeEpoch.get() == myObserveEpoch) {
                    runCatching { requestRawIpc(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 500) }
                    kotlinx.coroutines.delay(180)
                    if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                    ipcRes = try {
                        awaitObserveShot(what, withDistance, retryTimeoutMs, myObserveEpoch)
                    } catch (_: TimeoutCancellationException) {
                        runCatching { requestRawIpc(MSG_OBSERVE_STOP, MSG_OBSERVE_STOP_RESPONSE, null, 600) }
                        if (observeEpoch.get() != myObserveEpoch) throw CancellationException("観測を中止しました")
                        throw IllegalStateException("FTConnect 観測応答タイムアウト (視準・ターゲット・測距モードを確認してください)")
                    }
                    res = ipcRes.data
                    if (observeEpoch.get() != myObserveEpoch || res.getBoolean("aborted", false)) {
                        throw CancellationException("観測を中止しました")
                    }
                    err = res.getString("error_message")
                    haVal = readDoubleCompat(res, "observe_angle_h")
                    vaVal = readDoubleCompat(res, "observe_angle_v")
                    sdVal = readDoubleCompat(res, "observe_slant_distance")
                    hasHa = haVal.isFinite()
                    hasSd = sdVal.isFinite() && sdVal > 0.001
                    explicitReject =
                        (res.containsKey("observe_result") && !readBooleanCompat(res, "observe_result", true)) ||
                            (res.containsKey("result") && !readBooleanCompat(res, "result", true))
                }

                if (!err.isNullOrEmpty()) {
                    throw IllegalStateException(err)
                }
                if (explicitReject && !hasSd) {
                    throw IllegalStateException("FTConnect 測距が拒否されました (${summarizeBundle(res)})")
                }
                if (withDistance && !hasSd) {
                    throw IllegalStateException("FTConnect 測距値(SD)を取得できませんでした")
                }

                val obsLocked = readSearchOrLockState(res)
                if (obsLocked != null) {
                    lastKnownPrismLocked = obsLocked
                }

                return@withLock JSONObject().apply {
                    if (hasHa) put("haRad", haVal)
                    if (vaVal.isFinite()) put("vaRad", vaVal)
                    if (hasSd) put("sd", sdVal)
                    if (obsLocked != null) put("prismLocked", obsLocked)
                    readBatteryPctCompat(res)?.let { put("batteryPct", it) }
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

    suspend fun search(hRangeDeg: Float = 15.0f, vRangeDeg: Float = 15.0f): Boolean {
        val mySearchEpoch = searchEpoch.get()
        return opMutex.withLock {
            ensureConnected()
            if (searchEpoch.get() != mySearchEpoch) {
                return@withLock false
            }
            stopActiveJoystickLocked()
            pauseMonitoringLocked()
            isSearching = true
            val stateCh = Channel<IpcResponse>(Channel.UNLIMITED)
            searchStateChannel = stateCh
            try {
                // Ensure non-DR prism/sheet mode and Autolock/Finelock working mode before searching
                if (cachedTargetType == 1) {
                    val restoreId = if (cachedPrismTargetId > 0) cachedPrismTargetId else 0
                    val paramRes = runCatching {
                        requestRawIpc(MSG_SET_SETTING_PARAM, MSG_SET_SETTING_PARAM_RESPONSE, Bundle().apply {
                            putInt("target_type", 0)
                            putInt("active_target_id", restoreId)
                            putBoolean("use_laser", cachedUseLaser)
                            putBoolean("guide_light", cachedGuideLight)
                            putInt("target_lock_mode", 1)
                        }, 4000)
                    }.getOrNull()
                    if (paramRes?.data?.let { readBooleanCompat(it, "set_parameter_result", false) } == true) {
                        cachedTargetType = 0
                        cachedActiveTargetId = restoreId
                        cachedTargetLockMode = 1
                        kotlinx.coroutines.delay(150)
                    }
                } else if (cachedTargetLockMode == 0 || !settingsLoadedFromService) {
                    val wantedLock = if (cachedTargetLockMode == 2) 2 else 1
                    if (setLockModeRaw(wantedLock)) {
                        kotlinx.coroutines.delay(100)
                    }
                }

                if (searchEpoch.get() != mySearchEpoch) {
                    return@withLock false
                }

                data class SearchAttemptResult(
                    val locked: Boolean,
                    val startOk: Boolean,
                    val error: String?,
                    val attemptElapsedMs: Long,
                    val sawTerminalFalse: Boolean
                )

                val hardwareAbortRegex = Regex("tilt|チルト|整準|補償|範囲外|中止|cancel", RegexOption.IGNORE_CASE)

                val totalSearchDeadlineMs = System.currentTimeMillis() + 24000L

                suspend fun runSearchAttempt(bundle: Bundle, label: String): SearchAttemptResult {
                    while (stateCh.tryReceive().isSuccess) { /* drain stale state events */ }
                    emitJsonEvent("ft_log") {
                        put("message", "IPC TX SEARCH_START(10300) [$label] lockMode=$cachedTargetLockMode targetType=$cachedTargetType targetId=$cachedActiveTargetId")
                    }
                    val t0 = System.currentTimeMillis()
                    val startTimeoutMs = (totalSearchDeadlineMs - t0).coerceIn(3000L, 20000L)
                    val ipcRes = requestRawIpc(MSG_SEARCH_START, MSG_SEARCH_START_RESPONSE, bundle, startTimeoutMs)
                    val elapsed = System.currentTimeMillis() - t0
                    emitJsonEvent("ft_log") {
                        put("message", "IPC RX SEARCH_START_RESPONSE(10301) [$label] ${elapsed}ms arg1=${ipcRes.arg1} arg2=${ipcRes.arg2} ${summarizeBundle(ipcRes.data)}")
                    }
                    val err = ipcRes.data.getString("error_message")
                    val startOk = when {
                        ipcRes.data.containsKey("search_start_result") -> readBooleanCompat(ipcRes.data, "search_start_result", false)
                        ipcRes.data.containsKey("result") -> readBooleanCompat(ipcRes.data, "result", false)
                        !err.isNullOrEmpty() -> false
                        else -> ipcRes.arg1 >= 0
                    }
                    if (!startOk || searchEpoch.get() != mySearchEpoch) {
                        return SearchAttemptResult(
                            locked = false,
                            startOk = startOk,
                            error = err,
                            attemptElapsedMs = System.currentTimeMillis() - t0,
                            sawTerminalFalse = false
                        )
                    }

                    // 10301 succeeded: check if lock state was already confirmed inside 10301
                    val inlineLock = readSearchOrLockState(ipcRes.data)
                    if (inlineLock == true) {
                        lastKnownPrismLocked = true
                        return SearchAttemptResult(
                            locked = true,
                            startOk = true,
                            error = null,
                            attemptElapsedMs = System.currentTimeMillis() - t0,
                            sawTerminalFalse = false
                        )
                    }

                    // Wait for MSG_SEARCH_STATE (10305) when 10301 returns quickly as an async ACK
                    val budgetLeft = (totalSearchDeadlineMs - System.currentTimeMillis()).coerceAtLeast(1500L)
                    val stateWaitMs = minOf(if (elapsed < 1000L) 16000L else 3000L, budgetLeft)
                    val waitStart = System.currentTimeMillis()
                    var sawTerminalFalse = false
                    var sawFalseAtMs = 0L
                    while (System.currentTimeMillis() - waitStart < stateWaitMs) {
                        if (searchEpoch.get() != mySearchEpoch) {
                            return SearchAttemptResult(false, true, null, System.currentTimeMillis() - t0, sawTerminalFalse)
                        }
                        val remainingWait = (stateWaitMs - (System.currentTimeMillis() - waitStart)).coerceAtLeast(1L)
                        // If a "false/unlocked" state arrives right at the beginning (<1.5s), it often reflects
                        // initial "searching/not-locked-yet" state rather than search completion—keep waiting.
                        val sliceMs = if (sawTerminalFalse && (sawFalseAtMs - t0 >= 1500L)) {
                            minOf(remainingWait, 700L)
                        } else if (sawTerminalFalse) {
                            minOf(remainingWait, 4000L)
                        } else {
                            remainingWait
                        }
                        val stMsg = withTimeoutOrNull(sliceMs) { stateCh.receive() } ?: break
                        val stErr = stMsg.data.getString("error_message")
                        if (!stErr.isNullOrEmpty()) {
                            return SearchAttemptResult(
                                locked = false,
                                startOk = true,
                                error = stErr,
                                attemptElapsedMs = System.currentTimeMillis() - t0,
                                sawTerminalFalse = true
                            )
                        }
                        val stLocked = readSearchOrLockState(stMsg.data)
                        if (stLocked == true) {
                            lastKnownPrismLocked = true
                            return SearchAttemptResult(true, true, null, System.currentTimeMillis() - t0, false)
                        }
                        if (stLocked == false) {
                            sawTerminalFalse = true
                            sawFalseAtMs = System.currentTimeMillis()
                        }
                    }

                    if (searchEpoch.get() != mySearchEpoch) {
                        return SearchAttemptResult(false, true, null, System.currentTimeMillis() - t0, sawTerminalFalse)
                    }

                    // If 10305 did not confirm, resume monitoring briefly and read fresh 10810 auto_lock_state
                    if ((!sawTerminalFalse || (sawFalseAtMs - t0 < 1500L)) && inlineLock == null) {
                        val lockDeferred = CompletableDeferred<Boolean>()
                        monitoringLockWaiter = lockDeferred
                        resumeMonitoringLocked()
                        val monLocked = withTimeoutOrNull(1100L) { lockDeferred.await() }
                        if (monitoringLockWaiter === lockDeferred) {
                            monitoringLockWaiter = null
                        }
                        if (monLocked != null) {
                            lastKnownPrismLocked = monLocked
                            return SearchAttemptResult(
                                locked = monLocked,
                                startOk = true,
                                error = null,
                                attemptElapsedMs = System.currentTimeMillis() - t0,
                                sawTerminalFalse = !monLocked
                            )
                        }
                        // Synchronous 10301 search that took >= 600ms without auto_lock_state key -> trust startOk
                        val assumed = elapsed >= 600L
                        return SearchAttemptResult(
                            locked = assumed,
                            startOk = true,
                            error = null,
                            attemptElapsedMs = System.currentTimeMillis() - t0,
                            sawTerminalFalse = false
                        )
                    }

                    return SearchAttemptResult(
                        locked = false,
                        startOk = true,
                        error = null,
                        attemptElapsedMs = System.currentTimeMillis() - t0,
                        sawTerminalFalse = sawTerminalFalse
                    )
                }

                val hRad = Math.toRadians(hRangeDeg.toDouble())
                val vRad = Math.toRadians(vRangeDeg.toDouble())
                val attempts = listOf(
                    "doubleRad=${"%.3f".format(hRad)}x${"%.3f".format(vRad)}" to Bundle().apply {
                        putDouble("search_param_h", hRad)
                        putDouble("search_param_v", vRad)
                    },
                    "doubleDeg=${hRangeDeg}x${vRangeDeg}" to Bundle().apply {
                        putDouble("search_param_h", hRangeDeg.toDouble())
                        putDouble("search_param_v", vRangeDeg.toDouble())
                    },
                    "floatDeg=${hRangeDeg}x${vRangeDeg}" to Bundle().apply {
                        putFloat("search_param_h", hRangeDeg)
                        putFloat("search_param_v", vRangeDeg)
                    },
                    "floatRad=${"%.3f".format(hRad)}x${"%.3f".format(vRad)}" to Bundle().apply {
                        putFloat("search_param_h", hRad.toFloat())
                        putFloat("search_param_v", vRad.toFloat())
                    }
                )

                var lastErr: String? = null
                for ((idx, pair) in attempts.withIndex()) {
                    if (searchEpoch.get() != mySearchEpoch) return@withLock false
                    if (idx > 0 && System.currentTimeMillis() >= totalSearchDeadlineMs - 1500L) {
                        break
                    }
                    if (idx > 0 && isMonitoringActive) {
                        pauseMonitoringLocked()
                    }
                    val res = runSearchAttempt(pair.second, pair.first)
                    if (searchEpoch.get() != mySearchEpoch) return@withLock false
                    if (res.locked) {
                        return@withLock true
                    }
                    if (!res.error.isNullOrEmpty()) {
                        lastErr = res.error
                        if (hardwareAbortRegex.containsMatchIn(res.error)) {
                            throw IllegalStateException(res.error)
                        }
                    }
                    val canFallback = !res.startOk || res.attemptElapsedMs < 4500L
                    if (!canFallback) {
                        break
                    }
                }

                if (!lastErr.isNullOrEmpty()) {
                    throw IllegalStateException(lastErr)
                }
                return@withLock false
            } finally {
                isSearching = false
                if (searchStateChannel === stateCh) {
                    searchStateChannel = null
                }
                chCloseSafe(stateCh)
                monitoringLockWaiter = null
                withContext(NonCancellable) {
                    withTimeoutOrNull(1200) {
                        resumeMonitoringLocked()
                    }
                }
            }
        }
    }

    private fun chCloseSafe(ch: Channel<IpcResponse>) {
        runCatching { ch.close() }
    }

    suspend fun stopSearch(): Boolean {
        searchEpoch.incrementAndGet()
        isSearching = false
        searchStateChannel?.trySend(
            IpcResponse(-1, 0, Bundle().apply { putString("error_message", "サーチを中止しました") })
        )
        pendingResponses.remove(MSG_SEARCH_START_RESPONSE)?.cancel()
        val res = runCatching {
            requestRawIpc(MSG_SEARCH_STOP, MSG_SEARCH_STOP_RESPONSE, null, 1500)
        }.getOrNull()
        return res?.data?.let { readBooleanCompat(it, "search_stop_result", false) } ?: false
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
                put("message", "IPC TX SET_LOCK_MODE lockMode=$lockMode (cached=$cachedTargetLockMode targetType=$cachedTargetType targetId=$cachedActiveTargetId)")
            }
            val ok = setLockModeRaw(lockMode)
            if (!ok) {
                throw IllegalStateException("FTConnect 追尾モード変更が拒否されました (lockMode=$lockMode)")
            }
            return@withLock JSONObject().apply {
                put("ok", true)
                put("targetLockMode", cachedTargetLockMode)
                put("targetType", cachedTargetType)
                put("activeTargetId", cachedActiveTargetId)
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
            val resolvedTargetId = if (targetType == 1) {
                if (activeTargetId > 0) activeTargetId else cachedActiveTargetId
            } else {
                when {
                    activeTargetId > 0 -> activeTargetId
                    cachedActiveTargetId > 0 -> cachedActiveTargetId
                    cachedPrismTargetId > 0 -> cachedPrismTargetId
                    else -> 0
                }
            }
            var appliedTargetId = resolvedTargetId
            var effectiveLockMode = if (targetType == 1) 0 else (targetLockMode ?: cachedTargetLockMode)
            if (targetType == 1 && (cachedTargetLockMode != 0 || cachedTargetType != 1)) {
                val lockRes = runCatching {
                    requestRawIpc(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                        putInt("target_lock_mode", 0)
                    }, 3500)
                }.getOrNull()
                if (readResultFlag(lockRes?.data, "working_mode_change_result", "lock_mode_result", "set_lock_mode_result", "result") == true) {
                    cachedTargetLockMode = 0
                }
                effectiveLockMode = 0
                kotlinx.coroutines.delay(100)
            }

            emitJsonEvent("ft_log") {
                put(
                    "message",
                    "IPC TX SET_SETTING_PARAM targetType=$targetType targetId=$resolvedTargetId prismId=$cachedPrismTargetId useLaser=$useLaser guideLight=$guideLight lockMode=$effectiveLockMode"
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
            var ok = readResultFlag(res, "set_parameter_result", "result") ?: false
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
                    if (readResultFlag(drRetryRes, "set_parameter_result", "result") == true) {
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
                        requestRawIpc(MSG_SET_LOCK_MODE, MSG_SET_LOCK_MODE_RESPONSE, Bundle().apply {
                            putInt("target_lock_mode", 0)
                        }, 3000)
                    }.getOrNull()
                    if (readResultFlag(lockRes?.data, "working_mode_change_result", "lock_mode_result", "set_lock_mode_result", "result") == true) {
                        effectiveLockMode = 0
                        cachedTargetLockMode = 0
                    }
                    res = sendSettingParam(2, effectiveLockMode, resolvedTargetId) ?: res
                    ok = readResultFlag(res, "set_parameter_result", "result") ?: false
                    err = res.getString("error_message")
                }
                if (!ok) {
                    val fallbackRes = sendSettingParam(0, effectiveLockMode, resolvedTargetId)
                    if (fallbackRes != null && readResultFlag(fallbackRes, "set_parameter_result", "result") == true) {
                        appliedTargetType = 0
                        ok = true
                        err = null
                    }
                }
            }

            if (ok) {
                cachedTargetType = appliedTargetType
                cachedActiveTargetId = appliedTargetId
                if (appliedTargetType != 1 && appliedTargetId > 0) {
                    cachedPrismTargetId = appliedTargetId
                }
                cachedUseLaser = useLaser
                cachedGuideLight = guideLight
                cachedTargetLockMode = effectiveLockMode
                if (appliedTargetType == 1 || effectiveLockMode == 0) {
                    lastKnownPrismLocked = false
                }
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
                put("prismTargetId", cachedPrismTargetId)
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
            val directOk = readResultFlag(res, "guide_light_result", "result") ?: false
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
            val paramOk = readResultFlag(paramRes, "set_parameter_result", "result") ?: false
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
        settingsLoadedFromService = false
        lastKnownPrismLocked = null
        lastLoggedAutoLockRaw = null
        joystickStartEpoch.incrementAndGet()
        joystickStopEpoch.incrementAndGet()
        isJoystickActive = false
        activeJoystickDir = Int.MIN_VALUE
        activeJoystickSpeed = Int.MIN_VALUE
        isRotating = false
        isSearching = false
        isObserving = false
        observeEpoch.incrementAndGet()
        searchEpoch.incrementAndGet()
        observeChannel?.close()
        observeChannel = null
        searchStateChannel?.close()
        searchStateChannel = null
        monitoringLockWaiter?.cancel()
        monitoringLockWaiter = null
        if (serviceBound && serviceMessenger != null) {
            if (wasConnected) {
                runCatching { requestRawIpc(MSG_MONITORING_STOP, MSG_MONITORING_STOP_RESPONSE, null, 1000) }
                runCatching { requestRawIpc(MSG_DISCONNECT_TRIMBLE_TS, MSG_DISCONNECT_TRIMBLE_TS_RESPONSE, null, 1500) }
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
