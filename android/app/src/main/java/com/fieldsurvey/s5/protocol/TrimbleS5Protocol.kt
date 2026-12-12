package com.fieldsurvey.s5.protocol

import com.fieldsurvey.s5.transport.S5Transport
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Calendar
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

enum class EdmMode { STD, FSTD, TRK, DR }
enum class TrackingMode { AUTOLOCK, FINELOCK, MANUAL }

/**
 * Trimble S5 5 DR Plus 実機ログ解析（SLIP + バイナリ電文）に基づくプロトコル定義
 */
object TrimbleS5Codec {
    const val SLIP_END: Byte = 0xC0.toByte()
    const val SLIP_ESC: Byte = 0xDB.toByte()
    const val SLIP_ESC_END: Byte = 0xDC.toByte()
    const val SLIP_ESC_ESC: Byte = 0xDD.toByte()

    const val GON_FULL_CIRCLE = 400_000_000.0
    const val VEL_UNITS_PER_DEG_PER_SEC = 4294967296.0 / (360.0 * 1000.0)
    const val TILT_COUNTS_PER_ARCSEC = 10_000_000.0 / 3240.0

    val KEEPALIVE_FRAME = byteArrayOf(0xFF.toByte())
    val STOP_FRAME = byteArrayOf(0x13, 0x07, 0x00, 0x01, 0x02, 0x5B, 0x40)

    fun slipEncode(frame: ByteArray): ByteArray {
        val out = ByteArrayOutputStream(frame.size + 8)
        for (b in frame) {
            when (b) {
                SLIP_END -> {
                    out.write(SLIP_ESC.toInt())
                    out.write(SLIP_ESC_END.toInt())
                }
                SLIP_ESC -> {
                    out.write(SLIP_ESC.toInt())
                    out.write(SLIP_ESC_ESC.toInt())
                }
                else -> out.write(b.toInt())
            }
        }
        out.write(SLIP_END.toInt())
        return out.toByteArray()
    }

    class SlipStreamDecoder {
        private val buf = ByteArrayOutputStream()
        private var escaped = false

        fun push(chunk: ByteArray): List<ByteArray> {
            val frames = mutableListOf<ByteArray>()
            for (b in chunk) {
                when {
                    b == SLIP_END -> {
                        if (buf.size() > 0) {
                            frames.add(buf.toByteArray())
                            buf.reset()
                        }
                        escaped = false
                    }
                    escaped -> {
                        when (b) {
                            SLIP_ESC_END -> buf.write(SLIP_END.toInt())
                            SLIP_ESC_ESC -> buf.write(SLIP_ESC.toInt())
                            else -> buf.write(b.toInt())
                        }
                        escaped = false
                    }
                    b == SLIP_ESC -> escaped = true
                    else -> buf.write(b.toInt())
                }
            }
            return frames
        }
    }

    fun buildJogFrame(haDegPerSec: Double, vaDegPerSec: Double): ByteArray {
        val clampedHa = haDegPerSec.coerceIn(-40.0, 40.0)
        val clampedVa = vaDegPerSec.coerceIn(-25.0, 25.0)
        val vHa = (clampedHa * VEL_UNITS_PER_DEG_PER_SEC).roundToInt()
        val vVa = (clampedVa * VEL_UNITS_PER_DEG_PER_SEC).roundToInt()
        val bb = ByteBuffer.allocate(19).order(ByteOrder.LITTLE_ENDIAN)
        bb.put(0x13)
        bb.putShort(19)
        bb.put(0x01)
        bb.put(0x02)
        bb.put(0x73)
        bb.put(0x40)
        bb.putInt(vHa)
        bb.putInt(vVa)
        bb.put(0x02)
        bb.put(0x08)
        bb.put(0x00)
        bb.put(0x00)
        return bb.array()
    }

    fun buildDateSyncFrame(): ByteArray {
        val cal = Calendar.getInstance()
        val bb = ByteBuffer.allocate(11).order(ByteOrder.LITTLE_ENDIAN)
        bb.put(0x13)
        bb.putShort(11)
        bb.put(0x01)
        bb.put(0x02)
        bb.put(0xBF.toByte())
        bb.put(0x40)
        bb.putShort(cal.get(Calendar.YEAR).toShort())
        bb.put((cal.get(Calendar.MONTH) + 1).toByte())
        bb.put(cal.get(Calendar.DAY_OF_MONTH).toByte())
        return bb.array()
    }

    fun buildMeasureFrame(modeByte: Int = 0x02): ByteArray = byteArrayOf(
        0x13, 0x08, 0x00, 0x01, 0x02, 0x69, 0x40, (modeByte and 0xFF).toByte()
    )

    fun buildTurnToFrame(haRad: Double, vaRad: Double): ByteArray {
        val twoPi = 2.0 * PI
        val normHa = ((haRad % twoPi) + twoPi) % twoPi
        val normVa = ((vaRad % twoPi) + twoPi) % twoPi
        val haUnits = (((normHa / twoPi) * 4_000_000.0).roundToInt() % 4_000_000 + 4_000_000) % 4_000_000
        val vaUnits = (((normVa / twoPi) * 4_000_000.0).roundToInt() % 4_000_000 + 4_000_000) % 4_000_000
        val bb = ByteBuffer.allocate(20).order(ByteOrder.LITTLE_ENDIAN)
        bb.put(0x13)
        bb.putShort(20)
        bb.put(0x01)
        bb.put(0x02)
        bb.put(0x6E)
        bb.put(0x40)
        bb.put(0x03)
        bb.putInt(haUnits)
        bb.putInt(vaUnits)
        bb.put(0x64)
        bb.put(0x00)
        bb.put(0x00)
        bb.put(0x00)
        return bb.array()
    }

    fun buildTrackingModeFrame(modeA: Int, modeB: Int): ByteArray = byteArrayOf(
        0x13, 0x0B, 0x00, 0x01, 0x02, 0x99.toByte(), 0x40,
        (modeA and 0xFF).toByte(), 0x01, (modeB and 0xFF).toByte(), 0x01
    )

