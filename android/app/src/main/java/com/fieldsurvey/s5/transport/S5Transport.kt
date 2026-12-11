package com.fieldsurvey.s5.transport

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothSocket
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Trimble S5 への物理通信レイヤー (Bluetooth Classic SPP / BLE GATT)
 */
interface S5Transport {
    val isConnected: Boolean
    val connectionLabel: String
    val incomingBytes: SharedFlow<ByteArray>
    val connectionLost: SharedFlow<String>
    suspend fun write(data: ByteArray)
    suspend fun close()
}

data class BluetoothDeviceInfo(
    val name: String,
    val address: String,
    val deviceType: String, // "SPP" | "BLE" | "DUAL" | "UNKNOWN"
    val bonded: Boolean,
    val rssi: Int? = null
)

/**
 * Bluetooth Classic SPP (Serial Port Profile) + デバイス検索マネージャ
 * Trimble S5 本体 / Bluetoothシリアルアダプタ接続用 (マルチフォールバック RFCOMM)
 */
class BluetoothSppTransport(
    private val context: Context,
    private val scope: CoroutineScope
) : S5Transport {

    companion object {
        val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

        fun deviceTypeLabel(type: Int): String = when (type) {
            BluetoothDevice.DEVICE_TYPE_CLASSIC -> "SPP"
            BluetoothDevice.DEVICE_TYPE_LE -> "BLE"
            BluetoothDevice.DEVICE_TYPE_DUAL -> "DUAL"
            else -> "UNKNOWN"
        }
    }

    private var socket: BluetoothSocket? = null
    @Volatile private var pendingSocket: BluetoothSocket? = null
    @Volatile private var connectCancelled = false
    private val connectMutex = Mutex()
    private val writeMutex = Mutex()
    private var input: InputStream? = null
    private var output: OutputStream? = null
    private var readJob: Job? = null

    private var discoveryReceiver: BroadcastReceiver? = null
    private var bleScanCallback: ScanCallback? = null
    private var discoveryTimeoutJob: Job? = null
    private val discoveredDevices = ConcurrentHashMap<String, BluetoothDevice>()
    private val discoveredTypes = ConcurrentHashMap<String, String>()
    private val discoveredNames = ConcurrentHashMap<String, String>()

    private val _incomingBytes = MutableSharedFlow<ByteArray>(extraBufferCapacity = 128)
    override val incomingBytes: SharedFlow<ByteArray> = _incomingBytes.asSharedFlow()

    private val _connectionLost = MutableSharedFlow<String>(extraBufferCapacity = 8)
    override val connectionLost: SharedFlow<String> = _connectionLost.asSharedFlow()

    override var isConnected: Boolean = false
        private set

    override var connectionLabel: String = "未接続"
        private set

    private fun getAdapter(): BluetoothAdapter? {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    fun isBluetoothSupported(): Boolean = getAdapter() != null

    fun isBluetoothEnabled(): Boolean = getAdapter()?.isEnabled == true

    fun hasRequiredPermissions(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) ==
                PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_SCAN) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
        }
    }

    @SuppressLint("MissingPermission")
    fun getBondedDevices(): List<BluetoothDeviceInfo> {
        if (!hasRequiredPermissions()) return emptyList()
        val adapter = getAdapter() ?: return emptyList()
        fun deviceSortRank(info: BluetoothDeviceInfo): Int {
            val mac = info.address.uppercase()
            if (mac.startsWith("00:12:F3")) return 0
            if (mac.startsWith("00:01:95")) return 3
            if (Regex("^\\d{6,}$").matches(info.name.trim()) ||
                info.name.contains("S5", ignoreCase = true) ||
                info.name.contains("Trimble", ignoreCase = true)
            ) {
                return 1
            }
            return 2
        }
        return runCatching {
            adapter.bondedDevices.orEmpty().map { dev ->
                discoveredDevices[dev.address] = dev
                val label = deviceTypeLabel(dev.type)
                discoveredTypes[dev.address] = label
                val name = dev.name?.takeIf { it.isNotBlank() } ?: "Bluetooth機器"
                discoveredNames[dev.address] = name
                BluetoothDeviceInfo(
                    name = name,
                    address = dev.address,
                    deviceType = label,
                    bonded = true
                )
            }.sortedWith(compareBy({ deviceSortRank(it) }, { it.name.lowercase() }))
        }.getOrDefault(emptyList())
    }

    @SuppressLint("MissingPermission")
    fun findDeviceByAddress(address: String): BluetoothDevice? {
        discoveredDevices[address]?.let { return it }
        val adapter = getAdapter() ?: return null
        if (hasRequiredPermissions()) {
            adapter.bondedDevices?.firstOrNull { it.address.equals(address, ignoreCase = true) }?.let {
                return it
            }
        }
        return runCatching { adapter.getRemoteDevice(address) }.getOrNull()
    }

    private fun mergeDeviceType(address: String, incomingType: String): String {
        val prev = discoveredTypes[address]
        val merged = when {
            prev == null || prev == "UNKNOWN" -> incomingType
            incomingType == "UNKNOWN" -> prev
            prev == incomingType -> prev
            (prev == "SPP" && incomingType == "BLE") || (prev == "BLE" && incomingType == "SPP") -> "DUAL"
            prev == "DUAL" || incomingType == "DUAL" -> "DUAL"
            else -> prev
        }
        discoveredTypes[address] = merged
        return merged
    }

    @SuppressLint("MissingPermission")
    fun startDiscovery(
        onDeviceFound: (BluetoothDeviceInfo) -> Unit,
        onFinished: () -> Unit
    ) {
        stopDiscovery()
        if (!hasRequiredPermissions()) {
            onFinished()
            return
        }
        val adapter = getAdapter() ?: run {
            onFinished()
            return
        }
        if (!adapter.isEnabled) {
            onFinished()
            return
        }

        // 1. Classic Bluetooth Discovery (Trimble S5 / Parani S50 SPP adapters)
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                when (intent?.action) {
                    BluetoothDevice.ACTION_FOUND -> {
                        val device = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
                        } else {
                            @Suppress("DEPRECATION")
                            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
                        } ?: return
                        val rssi = intent.getShortExtra(BluetoothDevice.EXTRA_RSSI, Short.MIN_VALUE).toInt()
                            .takeIf { it != Short.MIN_VALUE.toInt() }
                        discoveredDevices[device.address] = device
                        val rawName = runCatching { device.name }.getOrNull()?.takeIf { it.isNotBlank() }
                        val resolvedName = rawName ?: discoveredNames[device.address] ?: "不明な機器"
                        discoveredNames[device.address] = resolvedName
                        val rawType = runCatching { device.type }.getOrDefault(BluetoothDevice.DEVICE_TYPE_CLASSIC)
                        val typeLabel = mergeDeviceType(
                            device.address,
                            if (rawType == BluetoothDevice.DEVICE_TYPE_UNKNOWN) "SPP" else deviceTypeLabel(rawType)
                        )
                        onDeviceFound(
                            BluetoothDeviceInfo(
                                name = resolvedName,
                                address = device.address,
                                deviceType = typeLabel,
                                bonded = runCatching { device.bondState == BluetoothDevice.BOND_BONDED }.getOrDefault(false),
                                rssi = rssi
                            )
                        )
                    }
                    BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> {
                        // BLE scan continues until timeout
                    }
                }
            }
        }
        discoveryReceiver = receiver
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            context.registerReceiver(receiver, filter)
        }
        runCatching {
            if (adapter.isDiscovering) adapter.cancelDiscovery()
            adapter.startDiscovery()
        }

        // 2. Staggered BLE Scan (avoids Classic inquiry RF contention on Android tablets)
        val scanner: BluetoothLeScanner? = runCatching { adapter.bluetoothLeScanner }.getOrNull()
        discoveryTimeoutJob = scope.launch {
            delay(4_200)
            if (isActive && hasRequiredPermissions() && scanner != null) {
                runCatching {
                    if (adapter.isDiscovering) adapter.cancelDiscovery()
                }
                delay(250)
                val cb = object : ScanCallback() {
                    override fun onScanResult(callbackType: Int, result: ScanResult) {
                        val device = result.device ?: return
                        discoveredDevices[device.address] = device
                        val advName = result.scanRecord?.deviceName?.takeIf { it.isNotBlank() }
                        val devName = runCatching { device.name }.getOrNull()?.takeIf { it.isNotBlank() }
                        val resolvedName = advName ?: devName ?: discoveredNames[device.address] ?: "BLE機器"
                        discoveredNames[device.address] = resolvedName
                        val sysType = runCatching { device.type }.getOrDefault(BluetoothDevice.DEVICE_TYPE_UNKNOWN)
                        val detectedLabel = when (sysType) {
                            BluetoothDevice.DEVICE_TYPE_CLASSIC -> "SPP"
                            BluetoothDevice.DEVICE_TYPE_DUAL -> "DUAL"
                            else -> "BLE"
                        }
                        val mergedType = mergeDeviceType(device.address, detectedLabel)
                        onDeviceFound(
                            BluetoothDeviceInfo(
                                name = resolvedName,
                                address = device.address,
                                deviceType = mergedType,
                                bonded = runCatching { device.bondState == BluetoothDevice.BOND_BONDED }.getOrDefault(false),
                                rssi = result.rssi
                            )
                        )
                    }
                }
                bleScanCallback = cb
                val scanSettings = ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_BALANCED)
                    .build()
                runCatching { scanner.startScan(null, scanSettings, cb) }
            }
            delay(7_800)
            stopDiscovery()
            onFinished()
        }
    }

    @SuppressLint("MissingPermission")
    fun stopDiscovery() {
        discoveryTimeoutJob?.cancel()
        discoveryTimeoutJob = null

        val adapter = getAdapter()
        if (hasRequiredPermissions()) {
            runCatching {
                if (adapter?.isDiscovering == true) adapter.cancelDiscovery()
            }
            bleScanCallback?.let { cb ->
                runCatching { adapter?.bluetoothLeScanner?.stopScan(cb) }
            }
        }
        bleScanCallback = null

        discoveryReceiver?.let { r ->
            runCatching { context.unregisterReceiver(r) }
        }
        discoveryReceiver = null
    }

    @SuppressLint("MissingPermission")
    suspend fun connect(device: BluetoothDevice) = connectMutex.withLock {
        withContext(Dispatchers.IO) {
            close()
            connectCancelled = false
            if (!hasRequiredPermissions()) {
                throw IOException("Bluetooth権限が許可されていません。端末の設定または権限ダイアログから許可してください。")
            }
            val adapter = getAdapter() ?: throw IOException("この端末はBluetoothに対応していません")
            if (!adapter.isEnabled) {
                throw IOException("端末のBluetoothがOFFになっています。ONにしてください。")
            }

            stopDiscovery()
            runCatching { adapter.cancelDiscovery() }
            delay(200)

            val attemptErrors = mutableListOf<String>()
            var connectedSocket: BluetoothSocket? = null

            // Candidate socket factories ordered for Trimble S5 / Sena Parani (S50/SD1000) / Radio Bridges
            val isBonded = runCatching { device.bondState == BluetoothDevice.BOND_BONDED }.getOrDefault(false)
            val attempts = mutableListOf<Pair<String, () -> BluetoothSocket>>()
            if (isBonded) {
                attempts.add("Secure SPP" to { device.createRfcommSocketToServiceRecord(SPP_UUID) })
                attempts.add("Insecure SPP" to { device.createInsecureRfcommSocketToServiceRecord(SPP_UUID) })
            } else {
                attempts.add("Insecure SPP" to { device.createInsecureRfcommSocketToServiceRecord(SPP_UUID) })
                attempts.add("Secure SPP" to { device.createRfcommSocketToServiceRecord(SPP_UUID) })
            }

            for (ch in 1..6) {
                attempts.add("Insecure RFCOMM Ch.$ch" to {
                    val m = device.javaClass.getMethod("createInsecureRfcommSocket", Int::class.javaPrimitiveType)
                    m.invoke(device, ch) as BluetoothSocket
                })
                if (ch <= 2) {
                    attempts.add("Secure RFCOMM Ch.$ch" to {
                        val m = device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
                        m.invoke(device, ch) as BluetoothSocket
                    })
                }
            }

            // Any additional SDP UUIDs advertised by device
            runCatching { device.uuids }.getOrNull()?.forEach { parcelUuid ->
                val u = parcelUuid.uuid
                if (u != SPP_UUID) {
                    attempts.add("SDP UUID ($u)" to { device.createInsecureRfcommSocketToServiceRecord(u) })
                }
            }

            for ((label, factory) in attempts) {
                if (connectCancelled) {
                    throw IOException("Bluetooth接続がキャンセルされました")
                }
                var candidate: BluetoothSocket? = null
                var attemptWatchdog: Job? = null
                try {
                    candidate = factory()
                    pendingSocket = candidate
                    val sockRef = candidate
                    attemptWatchdog = scope.launch(Dispatchers.IO) {
                        delay(6_000)
                        runCatching { sockRef.close() }
                    }
                    candidate.connect()
                    attemptWatchdog.cancel()
                    pendingSocket = null
                    connectedSocket = candidate
                    break
                } catch (e: Exception) {
                    attemptWatchdog?.cancel()
                    pendingSocket = null
                    runCatching { candidate?.close() }
                    if (connectCancelled) {
                        throw IOException("Bluetooth接続がキャンセルされました")
                    }
                    attemptErrors.add("$label: ${e.message ?: e.javaClass.simpleName}")
                    delay(120)
                }
            }

            val btSocket = connectedSocket ?: throw IOException(
                "Bluetooth SPP接続に失敗しました (${device.name ?: device.address}): ${attemptErrors.take(3).joinToString(" / ")}"
            )

            socket = btSocket
            input = btSocket.inputStream
            output = btSocket.outputStream
            isConnected = true
            connectionLabel = "BT SPP: ${device.name ?: device.address}"

            readJob = scope.launch(Dispatchers.IO) {
                val buffer = ByteArray(1024)
                try {
                    while (isActive && isConnected) {
                        val readCount = input?.read(buffer) ?: -1
                        if (readCount > 0) {
                            _incomingBytes.emit(buffer.copyOf(readCount))
                        } else if (readCount < 0) {
                            _connectionLost.tryEmit("Bluetooth SPP 接続が相手側から切断されました")
                            break
                        }
                    }
                } catch (e: IOException) {
                    if (isConnected) {
                        _connectionLost.tryEmit("Bluetooth SPP 切断: ${e.message ?: "I/Oエラー"}")
                    }
                } finally {
                    isConnected = false
                }
            }
        }
    }

    override suspend fun write(data: ByteArray) = writeMutex.withLock {
        withContext(Dispatchers.IO) {
            val out = output ?: throw IOException("Bluetooth SPP が接続されていません")
            out.write(data)
            out.flush()
        }
    }

    override suspend fun close() = withContext(Dispatchers.IO) {
        connectCancelled = true
        isConnected = false
        readJob?.cancel()
        readJob = null
        try { pendingSocket?.close() } catch (_: Exception) {}
        pendingSocket = null
        try { input?.close() } catch (_: Exception) {}
        try { output?.close() } catch (_: Exception) {}
        try { socket?.close() } catch (_: Exception) {}
        input = null
        output = null
        socket = null
        connectionLabel = "未接続"
    }
}