    fun buildSearchInitFrame(): ByteArray = byteArrayOf(
        0x13, 0x07, 0x00, 0x01, 0x02, 0x98.toByte(), 0x40
    )

    fun buildSearchStartFrame(): ByteArray = byteArrayOf(
        0x13, 0x0A, 0x00, 0x01, 0x02, 0x6B, 0x40, 0x02, 0x02, 0x01
    )

    fun buildEdmConfigFrame(): ByteArray = byteArrayOf(
        0x13, 0x0F, 0x00, 0x01, 0x02, 0x78, 0x40,
        0x01, 0x00, 0x00, 0x00, 0x7C, 0x15, 0x00, 0x00
    )

    fun buildAtmConfigFrame(): ByteArray = byteArrayOf(
        0x13, 0x18, 0x00, 0x01, 0x02, 0x6D, 0x40,
        0x40, 0x42, 0x0F, 0x00, 0x4B, 0xCD.toByte(), 0x11, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x0B, 0x8B.toByte(), 0x02, 0x00, 0x00
    )

    fun buildPreSessionFrame(op: Int, endpoint: Int = 0x02, from: Int = 0x00, to: Int = 0x02): ByteArray =
        byteArrayOf(
            0x0B,
            0x0C,
            0x00,
            (from and 0xFF).toByte(),
            (to and 0xFF).toByte(),
            (op and 0xFF).toByte(),
            (endpoint and 0xFF).toByte(),
            0x39,
            0x30,
            0x00,
            0x00,
            0x00
        )

    fun buildTiltWakeFrame(): ByteArray = byteArrayOf(
        0x13, 0x08, 0x00, 0x01, 0x02, 0x97.toByte(), 0x40, 0x01
    )

    fun withCmdSrc(frame: ByteArray, src: Int): ByteArray {
        if (src == 0x01 || frame.size < 7) return frame
        val t = frame[0].toInt() and 0xFF
        val dst = frame[4].toInt() and 0xFF
        val dir = frame[6].toInt() and 0xFF
        if ((t == 0x13 || t == 0x12 || t == 0x02) && dst == 0x02 && dir == 0x40) {
            val copy = frame.copyOf()
            copy[3] = (src and 0xFF).toByte()
            return copy
        }
        return frame
    }

    fun preSessionFrames(endpoint: Int = 0x02): List<ByteArray> = listOf(
        buildPreSessionFrame(0x09, 0x00, 0x00, 0x00),
        buildPreSessionFrame(0x01, endpoint, 0x00, 0x02),
        buildPreSessionFrame(0x0B, endpoint, 0x00, 0x02)
    )

    fun sessionInitFrames(): List<ByteArray> = listOf(
        hexToBytes("13 09 00 01 02 A0 40 64 00"),
        hexToBytes("13 0B 00 01 02 A1 40 EF 3D 76 09"),
        STOP_FRAME,
        hexToBytes("13 07 00 01 02 AB 40"),
        hexToBytes("13 07 00 01 02 A2 40"),
        buildDateSyncFrame(),
        hexToBytes("13 08 00 01 02 E4 40 02"),
        hexToBytes("13 07 00 01 02 AD 40"),
        hexToBytes("13 08 00 01 02 68 40 05"),
        hexToBytes("13 0B 00 01 02 99 40 01 01 02 01"),
        hexToBytes("13 07 00 01 02 AE 40"),
        hexToBytes("13 07 00 01 02 9F 40"),
        hexToBytes("13 07 00 01 02 BD 40"),
        hexToBytes("13 09 00 01 02 87 40 00 00"),
        hexToBytes("13 0B 00 01 02 99 40 02 01 02 01"),
        buildAtmConfigFrame(),
        hexToBytes("13 08 00 01 02 97 40 04"),
        buildTiltWakeFrame()
    )

    fun defaultHandshakeFrames(): List<ByteArray> = preSessionFrames() + sessionInitFrames()

    fun hexToBytes(hex: String): ByteArray {
        val clean = hex.replace(" ", "").trim()
        if (clean.isEmpty() || clean.length % 2 != 0) return ByteArray(0)
        return ByteArray(clean.length / 2) { i ->
            clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }

    fun gonUnitsToRad(units: Long): Double {
        val norm = ((units % 400_000_000L) + 400_000_000L) % 400_000_000L
        return (norm.toDouble() / GON_FULL_CIRCLE) * (2.0 * PI)
    }

    fun readZeroTerminatedAscii(bytes: ByteArray, start: Int, maxLen: Int): String {
        val end = minOf(bytes.size, start + maxLen)
        val sb = StringBuilder()
        for (i in start until end) {
            val v = bytes[i].toInt() and 0xFF
            if (v == 0) break
            if (v in 32..126) sb.append(v.toChar())
        }
        return sb.toString().trim()
    }
}

data class S5CommandProfile(
    val measureHex: String = "13 08 00 01 02 69 40 02",
    val searchPrismHex: String = "13 0A 00 01 02 6B 40 02 02 01",
    val changeFaceHex: String = "",
    val laserOnHex: String = "",
    val laserOffHex: String = "",
    val haByteOffset: Int = 30,
    val vaByteOffset: Int = 34,
    val sdByteOffset: Int = 54
)

data class S5TelemetryState(
    val haRad: Double = 0.602,
    val vaRad: Double = 1.555,
    val sd: Double = 24.512,
    val hd: Double = 24.509,
    val vd: Double = 0.385,
    val tiltXSec: Double = 1.2,
    val tiltYSec: Double = -0.8,
    val tiltOutOfRange: Boolean = false,
    val compensatorStatus: Int = 2,
    val tempC: Double = 21.5,
    val pressureHpa: Double = 1013.2,
    val face: Int = 1,
    val prismLocked: Boolean = true,
    val edmMode: EdmMode = EdmMode.STD,
    val trackingMode: TrackingMode = TrackingMode.AUTOLOCK,
    val laserPointer: Boolean = false,
    val tracklight: Boolean = true,
    val isMeasuring: Boolean = false,
    val isSearching: Boolean = false,
    val isSlewing: Boolean = false,
    val statusMessage: String = "待機中",
    val lastRawHexLog: String = "",
    val measShotId: Int = 0,
    val batteryPct: Int = 86,
    val tiltZeroCalibrated: Boolean = false,
    val streamRxCount: Int = 0
)

interface TrimbleS5Controller {
    val telemetry: StateFlow<S5TelemetryState>
    suspend fun runHandshake()
    suspend fun disconnectSession()
    suspend fun refreshTiltStream()
    fun calibrateTiltZero(): Boolean
    fun resetTiltCalibration()
    suspend fun sendRawHex(hex: String)
    suspend fun jogServo(haDegPerSec: Double, vaDegPerSec: Double, durationMs: Long = 0L)
    suspend fun stopJog()
    suspend fun measureSingle(): S5TelemetryState
    suspend fun searchPrism(): Boolean
    suspend fun turnToAngles(haRad: Double, vaRad: Double)
    suspend fun changeFace()
    suspend fun setEdmMode(mode: EdmMode)
    suspend fun setTrackingMode(mode: TrackingMode)
    suspend fun toggleLaserPointer()
    suspend fun toggleTracklight()
}

/**
 * 解析済み Trimble S5 バイナリ / SLIP プロトコルで実機を制御するコントローラ
 */
class TrimbleSdkS5Controller(
    private val transport: S5Transport,
    private val scope: CoroutineScope,
    private val profile: S5CommandProfile = S5CommandProfile()
) : TrimbleS5Controller {

    private val _telemetry = MutableStateFlow(S5TelemetryState(statusMessage = "S5 SLIP 初期化待機"))
    override val telemetry: StateFlow<S5TelemetryState> = _telemetry.asStateFlow()

    private val slipDecoder = TrimbleS5Codec.SlipStreamDecoder()
    private var keepaliveJob: Job? = null
    private var jogStopJob: Job? = null
    private var jogKeepAliveJob: Job? = null
    private var slewJob: Job? = null
    private var streamRxCount = 0
    private var activeSessionEndpoint = 0x02
    private var activeCmdSrc = 0x01
    private var lastTiltRawX: Double? = null
    private var lastTiltRawY: Double? = null
    private var tiltZeroRawX: Double? = null
    private var tiltZeroRawY: Double? = null
    @Volatile private var preSessionAckDeferred: CompletableDeferred<ByteArray>? = null
    @Volatile private var pendingCmdAck: Pair<Int, CompletableDeferred<ByteArray>>? = null
    @Volatile private var pendingShotDeferred: CompletableDeferred<S5TelemetryState>? = null
    @Volatile private var expectedPrevShotId: Int = 0
    @Volatile private var expectedPrevSd: Double = 0.0

    init {
        scope.launch {
            transport.incomingBytes.collect { chunk ->
                val frames = slipDecoder.push(chunk)
                for (frame in frames) {
                    parseSlipFrame(frame)
                }
            }
        }
        keepaliveJob = scope.launch {
            while (isActive) {
                delay(2500)
                if (transport.isConnected) {
                    runCatching {
                        transport.write(TrimbleS5Codec.slipEncode(TrimbleS5Codec.KEEPALIVE_FRAME))
                    }
                }
            }
        }
    }

    private fun parseSlipFrame(bytes: ByteArray) {
        if (bytes.size == 1 && (bytes[0].toInt() and 0xFF) == 0xFF) return
        if (bytes.size == 1 && (bytes[0].toInt() and 0xFF) == 0xFE) {
            _telemetry.value = _telemetry.value.copy(
                statusMessage = "SLIP Abort (0xFE)"
            )
            return
        }

        // Resolve Pre-Session 0x2B waiter
        if (bytes.isNotEmpty() && (bytes[0].toInt() and 0xFF) == 0x2B) {
            preSessionAckDeferred?.complete(bytes)
            val serial = if (bytes.size >= 20) TrimbleS5Codec.readZeroTerminatedAscii(bytes, 12, 32) else ""
            if (serial.isNotBlank()) {
                _telemetry.value = _telemetry.value.copy(statusMessage = "Pre-Session 応答 (S/N $serial)")
            }
            return
        }

        // Resolve 0x80 ACK waiter
        if (bytes.size >= 7 && (bytes[6].toInt() and 0xFF) == 0x80) {
            val cmdByte = bytes[5].toInt() and 0xFF
            pendingCmdAck?.let { (expectedCmd, def) ->
                if (expectedCmd == cmdByte) def.complete(bytes)
            }
        }

        // 69-byte Trimble S5 Angle & Sensor Stream (0x64)
        val dstId = if (bytes.size > 4) (bytes[4].toInt() and 0xFF) else 0
        if (bytes.size >= 69 &&
            bytes[0] == 0x02.toByte() &&
            bytes[3] == 0x02.toByte() &&
            dstId >= 0x01 &&
            dstId != 0x02 &&
            bytes[5] == 0x64.toByte() &&
            (bytes[6].toInt() and 0xFF) == 0xC0
        ) {
            streamRxCount += 1
            val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            val shotId = bb.getShort(9).toInt() and 0xFFFF
            val compStatus = bytes[12].toInt() and 0xFF
            val motorStatus = bytes[13].toInt() and 0xFF
            val isMoving = (bytes[14].toInt() and 0xFF) == 0x56
            val trackingA = bytes[16].toInt() and 0xFF
            val batRaw = bytes[20].toInt() and 0xFF
            val measCompleted = (bytes[21].toInt() and 0xFF) == 0x4F
            val haUnits = bb.getInt(30).toLong() and 0xFFFFFFFFL
            val vaUnits = bb.getInt(34).toLong() and 0xFFFFFFFFL
            val haRad = TrimbleS5Codec.gonUnitsToRad(haUnits)
            val vaRad = TrimbleS5Codec.gonUnitsToRad(vaUnits)
            val tiltXRaw = bb.getInt(46).toDouble()
            val tiltYRaw = bb.getInt(50).toDouble()
            val tempRaw = bb.getShort(62).toInt()
            val pressRaw = bb.getShort(64).toInt() and 0xFFFF

            lastTiltRawX = tiltXRaw
            lastTiltRawY = tiltYRaw
            val zeroX = tiltZeroRawX
            val zeroY = tiltZeroRawY
            val isCal = zeroX != null && zeroY != null
            val tiltXSec = ((tiltXRaw - (zeroX ?: 0.0)) / TrimbleS5Codec.TILT_COUNTS_PER_ARCSEC)
            val tiltYSec = ((tiltYRaw - (zeroY ?: 0.0)) / TrimbleS5Codec.TILT_COUNTS_PER_ARCSEC)

            val cur = _telemetry.value
            val sdRaw = if (profile.sdByteOffset >= 0 && bytes.size >= profile.sdByteOffset + 4) {
                bb.getInt(profile.sdByteOffset).toLong() and 0xFFFFFFFFL
            } else 0L
            val sd = if (sdRaw in 1L until 200_000_000L) {
                sdRaw.toDouble() / 100_000.0
            } else cur.sd

            val updated = cur.copy(
                haRad = haRad,
                vaRad = vaRad,
                face = if (vaRad >= PI) 2 else 1,
                sd = sd,
                hd = abs(sd * sin(vaRad)),
                vd = sd * cos(vaRad),
                tiltXSec = tiltXSec,
                tiltYSec = tiltYSec,
                tiltOutOfRange = compStatus == 0x01,
                compensatorStatus = compStatus,
                tempC = if (tempRaw != 0) tempRaw / 10.0 else cur.tempC,
                pressureHpa = if (pressRaw > 5000) pressRaw / 10.0 else cur.pressureHpa,
                batteryPct = if (batRaw in 0..100) batRaw else cur.batteryPct,
                tiltZeroCalibrated = isCal,
                streamRxCount = streamRxCount,
                prismLocked = if (cur.trackingMode != TrackingMode.MANUAL && motorStatus == 0x02) {
                    trackingA == 0x02
                } else cur.prismLocked,
                isSlewing = isMoving || (slewJob?.isActive == true),
                measShotId = shotId,
                statusMessage = when {
                    isMoving -> "S5 旋回中 (0x64)"
                    compStatus == 0x01 -> "要整準 (チルト範囲外 0x64)"
                    else -> "S5 角度受信 (5Hz)"
                }
            )
            _telemetry.value = updated

            pendingShotDeferred?.let { def ->
                if (!def.isCompleted && (
                        measCompleted ||
                        (shotId != 0 && shotId != expectedPrevShotId) ||
                        abs(sd - expectedPrevSd) > 0.00001
                    )
                ) {
                    def.complete(updated)
                }
            }
            return
        }

        val hex = bytes.joinToString(" ") { "%02X".format(it) }
        // Instrument identity response (0xAD)
        if (bytes.size >= 130 && (bytes[5].toInt() and 0xFF) == 0xAD) {
            val model = TrimbleS5Codec.readZeroTerminatedAscii(bytes, 48, 30)
            val serial = TrimbleS5Codec.readZeroTerminatedAscii(bytes, 78, 30)
            _telemetry.value = _telemetry.value.copy(
                statusMessage = "接続: $model (S/N $serial)",
                lastRawHexLog = hex
            )
            return
        }

        // Event 0x62 (firmware status / Bat / Tmp)
        if (bytes.size >= 32 && (bytes[5].toInt() and 0xFF) == 0x62 && (bytes[6].toInt() and 0xFF) == 0xC0) {
            val ascii = bytes.drop(7)
                .map { it.toInt() and 0xFF }
                .filter { it in 32..126 }
                .map { it.toChar() }
                .joinToString("")
            val batMatch = Regex("Bat(\\d+)").find(ascii)
            val tmpMatch = Regex("Tmp(-?\\d+)").find(ascii)
            val nextBat = batMatch?.groupValues?.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 100)
                ?: _telemetry.value.batteryPct
            val nextTmp = tmpMatch?.groupValues?.getOrNull(1)?.toIntOrNull()?.let { it / 10.0 }
                ?: _telemetry.value.tempC
            _telemetry.value = _telemetry.value.copy(
                batteryPct = nextBat,
                tempC = nextTmp,
                statusMessage = "本体情報 (Bat $nextBat% / ${"%.1f".format(nextTmp)}°C)",
                lastRawHexLog = hex
            )
            return
        }

        // Event 0x8C (tilt warning)
        if (bytes.size >= 7 && (bytes[5].toInt() and 0xFF) == 0x8C && (bytes[6].toInt() and 0xFF) == 0xC0) {
            _telemetry.value = _telemetry.value.copy(
                tiltOutOfRange = true,
                statusMessage = "チルト/補償器警告 (0x8C)",
                lastRawHexLog = hex
            )
            return
        }

        _telemetry.value = _telemetry.value.copy(
            statusMessage = "RX (${bytes.size}B)",
            lastRawHexLog = hex
        )
    }