/**
 * Bluetooth Low Energy (BLE GATT UART) トランスポート
 * Nordic UART Service (NUS) / ISSC Transparent UART / HM-10 互換アダプタ対応
 */
class BleS5Transport(
    private val context: Context,
    private val scope: CoroutineScope
) : S5Transport {

    companion object {
        val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        val NUS_SERVICE: UUID = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e")
        val NUS_RX_WRITE: UUID = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e")
        val NUS_TX_NOTIFY: UUID = UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e")

        val ISSC_SERVICE: UUID = UUID.fromString("49535343-fe7d-4ae5-8fa9-9fafd205e455")
        val HM10_SERVICE: UUID = UUID.fromString("0000ffe0-0000-1000-8000-00805f9b34fb")
        val HM10_CHAR: UUID = UUID.fromString("0000ffe1-0000-1000-8000-00805f9b34fb")
    }

    private var gatt: BluetoothGatt? = null
    private var writeChar: BluetoothGattCharacteristic? = null
    private var maxChunkSize = 20
    private val writeMutex = Mutex()
    private var writeCompleteDeferred: CompletableDeferred<Boolean>? = null

    private val _incomingBytes = MutableSharedFlow<ByteArray>(extraBufferCapacity = 128)
    override val incomingBytes: SharedFlow<ByteArray> = _incomingBytes.asSharedFlow()

    private val _connectionLost = MutableSharedFlow<String>(extraBufferCapacity = 8)
    override val connectionLost: SharedFlow<String> = _connectionLost.asSharedFlow()

    override var isConnected: Boolean = false
        private set

    override var connectionLabel: String = "未接続"
        private set

    @SuppressLint("MissingPermission")
    suspend fun connect(device: BluetoothDevice) {
        close()
        val readyDeferred = CompletableDeferred<Unit>()
        val labelName = runCatching { device.name }.getOrNull()?.takeIf { it.isNotBlank() } ?: device.address

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    runCatching { g.requestMtu(247) }.onFailure { g.discoverServices() }
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    val wasConnected = isConnected
                    isConnected = false
                    if (!readyDeferred.isCompleted) {
                        readyDeferred.completeExceptionally(
                            IOException("BLE GATT 切断/接続失敗 (status=$status)")
                        )
                    } else if (wasConnected) {
                        _connectionLost.tryEmit("BLE GATT 接続が切断されました (status=$status)")
                    }
                }
            }

            override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
                if (status == BluetoothGatt.GATT_SUCCESS && mtu > 23) {
                    maxChunkSize = (mtu - 3).coerceIn(20, 244)
                }
                g.discoverServices()
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    readyDeferred.completeExceptionally(IOException("BLE サービス探索失敗 (status=$status)"))
                    return
                }
                val pair = resolveUartCharacteristics(g)
                if (pair == null) {
                    readyDeferred.completeExceptionally(
                        IOException("BLE シリアルUARTサービスが見つかりません (NUS/ISSC/HM-10非対応)")
                    )
                    return
                }
                val (rxWrite, txNotify) = pair
                writeChar = rxWrite
                g.setCharacteristicNotification(txNotify, true)
                val cccd = txNotify.getDescriptor(CCCD_UUID)
                if (cccd != null) {
                    val isIndicateOnly = (txNotify.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY) == 0 &&
                        (txNotify.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0
                    val value = if (isIndicateOnly) {
                        BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
                    } else {
                        BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        g.writeDescriptor(cccd, value)
                    } else {
                        @Suppress("DEPRECATION")
                        cccd.value = value
                        @Suppress("DEPRECATION")
                        g.writeDescriptor(cccd)
                    }
                } else {
                    isConnected = true
                    connectionLabel = "BLE UART: $labelName"
                    if (!readyDeferred.isCompleted) readyDeferred.complete(Unit)
                }
            }

            override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
                isConnected = true
                connectionLabel = "BLE UART: $labelName"
                if (!readyDeferred.isCompleted) readyDeferred.complete(Unit)
            }

            @Deprecated("Deprecated in Android 13")
            override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
                @Suppress("DEPRECATION")
                val v = characteristic.value
                if (v != null && v.isNotEmpty()) {
                    scope.launch { _incomingBytes.emit(v.copyOf()) }
                }
            }

            override fun onCharacteristicChanged(
                g: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                value: ByteArray
            ) {
                if (value.isNotEmpty()) {
                    scope.launch { _incomingBytes.emit(value.copyOf()) }
                }
            }

            override fun onCharacteristicWrite(
                g: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                status: Int
            ) {
                writeCompleteDeferred?.complete(status == BluetoothGatt.GATT_SUCCESS)
            }
        }

        val g = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
        } else {
            device.connectGatt(context, false, callback)
        } ?: throw IOException("BLE GATT クライアントの初期化に失敗しました")

        gatt = g
        try {
            withTimeout(12_000) {
                readyDeferred.await()
            }
        } catch (e: Exception) {
            close()
            throw e
        }
    }

    private fun resolveUartCharacteristics(
        g: BluetoothGatt
    ): Pair<BluetoothGattCharacteristic, BluetoothGattCharacteristic>? {
        g.getService(NUS_SERVICE)?.let { svc ->
            val rx = svc.getCharacteristic(NUS_RX_WRITE)
            val tx = svc.getCharacteristic(NUS_TX_NOTIFY)
            if (rx != null && tx != null) return rx to tx
        }
        g.getService(HM10_SERVICE)?.let { svc ->
            val ch = svc.getCharacteristic(HM10_CHAR)
            if (ch != null) return ch to ch
        }
        g.getService(ISSC_SERVICE)?.let { svc ->
            val rx = svc.characteristics.firstOrNull {
                (it.properties and (BluetoothGattCharacteristic.PROPERTY_WRITE or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0
            }
            val tx = svc.characteristics.firstOrNull {
                (it.properties and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0
            }
            if (rx != null && tx != null) return rx to tx
        }
        // Fallback: any custom service having writable & notifiable characteristic
        for (svc in g.services) {
            val rx = svc.characteristics.firstOrNull {
                (it.properties and (BluetoothGattCharacteristic.PROPERTY_WRITE or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0
            }
            val tx = svc.characteristics.firstOrNull {
                (it.properties and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0
            }
            if (rx != null && tx != null) return rx to tx
        }
        return null
    }

    @SuppressLint("MissingPermission")
    override suspend fun write(data: ByteArray) = writeMutex.withLock {
        val g = gatt ?: throw IOException("BLE GATT が接続されていません")
        val ch = writeChar ?: throw IOException("BLE 書き込みキャラクタリスティックが見つかりません")

        val writeType = if ((ch.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0) {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        } else {
            BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        }

        var offset = 0
        while (offset < data.size) {
            val end = minOf(data.size, offset + maxChunkSize)
            val chunk = data.copyOfRange(offset, end)
            val deferred = CompletableDeferred<Boolean>()
            writeCompleteDeferred = deferred

            val started = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                g.writeCharacteristic(ch, chunk, writeType) == BluetoothGatt.GATT_SUCCESS
            } else {
                @Suppress("DEPRECATION")
                ch.writeType = writeType
                @Suppress("DEPRECATION")
                ch.value = chunk
                @Suppress("DEPRECATION")
                g.writeCharacteristic(ch)
            }

            if (started) {
                runCatching {
                    withTimeout(1500) { deferred.await() }
                }
            }
            if (writeCompleteDeferred === deferred) {
                writeCompleteDeferred = null
            }
            offset = end
        }
    }

    @SuppressLint("MissingPermission")
    override suspend fun close() = withContext(Dispatchers.IO) {
        isConnected = false
        writeCompleteDeferred?.cancel()
        writeCompleteDeferred = null
        runCatching { gatt?.disconnect() }
        runCatching { gatt?.close() }
        gatt = null
        writeChar = null
        connectionLabel = "未接続"
    }
}