    private suspend fun writeSlip(frame: ByteArray) {
        if (!transport.isConnected) return
        val patched = TrimbleS5Codec.withCmdSrc(frame, activeCmdSrc)
        transport.write(TrimbleS5Codec.slipEncode(patched))
    }

    override suspend fun disconnectSession() {
        slewJob?.cancel()
        jogStopJob?.cancel()
        jogKeepAliveJob?.cancel()
        if (transport.isConnected) {
            runCatching {
                writeSlip(TrimbleS5Codec.STOP_FRAME)
                writeSlip(TrimbleS5Codec.buildPreSessionFrame(0x03, activeSessionEndpoint))
                delay(150L)
            }
        }
        activeSessionEndpoint = 0x02
        activeCmdSrc = 0x01
    }

    override suspend fun refreshTiltStream() {
        if (!transport.isConnected) return
        val frames = listOf(
            TrimbleS5Codec.buildTiltWakeFrame(),
            byteArrayOf(0x13, 0x08, 0x00, 0x01, 0x02, 0x68, 0x40, 0x05),
            byteArrayOf(0x13, 0x07, 0x00, 0x01, 0x02, 0x9F.toByte(), 0x40)
        )
        for (f in frames) {
            writeSlip(f)
            delay(120L)
        }
    }

    override fun calibrateTiltZero(): Boolean {
        val rx = lastTiltRawX ?: return false
        val ry = lastTiltRawY ?: return false
        tiltZeroRawX = rx
        tiltZeroRawY = ry
        _telemetry.value = _telemetry.value.copy(
            tiltXSec = 0.0,
            tiltYSec = 0.0,
            tiltZeroCalibrated = true
        )
        return true
    }

    override fun resetTiltCalibration() {
        tiltZeroRawX = null
        tiltZeroRawY = null
        val rx = lastTiltRawX
        val ry = lastTiltRawY
        _telemetry.value = _telemetry.value.copy(
            tiltXSec = if (rx != null) rx / TrimbleS5Codec.TILT_COUNTS_PER_ARCSEC else _telemetry.value.tiltXSec,
            tiltYSec = if (ry != null) ry / TrimbleS5Codec.TILT_COUNTS_PER_ARCSEC else _telemetry.value.tiltYSec,
            tiltZeroCalibrated = false
        )
    }

    override suspend fun runHandshake() {
        streamRxCount = 0
        activeSessionEndpoint = 0x02
        activeCmdSrc = 0x01
        var gotPreAck = false
        var cuOccupied = false

        val probeFrame = TrimbleS5Codec.buildPreSessionFrame(0x09, 0x00, 0x00, 0x00)
        val discDef = CompletableDeferred<ByteArray>()
        preSessionAckDeferred = discDef
        writeSlip(probeFrame)
        val discReply = withTimeoutOrNull(900L) { discDef.await() }
        preSessionAckDeferred = null
        if (discReply != null) {
            gotPreAck = true
        } else {
            writeSlip(TrimbleS5Codec.KEEPALIVE_FRAME)
            delay(250L)
            val retryDef = CompletableDeferred<ByteArray>()
            preSessionAckDeferred = retryDef
            writeSlip(probeFrame)
            if (withTimeoutOrNull(900L) { retryDef.await() } != null) gotPreAck = true
            preSessionAckDeferred = null
        }

        val openDef = CompletableDeferred<ByteArray>()
        preSessionAckDeferred = openDef
        writeSlip(TrimbleS5Codec.buildPreSessionFrame(0x01, 0x02))
        val openReply = withTimeoutOrNull(900L) { openDef.await() }
        preSessionAckDeferred = null
        if (openReply != null && openReply.size >= 8) {
            gotPreAck = true
            val st = openReply[6].toInt() and 0xFF
            if (st == 0x03) {
                cuOccupied = true
                var acquired = false
                for (ep in listOf(0x03, 0x04, 0x05, 0x01, 0x06)) {
                    val altDef = CompletableDeferred<ByteArray>()
                    preSessionAckDeferred = altDef
                    writeSlip(TrimbleS5Codec.buildPreSessionFrame(0x01, ep))
                    val altReply = withTimeoutOrNull(450L) { altDef.await() }
                    preSessionAckDeferred = null
                    if (altReply != null && altReply.size >= 8) {
                        val altSt = altReply[6].toInt() and 0xFF
                        if (altSt == 0x01 || altSt == 0x02) {
                            val epResp = altReply[7].toInt() and 0xFF
                            activeSessionEndpoint = if (epResp != 0) epResp else ep
                            acquired = true
                            break
                        }
                    }
                }
                if (!acquired) {
                    _telemetry.value = _telemetry.value.copy(
                        statusMessage = "CU接続競合(0x03) — 非破壊でプローブ継続"
                    )
                }
            } else if (st == 0x01 || st == 0x02) {
                val epResp = openReply[7].toInt() and 0xFF
                activeSessionEndpoint = if (epResp != 0) epResp else 0x02
            }
        }

        val linkDef = CompletableDeferred<ByteArray>()
        preSessionAckDeferred = linkDef
        writeSlip(TrimbleS5Codec.buildPreSessionFrame(0x0B, activeSessionEndpoint))
        if (withTimeoutOrNull(650L) { linkDef.await() } != null) gotPreAck = true
        preSessionAckDeferred = null

        if (!gotPreAck && streamRxCount == 0) {
            delay(500L)
        }
        if (gotPreAck) {
            delay(1100L)
        }

        var authRejected = false
        for (frame in TrimbleS5Codec.sessionInitFrames()) {
            val cmdByte = frame[5].toInt() and 0xFF
            val def = CompletableDeferred<ByteArray>()
            pendingCmdAck = cmdByte to def
            writeSlip(frame)
            var ack = withTimeoutOrNull(if (cmdByte == 0xA0 || cmdByte == 0xA1 || cmdByte == 0xAD) 950L else 550L) {
                def.await()
            }
            pendingCmdAck = null

            if (ack == null && cmdByte == 0xA0 && (cuOccupied || activeSessionEndpoint != 0x02)) {
                val candidates = listOf(activeSessionEndpoint, 0x03, 0x04, 0x05).filter { it != 0x01 }.distinct()
                for (srcId in candidates) {
                    activeCmdSrc = srcId
                    val altDef = CompletableDeferred<ByteArray>()
                    pendingCmdAck = 0xA0 to altDef
                    writeSlip(frame)
                    ack = withTimeoutOrNull(600L) { altDef.await() }
                    pendingCmdAck = null
                    if (ack != null) break
                }
                if (ack == null) activeCmdSrc = 0x01
            }

            if (cmdByte == 0xA0) {
                if (ack != null && ack.size >= 8 && (ack[7].toInt() and 0xFF) == 0x62) {
                    delay(1100L)
                    val retryA0 = CompletableDeferred<ByteArray>()
                    pendingCmdAck = 0xA0 to retryA0
                    writeSlip(frame)
                    withTimeoutOrNull(950L) { retryA0.await() }
                    pendingCmdAck = null
                }
                delay(1010L)
            } else if (cmdByte == 0xA1 && ack != null && ack.size >= 8 && (ack[7].toInt() and 0xFF) != 0x00) {
                authRejected = true
            } else if (ack != null && ack.size >= 8 && (ack[7].toInt() and 0xFF) == 0x58) {
                authRejected = true
            }
        }

        _telemetry.value = _telemetry.value.copy(
            statusMessage = when {
                streamRxCount > 0 -> "S5 SLIP 初期化完了"
                authRejected -> "S5 認証失敗 (0xA1=0x63 / 0x58)"
                gotPreAck -> "S5 Pre-Session応答確認 (0x64待機)"
                else -> "S5 応答待機中 (0x2B未受信)"
            }
        )
    }

    override suspend fun sendRawHex(hex: String) {
        val bytes = TrimbleS5Codec.hexToBytes(hex)
        if (bytes.isEmpty()) return
        writeSlip(bytes)
        _telemetry.value = _telemetry.value.copy(lastRawHexLog = "TX(SLIP): $hex")
    }

    override suspend fun jogServo(haDegPerSec: Double, vaDegPerSec: Double, durationMs: Long) {
        slewJob?.cancel()
        jogStopJob?.cancel()
        jogKeepAliveJob?.cancel()
        val effVaDegPerSec = if (_telemetry.value.face == 2) -vaDegPerSec else vaDegPerSec
        val frame = TrimbleS5Codec.buildJogFrame(haDegPerSec, effVaDegPerSec)
        writeSlip(frame)
        _telemetry.value = _telemetry.value.copy(
            isSlewing = true,
            statusMessage = "旋回 0x73 (HA=${"%.1f".format(haDegPerSec)}°/s, VA=${"%.1f".format(effVaDegPerSec)}°/s)"
        )
        if (durationMs > 0L) {
            jogStopJob = scope.launch {
                delay(durationMs)
                stopJog()
            }
        } else {
            jogKeepAliveJob = scope.launch {
                while (isActive) {
                    delay(180L)
                    writeSlip(frame)
                }
            }
        }
    }

    override suspend fun stopJog() {
        slewJob?.cancel()
        jogStopJob?.cancel()
        jogKeepAliveJob?.cancel()
        writeSlip(TrimbleS5Codec.STOP_FRAME)
        _telemetry.value = _telemetry.value.copy(
            isSlewing = false,
            statusMessage = "旋回停止 (0x5B)"
        )
    }

    override suspend fun measureSingle(): S5TelemetryState {
        if (_telemetry.value.isSlewing || jogKeepAliveJob?.isActive == true || jogStopJob?.isActive == true) {
            stopJog()
            delay(220L)
        }
        expectedPrevShotId = _telemetry.value.measShotId
        expectedPrevSd = _telemetry.value.sd
        _telemetry.value = _telemetry.value.copy(isMeasuring = true, statusMessage = "測距実行中 (0x69)")

        val edmDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x78 to edmDef
        writeSlip(TrimbleS5Codec.buildEdmConfigFrame())
        withTimeoutOrNull(450L) { edmDef.await() }
        pendingCmdAck = null

        val shotDef = CompletableDeferred<S5TelemetryState>()
        pendingShotDeferred = shotDef
        val measAckDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x69 to measAckDef
        val measFrame = if (profile.measureHex.isNotEmpty()) {
            TrimbleS5Codec.hexToBytes(profile.measureHex)
        } else {
            TrimbleS5Codec.buildMeasureFrame(0x02)
        }
        writeSlip(measFrame)
        val measAck = withTimeoutOrNull(900L) { measAckDef.await() }
        pendingCmdAck = null

        if (measAck != null && measAck.size >= 8 && (measAck[7].toInt() and 0xFF) != 0x00) {
            pendingShotDeferred = null
            val st = measAck[7].toInt() and 0xFF
            _telemetry.value = _telemetry.value.copy(
                isMeasuring = false,
                statusMessage = if (st == 0x58) "測距拒否 (0x58 未認証)" else "測距エラー (0x%02X)".format(st)
            )
            return _telemetry.value
        }

        val timeoutMs = when (_telemetry.value.edmMode) {
            EdmMode.TRK, EdmMode.FSTD -> 5000L
            EdmMode.DR -> 13000L
            EdmMode.STD -> 9500L
        }
        val completed = if (streamRxCount > 0) {
            withTimeoutOrNull(timeoutMs) { shotDef.await() }
        } else {
            delay(650L)
            null
        }
        pendingShotDeferred = null
        _telemetry.value = (completed ?: _telemetry.value).copy(
            isMeasuring = false,
            statusMessage = if (completed != null) {
                "測距完了 (SD=${"%.3f".format(completed.sd)}m)"
            } else {
                "測距タイムアウト (0x64未更新)"
            }
        )
        return _telemetry.value
    }

    override suspend fun searchPrism(): Boolean {
        _telemetry.value = _telemetry.value.copy(isSearching = true, statusMessage = "プリズム探索中 (0x98/0x6B)")
        val trkDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x99 to trkDef
        writeSlip(TrimbleS5Codec.buildTrackingModeFrame(0x02, 0x02))
        withTimeoutOrNull(450L) { trkDef.await() }
        pendingCmdAck = null

        val initDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x98 to initDef
        writeSlip(TrimbleS5Codec.buildSearchInitFrame())
        val initAck = withTimeoutOrNull(450L) { initDef.await() }
        pendingCmdAck = null
        if (initAck != null && initAck.size >= 8 && (initAck[7].toInt() and 0xFF) != 0x00) {
            val st = initAck[7].toInt() and 0xFF
            _telemetry.value = _telemetry.value.copy(
                isSearching = false,
                statusMessage = if (st == 0x58) "サーチ拒否 (0x58 未認証)" else "サーチ初期化エラー (0x%02X)".format(st)
            )
            return false
        }

        val startDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x6B to startDef
        val searchFrame = if (profile.searchPrismHex.isNotEmpty()) {
            TrimbleS5Codec.hexToBytes(profile.searchPrismHex)
        } else {
            TrimbleS5Codec.buildSearchStartFrame()
        }
        writeSlip(searchFrame)
        val ack = withTimeoutOrNull(900L) { startDef.await() }
        pendingCmdAck = null

        val ackErrStatus = if (ack != null && ack.size >= 8) (ack[7].toInt() and 0xFF) else 0x00
        if (ack != null && ackErrStatus != 0x00) {
            _telemetry.value = _telemetry.value.copy(
                isSearching = false,
                statusMessage = if (ackErrStatus == 0x58) "サーチ拒否 (0x58 未認証)" else "サーチエラー (0x%02X)".format(ackErrStatus)
            )
            return false
        }

        delay(800L)
        val accepted = ack != null && ackErrStatus == 0x00
        _telemetry.value = _telemetry.value.copy(
            isSearching = false,
            trackingMode = TrackingMode.AUTOLOCK,
            prismLocked = _telemetry.value.prismLocked || accepted,
            statusMessage = if (accepted) "プリズム探索コマンド送信完了" else "プリズム探索コマンド無応答"
        )
        return accepted || streamRxCount == 0
    }

    override suspend fun turnToAngles(haRad: Double, vaRad: Double) {
        val normHa = ((haRad % (2.0 * PI)) + 2.0 * PI) % (2.0 * PI)
        val normVa = ((vaRad % (2.0 * PI)) + 2.0 * PI) % (2.0 * PI)
        val targetHa = if (_telemetry.value.face == 1) normHa else (normHa + PI) % (2.0 * PI)
        val targetVa = if (_telemetry.value.face == 1) normVa else (2.0 * PI - normVa) % (2.0 * PI)
        slewToRawAngles(targetHa, targetVa)
    }

    private suspend fun slewToRawAngles(targetHa: Double, targetVa: Double) {
        slewJob?.cancel()
        jogStopJob?.cancel()
        jogKeepAliveJob?.cancel()

        fun signedDeg(target: Double, cur: Double): Double {
            var d = (target - cur) * 180.0 / PI
            while (d > 180.0) d -= 360.0
            while (d < -180.0) d += 360.0
            return d
        }

        writeSlip(TrimbleS5Codec.STOP_FRAME)
        val gotoDef = CompletableDeferred<ByteArray>()
        pendingCmdAck = 0x6E to gotoDef
        writeSlip(TrimbleS5Codec.buildTurnToFrame(targetHa, targetVa))
        val gotoAck = withTimeoutOrNull(900L) { gotoDef.await() }
        pendingCmdAck = null

        val gotoStatus = if (gotoAck != null && gotoAck.size >= 8) (gotoAck[7].toInt() and 0xFF) else 0x00
        if (gotoAck != null && gotoStatus != 0x00) {
            _telemetry.value = _telemetry.value.copy(
                isSlewing = false,
                statusMessage = if (gotoStatus == 0x58) "旋回拒否 (0x6E=0x58 未認証)" else "旋回コマンド拒否 (0x6E=0x%02X)".format(gotoStatus)
            )
            return
        }

        if (gotoAck != null && gotoStatus == 0x00 && streamRxCount > 0) {
            slewJob = scope.launch {
                val startTime = System.currentTimeMillis()
                _telemetry.value = _telemetry.value.copy(isSlewing = true, statusMessage = "自動旋回中 (0x6E GoTo)")
                delay(150L)
                while (isActive) {
                    val cur = _telemetry.value
                    val dHa = abs(signedDeg(targetHa, cur.haRad))
                    val dVa = abs(signedDeg(targetVa, cur.vaRad))
                    if ((dHa <= 0.15 && dVa <= 0.15) || System.currentTimeMillis() - startTime > 12_000L) {
                        _telemetry.value = _telemetry.value.copy(isSlewing = false, statusMessage = "自動旋回完了 (0x6E)")
                        break
                    }
                    delay(120L)
                }
            }
            return
        }

        if (streamRxCount == 0) {
            val cur = _telemetry.value
            val dHa = signedDeg(targetHa, cur.haRad)
            val dVa = signedDeg(targetVa, cur.vaRad)
            val speedHa = if (abs(dHa) > 0.1) (if (dHa > 0) 40.0 else -40.0) else 0.0
            val speedVa = if (abs(dVa) > 0.1) (if (dVa > 0) 25.0 else -25.0) else 0.0
            val durHa = if (speedHa != 0.0) (abs(dHa) / abs(speedHa) * 1000.0).toLong() else 0L
            val durVa = if (speedVa != 0.0) (abs(dVa) / abs(speedVa) * 1000.0).toLong() else 0L
            val dur = maxOf(durHa, durVa).coerceIn(110L, 4000L)
            if (speedHa != 0.0 || speedVa != 0.0) {
                jogServo(speedHa, speedVa, dur)
            }
            return
        }

        slewJob = scope.launch {
            val startTime = System.currentTimeMillis()
            _telemetry.value = _telemetry.value.copy(isSlewing = true, statusMessage = "自動旋回中 (0x73+0x64)")
            while (isActive) {
                val cur = _telemetry.value
                val dHa = signedDeg(targetHa, cur.haRad)
                val dVa = signedDeg(targetVa, cur.vaRad)
                val absHa = abs(dHa)
                val absVa = abs(dVa)
                if ((absHa <= 0.12 && absVa <= 0.12) || System.currentTimeMillis() - startTime > 15_000L) {
                    writeSlip(TrimbleS5Codec.STOP_FRAME)
                    _telemetry.value = _telemetry.value.copy(isSlewing = false, statusMessage = "自動旋回完了 (0x5B)")
                    break
                }
                val sHa = if (absHa <= 0.12) 0.0 else (if (dHa > 0) 1.0 else -1.0) * (absHa * 3.0).coerceIn(2.0, 40.0)
                val sVa = if (absVa <= 0.12) 0.0 else (if (dVa > 0) 1.0 else -1.0) * (absVa * 3.0).coerceIn(2.0, 25.0)
                writeSlip(TrimbleS5Codec.buildJogFrame(sHa, sVa))
                delay(170L)
            }
        }
    }

    override suspend fun changeFace() {
        val cur = _telemetry.value
        val nextFace = if (cur.face == 1) 2 else 1
        _telemetry.value = cur.copy(face = nextFace)
        if (profile.changeFaceHex.isNotEmpty()) {
            sendRawHex(profile.changeFaceHex)
            return
        }
        val targetHa = (cur.haRad + PI) % (2.0 * PI)
        val targetVa = (2.0 * PI - cur.vaRad) % (2.0 * PI)
        slewToRawAngles(targetHa, targetVa)
    }

    override suspend fun setEdmMode(mode: EdmMode) {
        _telemetry.value = _telemetry.value.copy(edmMode = mode)
        writeSlip(TrimbleS5Codec.buildEdmConfigFrame())
    }

    override suspend fun setTrackingMode(mode: TrackingMode) {
        _telemetry.value = _telemetry.value.copy(
            trackingMode = mode,
            prismLocked = if (mode == TrackingMode.MANUAL) false else _telemetry.value.prismLocked
        )
        val modeA = if (mode == TrackingMode.MANUAL) 0x01 else 0x02
        writeSlip(TrimbleS5Codec.buildTrackingModeFrame(modeA, 0x02))
    }

    override suspend fun toggleLaserPointer() {
        val next = !_telemetry.value.laserPointer
        val hex = if (next) profile.laserOnHex else profile.laserOffHex
        if (hex.isNotEmpty()) sendRawHex(hex)
        _telemetry.value = _telemetry.value.copy(laserPointer = next)
    }

    override suspend fun toggleTracklight() {
        _telemetry.value = _telemetry.value.copy(tracklight = !_telemetry.value.tracklight)
    }
}

class SimulatorS5Controller : TrimbleS5Controller {
    private val _telemetry = MutableStateFlow(S5TelemetryState(statusMessage = "S5 シミュレータ稼働中"))
    override val telemetry: StateFlow<S5TelemetryState> = _telemetry.asStateFlow()

    override suspend fun runHandshake() {
        _telemetry.value = _telemetry.value.copy(statusMessage = "シミュレータ ハンドシェイク完了")
    }

    override suspend fun disconnectSession() {}

    override suspend fun refreshTiltStream() {
        _telemetry.value = _telemetry.value.copy(compensatorStatus = 0x02)
    }

    override fun calibrateTiltZero(): Boolean {
        _telemetry.value = _telemetry.value.copy(
            tiltXSec = 0.0,
            tiltYSec = 0.0,
            tiltZeroCalibrated = true
        )
        return true
    }

    override fun resetTiltCalibration() {
        _telemetry.value = _telemetry.value.copy(
            tiltXSec = 1.2,
            tiltYSec = -0.8,
            tiltZeroCalibrated = false
        )
    }

    override suspend fun sendRawHex(hex: String) {
        _telemetry.value = _telemetry.value.copy(lastRawHexLog = "SIM TX: $hex")
    }

    override suspend fun jogServo(haDegPerSec: Double, vaDegPerSec: Double, durationMs: Long) {
        val dtSec = if (durationMs > 0L) durationMs / 1000.0 else 0.4
        val cur = _telemetry.value
        val effVaDegPerSec = if (cur.face == 2) -vaDegPerSec else vaDegPerSec
        val nextHa = (cur.haRad + (haDegPerSec * dtSec) * PI / 180.0 + 2 * PI) % (2 * PI)
        val nextVa = (cur.vaRad + (effVaDegPerSec * dtSec) * PI / 180.0 + 2 * PI) % (2 * PI)
        _telemetry.value = cur.copy(
            haRad = nextHa,
            vaRad = nextVa,
            face = if (nextVa >= PI) 2 else 1,
            statusMessage = "SIM 旋回 0x73"
        )
    }

    override suspend fun stopJog() {
        _telemetry.value = _telemetry.value.copy(isSlewing = false, statusMessage = "SIM 停止 0x5B")
    }

    override suspend fun measureSingle(): S5TelemetryState {
        _telemetry.value = _telemetry.value.copy(isMeasuring = true, statusMessage = "測距中...")
        delay(550)
        val cur = _telemetry.value
        val sd = cur.sd + ((Math.random() - 0.5) * 0.002)
        val hd = abs(sd * sin(cur.vaRad))
        val vd = sd * cos(cur.vaRad)
        _telemetry.value = cur.copy(
            sd = sd,
            hd = hd,
            vd = vd,
            isMeasuring = false,
            statusMessage = "測距完了"
        )
        return _telemetry.value
    }

    override suspend fun searchPrism(): Boolean {
        _telemetry.value = _telemetry.value.copy(isSearching = true, statusMessage = "プリズム探索中...")
        delay(650)
        _telemetry.value = _telemetry.value.copy(
            isSearching = false,
            prismLocked = true,
            statusMessage = "プリズムロック (Autolock)"
        )
        return true
    }

    override suspend fun turnToAngles(haRad: Double, vaRad: Double) {
        val normHa = ((haRad % (2.0 * PI)) + 2.0 * PI) % (2.0 * PI)
        val normVa = ((vaRad % (2.0 * PI)) + 2.0 * PI) % (2.0 * PI)
        val cur = _telemetry.value
        val targetHa = if (cur.face == 1) normHa else (normHa + PI) % (2.0 * PI)
        val targetVa = if (cur.face == 1) normVa else (2.0 * PI - normVa) % (2.0 * PI)
        _telemetry.value = cur.copy(
            haRad = targetHa,
            vaRad = targetVa,
            face = if (targetVa >= PI) 2 else 1,
            statusMessage = "自動旋回完了"
        )
    }

    override suspend fun changeFace() {
        val cur = _telemetry.value
        val nextFace = if (cur.face == 1) 2 else 1
        _telemetry.value = cur.copy(
            face = nextFace,
            haRad = (cur.haRad + PI) % (2 * PI),
            vaRad = (2 * PI - cur.vaRad) % (2 * PI),
            statusMessage = "正反反転 (Face $nextFace)"
        )
    }

    override suspend fun setEdmMode(mode: EdmMode) {
        _telemetry.value = _telemetry.value.copy(edmMode = mode)
    }

    override suspend fun setTrackingMode(mode: TrackingMode) {
        _telemetry.value = _telemetry.value.copy(trackingMode = mode)
    }

    override suspend fun toggleLaserPointer() {
        _telemetry.value = _telemetry.value.copy(laserPointer = !_telemetry.value.laserPointer)
    }

    override suspend fun toggleTracklight() {
        _telemetry.value = _telemetry.value.copy(tracklight = !_telemetry.value.tracklight)
    }
}
