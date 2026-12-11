package com.fieldsurvey.s5.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fieldsurvey.s5.math.CogoResult
import com.fieldsurvey.s5.math.SurveyMath
import com.fieldsurvey.s5.math.SurveyPoint
import com.fieldsurvey.s5.math.TraverseCalcResult
import com.fieldsurvey.s5.math.TraverseLegInput
import com.fieldsurvey.s5.math.TraverseMethod
import com.fieldsurvey.s5.protocol.EdmMode
import com.fieldsurvey.s5.protocol.S5TelemetryState
import com.fieldsurvey.s5.protocol.TrackingMode
import com.fieldsurvey.s5.protocol.TrimbleS5Controller
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

private enum class SokurimoScreen(val label: String) {
    HOME("画面一覧"),
    JOBS("現場一覧"),
    OBSERVE("単角観測"),
    STAKEOUT("測設・新点"),
    COGO("座標計算"),
    BROWSE("データ閲覧"),
    TRAVERSE("トラバース計算"),
    EXCHANGE("データ交換"),
    SETTINGS("設定"),
    MAP("現場マップ"),
    TIE("対辺測定")
}

private enum class TargetKind(val label: String) {
    PRISM("プリズム"),
    NONPRISM("ノンプリ"),
    SHEET("シート")
}

private enum class AndroidBgMap(val label: String, val bgColor: Long, val gridColor: Long) {
    GRID("グリッド白紙", 0xFFF8FAFC, 0xFFE2E8F0),
    GSI_PALE("地理院 淡色調", 0xFFF4F6EE, 0xFFD9E2D0),
    GSI_STD("地理院 標準調", 0xFFFCF9EE, 0xFFE2D9BC),
    PHOTO("航空写真調", 0xFF1E293B, 0xFF334155)
}

private data class HomeTileItem(
    val screen: SokurimoScreen,
    val title: String
)

private data class AndroidSurveyJob(
    val id: String,
    val name: String,
    val zone: Int,
    val points: SnapshotStateList<SurveyPoint>
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(
    controller: TrimbleS5Controller,
    connectionLabel: String,
    bondedBtNames: List<Pair<String, () -> Unit>>,
    onExportSima: (String) -> Unit
) {
    val telemetry by controller.telemetry.collectAsState()
    val scope = rememberCoroutineScope()

    var currentScreen by remember { mutableStateOf(SokurimoScreen.HOME) }
    var lastActiveScreen by remember { mutableStateOf(SokurimoScreen.OBSERVE) }

    var stationName by remember { mutableStateOf("T-1") }
    var stationX by remember { mutableDoubleStateOf(-35420.125) }
    var stationY by remember { mutableDoubleStateOf(-18240.480) }
    var stationZ by remember { mutableDoubleStateOf(42.185) }
    var hi by remember { mutableDoubleStateOf(1.540) }

    val jobs = remember {
        mutableStateListOf(
            AndroidSurveyJob(
                id = "job_demo",
                name = "DEMO_画面一覧_S5",
                zone = 9,
                points = mutableStateListOf(
                    SurveyPoint("T-1", -35420.125, -18240.480, 42.185, "器械点"),
                    SurveyPoint("T-2", -35378.640, -18212.910, 42.940, "基準点"),
                    SurveyPoint("T-3", -35445.820, -18195.150, 41.720, "基準点"),
                    SurveyPoint("No.1+10", -35398.500, -18254.200, 42.450, "測設点"),
                    SurveyPoint("K-101", -35404.750, -18276.450, 42.310, "測設点")
                )
            ),
            AndroidSurveyJob(
                id = "job_b",
                name = "令和8年度 道路改良B工区",
                zone = 9,
                points = mutableStateListOf(
                    SurveyPoint("BM-1", -35410.000, -18230.000, 40.500, "基準点"),
                    SurveyPoint("BM-2", -35365.000, -18205.000, 41.200, "基準点")
                )
            )
        )
    }
    var activeJobId by remember { mutableStateOf("job_demo") }
    val activeJob = jobs.firstOrNull { it.id == activeJobId } ?: jobs.first()
    val measuredPoints = activeJob.points

    var nextPtName by remember { mutableStateOf("P103") }
    var htInput by remember { mutableStateOf("1.600") }
    var prismConstMm by remember { mutableDoubleStateOf(0.0) }
    var targetKind by remember { mutableStateOf(TargetKind.PRISM) }
    var zeroOffsetRad by remember { mutableDoubleStateOf(0.0) }
    var obsDimension by remember { mutableStateOf("3D") }
    var twoFaceObs by remember { mutableStateOf(false) }
    var obsStatusMsg by remember { mutableStateOf<String?>(null) }
    var obsStatusExceeded by remember { mutableStateOf(false) }

    // Modals & Settings
    var showConnectSheet by remember { mutableStateOf(false) }
    var showConstDialog by remember { mutableStateOf(false) }
    var showSlewDialog by remember { mutableStateOf(false) }
    var showElectronicLevelDialog by remember { mutableStateOf(false) }
    var invertSlewVa by remember { mutableStateOf(false) }
    var showSimaImportDialog by remember { mutableStateOf(false) }
    var showSetupDialog by remember { mutableStateOf(false) }
    var showManualPointDialog by remember { mutableStateOf(false) }
    var stakeTargetIdx by remember { mutableIntStateOf(0) }

    var sokurimoStyle by remember { mutableStateOf("blue") }
    var stakeGuideTab by remember { mutableIntStateOf(0) }
    var voiceEnabled by remember { mutableStateOf(true) }
    var toleranceMm by remember { mutableStateOf("10") }
    var bgMap by remember { mutableStateOf(AndroidBgMap.GSI_PALE) }

    // Tie distance shots
    var tieP1 by remember { mutableStateOf<SurveyPoint?>(null) }
    var tieP2 by remember { mutableStateOf<SurveyPoint?>(null) }

    // Traverse State
    var travMethod by remember { mutableStateOf(TraverseMethod.CLOSED) }
    var useTransitRule by remember { mutableStateOf(false) }
    var distributeAngleError by remember { mutableStateOf(true) }
    var travStartIdx by remember { mutableIntStateOf(0) }
    var travBsIdx by remember { mutableIntStateOf(1) }
    var travEndIdx by remember { mutableIntStateOf(0) }
    val travLegs = remember {
        mutableStateListOf(
            TraverseLegInput("TR-1", 85, 12, 30.0, 28.450, 0.215),
            TraverseLegInput("TR-2", 94, 48, 10.0, 31.120, -0.140),
            TraverseLegInput("T-1", 92, 15, 20.0, 29.880, -0.070)
        )
    }
    var travResult by remember { mutableStateOf<TraverseCalcResult?>(null) }

    // COGO State
    var cogoTab by remember { mutableIntStateOf(0) } // 0: 4点交点, 1: 3点垂直, 2: オフセット, 3: 面積
    var cogoIdxA by remember { mutableIntStateOf(0) }
    var cogoIdxB by remember { mutableIntStateOf(1) }
    var cogoIdxC by remember { mutableIntStateOf(2) }
    var cogoIdxD by remember { mutableIntStateOf(3) }
    var cogoDistInput by remember { mutableStateOf("10.000") }
    var cogoOffsetInput by remember { mutableStateOf("2.500") }
    var cogoResult by remember { mutableStateOf<CogoResult?>(null) }
    var cogoAreaSqm by remember { mutableStateOf<Double?>(null) }

    fun navigateTo(screen: SokurimoScreen) {
        if (screen != SokurimoScreen.HOME) {
            lastActiveScreen = screen
        }
        currentScreen = screen
    }

    val liveCoord = SurveyMath.calcPointFromPolar(
        stationX = stationX,
        stationY = stationY,
        stationZ = stationZ,
        hi = hi,
        ht = htInput.toDoubleOrNull() ?: 1.6,
        haRad = telemetry.haRad,
        vaRad = telemetry.vaRad,
        sd = telemetry.sd,
        zeroOffsetRad = zeroOffsetRad,
        prismConstMm = prismConstMm,
        face = telemetry.face
    )

    val homeTiles = remember {
        listOf(
            HomeTileItem(SokurimoScreen.JOBS, "現場一覧"),
            HomeTileItem(SokurimoScreen.OBSERVE, "観測"),
            HomeTileItem(SokurimoScreen.STAKEOUT, "測設・新点"),
            HomeTileItem(SokurimoScreen.COGO, "座標計算"),
            HomeTileItem(SokurimoScreen.BROWSE, "データ閲覧"),
            HomeTileItem(SokurimoScreen.TRAVERSE, "トラバース計算"),
            HomeTileItem(SokurimoScreen.EXCHANGE, "データ交換"),
            HomeTileItem(SokurimoScreen.SETTINGS, "設定"),
            HomeTileItem(SokurimoScreen.MAP, "現場マップ")
        )
    }

    val isDemo = connectionLabel.contains("シミュレータ") || connectionLabel.contains("DEMO")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
    ) {
        // Persistent Top Sokurimo Status Banner
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(if (isDemo) Color(0xFF944D09) else Color(0xFF065F46))
                .padding(horizontal = 10.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                if (isDemo) "DEMO・練習専用（実機には接続しません）" else "Trimble S5 接続中: $connectionLabel",
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Text(
                "Bat ${telemetry.batteryPct}% · F${telemetry.face} · ${if (telemetry.prismLocked) "LOCK" else telemetry.trackingMode.name}",
                color = Color.White.copy(alpha = 0.95f),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace
            )
        }

        // Main Split: Left Viewport + Persistent Right TS Dock
        Row(modifier = Modifier.weight(1f).fillMaxWidth()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .background(Color(0xFFF4F5F7))
            ) {
                when (currentScreen) {
                    SokurimoScreen.HOME -> {
                        Column(modifier = Modifier.fillMaxSize().background(Color.White)) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color(0xFF383C42))
                                    .padding(horizontal = 14.dp, vertical = 10.dp)
                            ) {
                                Text(
                                    activeJob.name,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp
                                )
                            }

                            LazyVerticalGrid(
                                columns = GridCells.Fixed(3),
                                contentPadding = PaddingValues(14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalArrangement = Arrangement.spacedBy(16.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                items(homeTiles) { tile ->
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(10.dp))
                                            .clickable { navigateTo(tile.screen) }
                                            .padding(vertical = 4.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(72.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(
                                                    if (sokurimoStyle == "red") Color.White else Color(0xFF0B70C9)
                                                )
                                                .then(
                                                    if (sokurimoStyle == "red") Modifier.border(
                                                        2.dp,
                                                        Color(0xFF64748B),
                                                        RoundedCornerShape(10.dp)
                                                    ) else Modifier
                                                ),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            SokurimoTileGlyph(
                                                screen = tile.screen,
                                                tint = if (sokurimoStyle == "red") Color(0xFF1F2937) else Color.White,
                                                accentTint = if (sokurimoStyle == "red") Color(0xFFB91C1C) else Color.White,
                                                modifier = Modifier.size(44.dp)
                                            )
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        Text(
                                            tile.title,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = Color(0xFF0F172A),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }

                            Button(
                                onClick = { navigateTo(lastActiveScreen) },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = Color(0xFFE2E5E9),
                                    contentColor = Color(0xFF111827)
                                ),
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(10.dp)
                                    .height(46.dp)
                            ) {
                                Text("前回の停止記録 (${lastActiveScreen.label})", fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    SokurimoScreen.JOBS -> {
                        var newJobName by remember { mutableStateOf("") }
                        var newJobZone by remember { mutableIntStateOf(9) }
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("現場一覧 (${jobs.size}件)")
                            Column(
                                modifier = Modifier.weight(1f).padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text("新規現場の作成", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                            OutlinedTextField(
                                                value = newJobName,
                                                onValueChange = { newJobName = it },
                                                label = { Text("現場名") },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f)
                                            )
                                            Button(
                                                onClick = {
                                                    val label = newJobName.ifBlank { "新規現場_${jobs.size + 1}" }
                                                    val id = "job_${System.currentTimeMillis()}"
                                                    jobs.add(
                                                        0,
                                                        AndroidSurveyJob(
                                                            id = id,
                                                            name = label,
                                                            zone = newJobZone,
                                                            points = mutableStateListOf(
                                                                SurveyPoint("T-1", 0.0, 0.0, 10.0, "器械点")
                                                            )
                                                        )
                                                    )
                                                    activeJobId = id
                                                    newJobName = ""
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC))
                                            ) { Text("作成") }
                                        }
                                        Row(
                                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            SurveyMath.JAPAN_ZONES.forEach { (zNum, _) ->
                                                FilterChip(
                                                    selected = newJobZone == zNum,
                                                    onClick = { newJobZone = zNum },
                                                    label = { Text("第${zNum}系", fontSize = 11.sp) }
                                                )
                                            }
                                        }
                                    }
                                }

                                LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    items(jobs) { j ->
                                        val isCurrent = j.id == activeJob.id
                                        Card(
                                            colors = CardDefaults.cardColors(
                                                containerColor = if (isCurrent) Color(0xFFE0F2FE) else Color.White
                                            ),
                                            modifier = Modifier.fillMaxWidth().clickable {
                                                activeJobId = j.id
                                                currentScreen = SokurimoScreen.HOME
                                            }
                                        ) {
                                            Row(
                                                Modifier.padding(12.dp).fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Column {
                                                    Text(j.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                                    Text("平面直角 第${j.zone}系 · ${j.points.size}点", fontSize = 11.sp, color = Color(0xFF475569))
                                                }
                                                if (isCurrent) {
                                                    Text("使用中", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0077CC))
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.OBSERVE -> {
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("単角観測[${if (twoFaceObs) "対回観測" else "単角観測"}]")

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color.White)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("現場: ${activeJob.name} · ST:$stationName", fontSize = 11.sp, color = Color(0xFF475569))
                                Text(
                                    if (telemetry.prismLocked) "ロック中" else "待機",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF047857)
                                )
                            }

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color.White)
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                OutlinedButton(
                                    onClick = { showSetupDialog = true },
                                    modifier = Modifier.weight(1f).height(30.dp),
                                    contentPadding = PaddingValues(0.dp)
                                ) { Text("器械設置", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                OutlinedButton(
                                    onClick = { obsDimension = if (obsDimension == "3D") "2D" else "3D" },
                                    modifier = Modifier.weight(1f).height(30.dp),
                                    contentPadding = PaddingValues(0.dp)
                                ) { Text(obsDimension, fontSize = 11.sp) }
                                OutlinedButton(
                                    onClick = { twoFaceObs = !twoFaceObs },
                                    modifier = Modifier.weight(1f).height(30.dp),
                                    contentPadding = PaddingValues(0.dp)
                                ) { Text(if (twoFaceObs) "対回" else "単回", fontSize = 11.sp) }
                            }

                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .verticalScroll(rememberScrollState())
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedTextField(
                                                value = nextPtName,
                                                onValueChange = { nextPtName = it },
                                                label = { Text("点名") },
                                                modifier = Modifier.weight(1f),
                                                singleLine = true
                                            )
                                            OutlinedTextField(
                                                value = htInput,
                                                onValueChange = { htInput = it },
                                                label = { Text("HT(m)") },
                                                modifier = Modifier.weight(0.8f),
                                                singleLine = true
                                            )
                                        }
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("水平角設定 (原点 0セット)", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            Button(
                                                onClick = {
                                                    zeroOffsetRad = SurveyMath.normalizeRad(-telemetry.haRad)
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4B5563)),
                                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 4.dp)
                                            ) {
                                                Text("Hセット", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                }

                                TelemetryCard(
                                    telemetry = telemetry,
                                    coord = liveCoord,
                                    onOpenLevel = {
                                        showElectronicLevelDialog = true
                                        if (!isDemo) {
                                            scope.launch { controller.refreshTiltStream() }
                                        }
                                    }
                                )
                                obsStatusMsg?.let { msg ->
                                    Card(
                                        colors = CardDefaults.cardColors(
                                            containerColor = if (obsStatusExceeded) Color(0xFFFEF2F2) else Color(0xFFECFDF5)
                                        )
                                    ) {
                                        Text(
                                            msg,
                                            color = if (obsStatusExceeded) Color(0xFFB91C1C) else Color(0xFF065F46),
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 11.sp,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                        )
                                    }
                                }
                            }

                            Button(
                                onClick = {
                                    scope.launch {
                                        val htVal = htInput.toDoubleOrNull() ?: 1.6
                                        val meas1 = controller.measureSingle()
                                        val pt1 = SurveyMath.calcPointFromPolar(
                                            stationX = stationX,
                                            stationY = stationY,
                                            stationZ = stationZ,
                                            hi = hi,
                                            ht = htVal,
                                            haRad = meas1.haRad,
                                            vaRad = meas1.vaRad,
                                            sd = meas1.sd,
                                            zeroOffsetRad = zeroOffsetRad,
                                            prismConstMm = prismConstMm,
                                            face = meas1.face
                                        )
                                        var finalX = pt1.x
                                        var finalY = pt1.y
                                        var finalZ = if (obsDimension == "2D") stationZ else pt1.z

                                        if (twoFaceObs) {
                                            controller.changeFace()
                                            delay(900)
                                            val meas2 = controller.measureSingle()
                                            val pt2 = SurveyMath.calcPointFromPolar(
                                                stationX = stationX,
                                                stationY = stationY,
                                                stationZ = stationZ,
                                                hi = hi,
                                                ht = htVal,
                                                haRad = meas2.haRad,
                                                vaRad = meas2.vaRad,
                                                sd = meas2.sd,
                                                zeroOffsetRad = zeroOffsetRad,
                                                prismConstMm = prismConstMm,
                                                face = meas2.face
                                            )
                                            finalX = (pt1.x + pt2.x) / 2.0
                                            finalY = (pt1.y + pt2.y) / 2.0
                                            finalZ = if (obsDimension == "2D") stationZ else (pt1.z + pt2.z) / 2.0

                                            val effHa1 = if (meas1.face == 2) SurveyMath.normalizeRad(meas1.haRad - PI) else SurveyMath.normalizeRad(meas1.haRad)
                                            val effHa2 = if (meas2.face == 2) SurveyMath.normalizeRad(meas2.haRad - PI) else SurveyMath.normalizeRad(meas2.haRad)
                                            var dHa = effHa1 - effHa2
                                            if (dHa > PI) dHa -= 2.0 * PI
                                            if (dHa < -PI) dHa += 2.0 * PI
                                            val dHzSec = (abs(dHa) * 180.0 * 3600.0 / PI * 10.0).roundToInt() / 10.0
                                            val dHdMm = (hypot(pt1.x - pt2.x, pt1.y - pt2.y) * 1000.0 * 10.0).roundToInt() / 10.0
                                            val exceeded = dHzSec > 20.0 || dHdMm > 5.0
                                            obsStatusExceeded = exceeded
                                            obsStatusMsg = "F1/F2 正反較差(${nextPtName}): H ${"%.1f".format(dHzSec)}″ / 平面差 ${"%.1f".format(dHdMm)}mm" +
                                                if (exceeded) " ⚠ 許容差(20″)超過" else " ✓ 許容範囲"

                                            controller.changeFace()
                                        } else {
                                            obsStatusExceeded = false
                                            obsStatusMsg = "${nextPtName} を観測・記録しました"
                                        }

                                        val label = if (twoFaceObs) "対回観測" else "単角観測"
                                        measuredPoints.add(0, SurveyPoint(nextPtName, finalX, finalY, finalZ, label))
                                        val num = nextPtName.filter { it.isDigit() }.toIntOrNull()
                                        if (num != null) {
                                            val prefix = nextPtName.takeWhile { !it.isDigit() }
                                            nextPtName = "$prefix${num + 1}"
                                        }
                                    }
                                },
                                enabled = !telemetry.isMeasuring,
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier.fillMaxWidth().padding(8.dp).height(52.dp)
                            ) {
                                Text(
                                    if (telemetry.isMeasuring) "測距中..." else "測 定",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 17.sp
                                )
                            }
                        }
                    }

                    SokurimoScreen.STAKEOUT -> {
                        val safeIdx = if (measuredPoints.isNotEmpty()) {
                            stakeTargetIdx.coerceIn(0, measuredPoints.lastIndex)
                        } else 0
                        val target = measuredPoints.getOrNull(safeIdx)
                            ?: SurveyPoint("P0", stationX, stationY, stationZ)
                        val delta = SurveyMath.calcStakeoutDelta(
                            stationX = stationX,
                            stationY = stationY,
                            currentX = liveCoord.x,
                            currentY = liveCoord.y,
                            currentZ = liveCoord.z,
                            target = target
                        )
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("測設 [${target.name}] (${safeIdx + 1}/${max(1, measuredPoints.size)})")

                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        if (measuredPoints.isNotEmpty()) {
                                            stakeTargetIdx = (safeIdx - 1 + measuredPoints.size) % measuredPoints.size
                                        }
                                    },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                    modifier = Modifier.height(34.dp)
                                ) { Text("◀ 前点", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                OutlinedButton(
                                    onClick = {
                                        if (measuredPoints.isNotEmpty()) {
                                            stakeTargetIdx = (safeIdx + 1) % measuredPoints.size
                                        }
                                    },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                    modifier = Modifier.height(34.dp)
                                ) { Text("次点 ▶", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                OutlinedButton(
                                    onClick = { showSetupDialog = true },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                    modifier = Modifier.height(34.dp)
                                ) { Text("ST設置", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                Spacer(Modifier.weight(1f))
                                listOf("左右", "角度").forEachIndexed { idx, title ->
                                    Button(
                                        onClick = { stakeGuideTab = idx },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (stakeGuideTab == idx) Color(0xFF0077CC) else Color(0xFFE2E8F0),
                                            contentColor = if (stakeGuideTab == idx) Color.White else Color(0xFF334155)
                                        ),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                        modifier = Modifier.height(34.dp)
                                    ) {
                                        Text(title, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }

                            Column(
                                modifier = Modifier.weight(1f).padding(horizontal = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        if (stakeGuideTab == 0) {
                                            Text(
                                                "[左右] ${if (delta.leftRight >= 0) "右へ" else "左へ"} ${"%.3f".format(abs(delta.leftRight))} m",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 22.sp,
                                                fontWeight = FontWeight.ExtraBold
                                            )
                                            Text(
                                                "[前後] ${if (delta.inOut >= 0) "前へ" else "手前へ"} ${"%.3f".format(abs(delta.inOut))} m",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 22.sp,
                                                fontWeight = FontWeight.ExtraBold
                                            )
                                        } else {
                                            Text(
                                                "目標方位角 ${SurveyMath.formatDMS(delta.targetAzimuthRad)}",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 18.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                            Text(
                                                "目標HD ${"%.3f".format(delta.targetHd)} m",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF0077CC)
                                            )
                                        }
                                        Text(
                                            "高低差: ${if (delta.cutFill >= 0) "盛 +" else "切 "}${"%.3f".format(delta.cutFill)} m",
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }

                                FieldPlanMapCanvas(
                                    stationX = stationX,
                                    stationY = stationY,
                                    points = measuredPoints,
                                    liveHaRad = telemetry.haRad,
                                    liveHd = telemetry.hd,
                                    laserOn = telemetry.laserPointer,
                                    bgMap = bgMap,
                                    modifier = Modifier.fillMaxWidth().weight(1f)
                                )
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth().padding(8.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Button(
                                    onClick = {
                                        scope.launch {
                                            val targetHa = SurveyMath.normalizeRad(delta.targetAzimuthRad - zeroOffsetRad)
                                            controller.turnToAngles(targetHa, telemetry.vaRad)
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF383C42)),
                                    modifier = Modifier.weight(1f).height(48.dp)
                                ) {
                                    Text("自動旋回", fontWeight = FontWeight.Bold)
                                }
                                Button(
                                    onClick = {
                                        scope.launch {
                                            val m = controller.measureSingle()
                                            val asBuilt = SurveyMath.calcPointFromPolar(
                                                stationX = stationX,
                                                stationY = stationY,
                                                stationZ = stationZ,
                                                hi = hi,
                                                ht = htInput.toDoubleOrNull() ?: 1.6,
                                                haRad = m.haRad,
                                                vaRad = m.vaRad,
                                                sd = m.sd,
                                                zeroOffsetRad = zeroOffsetRad,
                                                prismConstMm = prismConstMm,
                                                face = m.face
                                            )
                                            val errMm = (hypot(target.x - asBuilt.x, target.y - asBuilt.y) * 1000.0).roundToInt()
                                            measuredPoints.add(
                                                0,
                                                asBuilt.copy(
                                                    name = "${target.name}_SO",
                                                    code = "測設(${errMm}mm)"
                                                )
                                            )
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                    modifier = Modifier.weight(1f).height(48.dp)
                                ) {
                                    Text("測定・記録", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }

                    SokurimoScreen.TRAVERSE -> {
                        val safeStart = measuredPoints.getOrNull(travStartIdx) ?: measuredPoints.first()
                        val safeBs = measuredPoints.getOrNull(travBsIdx) ?: measuredPoints.last()
                        val safeEnd = measuredPoints.getOrNull(travEndIdx)
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("トラバース計算 [${travMethod.label}]")
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .verticalScroll(rememberScrollState())
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    TraverseMethod.entries.forEach { m ->
                                        FilterChip(
                                            selected = travMethod == m,
                                            onClick = { travMethod = m },
                                            label = { Text(m.label, fontWeight = FontWeight.Bold) }
                                        )
                                    }
                                }

                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    FilterChip(
                                        selected = !useTransitRule,
                                        onClick = { useTransitRule = false },
                                        label = { Text("コンパス則", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    )
                                    FilterChip(
                                        selected = useTransitRule,
                                        onClick = { useTransitRule = true },
                                        label = { Text("トランジット則", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    )
                                    FilterChip(
                                        selected = distributeAngleError,
                                        onClick = { distributeAngleError = !distributeAngleError },
                                        label = { Text("角誤差均等配賦", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    )
                                }

                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text("既知点: 出発点 ${safeStart.name} / 後視点 ${safeBs.name}", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            OutlinedButton(
                                                onClick = { travStartIdx = (travStartIdx + 1) % max(1, measuredPoints.size) },
                                                modifier = Modifier.weight(1f)
                                            ) { Text("出発: ${safeStart.name}", fontSize = 11.sp) }
                                            OutlinedButton(
                                                onClick = { travBsIdx = (travBsIdx + 1) % max(1, measuredPoints.size) },
                                                modifier = Modifier.weight(1f)
                                            ) { Text("後視: ${safeBs.name}", fontSize = 11.sp) }
                                            if (travMethod == TraverseMethod.CONNECTING ||
                                                travMethod == TraverseMethod.TWO_POINT ||
                                                travMethod == TraverseMethod.THREE_POINT
                                            ) {
                                                OutlinedButton(
                                                    onClick = { travEndIdx = (travEndIdx + 1) % max(1, measuredPoints.size) },
                                                    modifier = Modifier.weight(1f)
                                                ) { Text("終点: ${safeEnd?.name ?: "-"}", fontSize = 11.sp) }
                                            }
                                        }
                                    }
                                }

                                travLegs.forEachIndexed { idx, leg ->
                                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                        Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Row(
                                                Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                OutlinedTextField(
                                                    value = leg.toName,
                                                    onValueChange = { travLegs[idx] = leg.copy(toName = it) },
                                                    label = { Text("側点${idx + 1}", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(1.1f)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                OutlinedTextField(
                                                    value = leg.haDeg.toString(),
                                                    onValueChange = { travLegs[idx] = leg.copy(haDeg = it.toIntOrNull() ?: 0) },
                                                    label = { Text("度", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(0.75f)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                OutlinedTextField(
                                                    value = leg.haMin.toString(),
                                                    onValueChange = { travLegs[idx] = leg.copy(haMin = it.toIntOrNull() ?: 0) },
                                                    label = { Text("分", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(0.65f)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                OutlinedTextField(
                                                    value = leg.haSec.toInt().toString(),
                                                    onValueChange = { travLegs[idx] = leg.copy(haSec = it.toDoubleOrNull() ?: 0.0) },
                                                    label = { Text("秒", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(0.65f)
                                                )
                                                IconButton(
                                                    onClick = { if (travLegs.size > 1) travLegs.removeAt(idx) },
                                                    modifier = Modifier.size(32.dp)
                                                ) {
                                                    Icon(Icons.Default.Delete, contentDescription = "測線削除", tint = Color(0xFF94A3B8))
                                                }
                                            }
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                OutlinedTextField(
                                                    value = "%.3f".format(leg.hd),
                                                    onValueChange = { travLegs[idx] = leg.copy(hd = it.toDoubleOrNull() ?: leg.hd) },
                                                    label = { Text("水平距離 HD(m)", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(1f)
                                                )
                                                OutlinedTextField(
                                                    value = "%.3f".format(leg.vd),
                                                    onValueChange = { travLegs[idx] = leg.copy(vd = it.toDoubleOrNull() ?: leg.vd) },
                                                    label = { Text("高低差 VD(m)", fontSize = 10.sp) },
                                                    singleLine = true,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }
                                        }
                                    }
                                }

                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = {
                                            travLegs.add(
                                                TraverseLegInput(
                                                    "TR-${travLegs.size + 1}",
                                                    90,
                                                    0,
                                                    0.0,
                                                    max(5.0, telemetry.hd),
                                                    telemetry.vd
                                                )
                                            )
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) { Text("+ 現在視準追加") }
                                    Button(
                                        onClick = {
                                            travResult = SurveyMath.solveTraverse(
                                                method = travMethod,
                                                startPt = safeStart,
                                                backsightPt = safeBs,
                                                endPt = safeEnd,
                                                legs = travLegs,
                                                useTransitRule = useTransitRule,
                                                distributeAngleError = distributeAngleError
                                            )
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                        modifier = Modifier.weight(1f)
                                    ) { Text("計算実行", fontWeight = FontWeight.Bold) }
                                }

                                travResult?.let { res ->
                                    Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFECFDF5))) {
                                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(
                                                "路線長 ${"%.3f".format(res.totalLength)}m · 閉合比 ${res.closingRatioText}",
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF065F46),
                                                fontSize = 13.sp
                                            )
                                            Text(
                                                "角閉合差 ${"%.1f".format(res.angleMisclosureSec)}″ · ΔX=${"%.4f".format(res.closureDx)} ΔY=${"%.4f".format(res.closureDy)} (${"%.1f".format(res.closureDist * 1000)}mm)",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 11.sp
                                            )
                                            res.points.forEach { p ->
                                                Text(
                                                    "${p.name}: X=${"%.3f".format(p.adjX)} Y=${"%.3f".format(p.adjY)} Z=${"%.3f".format(p.adjZ)}",
                                                    fontFamily = FontFamily.Monospace,
                                                    fontSize = 11.sp
                                                )
                                            }
                                            Button(
                                                onClick = {
                                                    res.points.forEach { cp ->
                                                        measuredPoints.add(
                                                            0,
                                                            SurveyPoint(cp.name, cp.adjX, cp.adjY, cp.adjZ, "トラバース")
                                                        )
                                                    }
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF047857)),
                                                modifier = Modifier.fillMaxWidth()
                                            ) { Text("補正座標を一括登録 (${res.points.size}点)") }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.COGO -> {
                        fun ptAt(i: Int) = measuredPoints.getOrNull(i) ?: measuredPoints.first()
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("座標計算 (交点・垂線・面積)")
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState())
                                    .padding(8.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf("4点交点", "3点垂直", "延長オフセット", "面積計算").forEachIndexed { idx, lbl ->
                                    FilterChip(
                                        selected = cogoTab == idx,
                                        onClick = {
                                            cogoTab = idx
                                            cogoResult = null
                                            cogoAreaSqm = null
                                        },
                                        label = { Text(lbl, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    )
                                }
                            }

                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .verticalScroll(rememberScrollState())
                                    .padding(horizontal = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                if (measuredPoints.size < 2) {
                                    Text("計算には2点以上の座標が必要です", fontSize = 13.sp)
                                } else {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        OutlinedButton(
                                            onClick = { cogoIdxA = (cogoIdxA + 1) % measuredPoints.size },
                                            modifier = Modifier.weight(1f)
                                        ) { Text("点1: ${ptAt(cogoIdxA).name}", fontSize = 11.sp) }
                                        OutlinedButton(
                                            onClick = { cogoIdxB = (cogoIdxB + 1) % measuredPoints.size },
                                            modifier = Modifier.weight(1f)
                                        ) { Text("点2: ${ptAt(cogoIdxB).name}", fontSize = 11.sp) }
                                    }
                                    if (cogoTab == 0 || cogoTab == 1) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            OutlinedButton(
                                                onClick = { cogoIdxC = (cogoIdxC + 1) % measuredPoints.size },
                                                modifier = Modifier.weight(1f)
                                            ) { Text("点3: ${ptAt(cogoIdxC).name}", fontSize = 11.sp) }
                                            if (cogoTab == 0) {
                                                OutlinedButton(
                                                    onClick = { cogoIdxD = (cogoIdxD + 1) % measuredPoints.size },
                                                    modifier = Modifier.weight(1f)
                                                ) { Text("点4: ${ptAt(cogoIdxD).name}", fontSize = 11.sp) }
                                            }
                                        }
                                    }
                                    if (cogoTab == 2) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            OutlinedTextField(
                                                value = cogoDistInput,
                                                onValueChange = { cogoDistInput = it },
                                                label = { Text("延長距離 (m)") },
                                                modifier = Modifier.weight(1f),
                                                singleLine = true
                                            )
                                            OutlinedTextField(
                                                value = cogoOffsetInput,
                                                onValueChange = { cogoOffsetInput = it },
                                                label = { Text("右オフセット (m)") },
                                                modifier = Modifier.weight(1f),
                                                singleLine = true
                                            )
                                        }
                                    }

                                    Button(
                                        onClick = {
                                            val p1 = ptAt(cogoIdxA)
                                            val p2 = ptAt(cogoIdxB)
                                            val p3 = ptAt(cogoIdxC)
                                            val p4 = ptAt(cogoIdxD)
                                            when (cogoTab) {
                                                0 -> cogoResult = SurveyMath.calcFourPointIntersection(p1, p2, p3, p4)
                                                1 -> cogoResult = SurveyMath.calcPerpendicularPoint(p1, p2, p3)
                                                2 -> cogoResult = SurveyMath.calcExtensionOffset(
                                                    p1,
                                                    p2,
                                                    cogoDistInput.toDoubleOrNull() ?: 0.0,
                                                    cogoOffsetInput.toDoubleOrNull() ?: 0.0
                                                )
                                                3 -> cogoAreaSqm = SurveyMath.calcPolygonArea(measuredPoints)
                                            }
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                        modifier = Modifier.fillMaxWidth().height(46.dp)
                                    ) { Text("計算実行", fontWeight = FontWeight.Bold) }

                                    cogoResult?.let { res ->
                                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text("${res.name}: ${res.detail}", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                                Text(
                                                    "X=${"%.4f".format(res.x)}  Y=${"%.4f".format(res.y)}  Z=${"%.3f".format(res.z)}",
                                                    fontFamily = FontFamily.Monospace,
                                                    fontSize = 12.sp
                                                )
                                                Button(
                                                    onClick = {
                                                        measuredPoints.add(0, SurveyPoint(res.name, res.x, res.y, res.z, "座標計算"))
                                                    },
                                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF047857)),
                                                    modifier = Modifier.fillMaxWidth()
                                                ) { Text("計算点を座標登録") }
                                            }
                                        }
                                    }

                                    cogoAreaSqm?.let { sqm ->
                                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                            Column(Modifier.padding(12.dp)) {
                                                Text("倍面積法 (${measuredPoints.size}点)", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                                Text(
                                                    "${"%.3f".format(sqm)} ㎡ (${"%.2f".format(sqm / 3.305785)} 坪)",
                                                    fontFamily = FontFamily.Monospace,
                                                    fontSize = 18.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Color(0xFF0077CC)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.TIE -> {
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("▽ 対辺測定")
                            Column(
                                modifier = Modifier.weight(1f).padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                val m = controller.measureSingle()
                                                tieP1 = SurveyMath.calcPointFromPolar(
                                                    stationX, stationY, stationZ, hi,
                                                    htInput.toDoubleOrNull() ?: 1.6,
                                                    m.haRad, m.vaRad, m.sd, zeroOffsetRad,
                                                    prismConstMm = prismConstMm, face = m.face
                                                )
                                                tieP2 = null
                                            }
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                        modifier = Modifier.weight(1f)
                                    ) { Text("第1点 測定") }
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                val m = controller.measureSingle()
                                                tieP2 = SurveyMath.calcPointFromPolar(
                                                    stationX, stationY, stationZ, hi,
                                                    htInput.toDoubleOrNull() ?: 1.6,
                                                    m.haRad, m.vaRad, m.sd, zeroOffsetRad,
                                                    prismConstMm = prismConstMm, face = m.face
                                                )
                                            }
                                        },
                                        enabled = tieP1 != null,
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFEA580C)),
                                        modifier = Modifier.weight(1f)
                                    ) { Text("第2点 測定") }
                                }
                                if (tieP1 != null && tieP2 != null) {
                                    val hd = hypot(tieP2!!.x - tieP1!!.x, tieP2!!.y - tieP1!!.y)
                                    val dz = tieP2!!.z - tieP1!!.z
                                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                        Column(Modifier.padding(14.dp)) {
                                            Text("水平距離 HD: ${"%.4f".format(hd)} m", fontSize = 20.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                                            Text("高低差 dZ: ${"%.3f".format(dz)} m", fontSize = 15.sp, fontFamily = FontFamily.Monospace)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.EXCHANGE, SokurimoScreen.BROWSE -> {
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("${currentScreen.label} (${measuredPoints.size}点)")
                            Column(
                                modifier = Modifier.weight(1f).padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Button(
                                        onClick = { showManualPointDialog = true },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF047857)),
                                        contentPadding = PaddingValues(horizontal = 8.dp),
                                        modifier = Modifier.weight(1f).height(44.dp)
                                    ) {
                                        Text("+ 座標登録", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                    }
                                    Button(
                                        onClick = {
                                            val sima = SurveyMath.exportSima(activeJob.name, measuredPoints)
                                            onExportSima(sima)
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                        contentPadding = PaddingValues(horizontal = 8.dp),
                                        modifier = Modifier.weight(1f).height(44.dp)
                                    ) {
                                        Text("SIMA 書出", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                    }
                                    Button(
                                        onClick = { showSimaImportDialog = true },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0E7490)),
                                        contentPadding = PaddingValues(horizontal = 8.dp),
                                        modifier = Modifier.weight(1f).height(44.dp)
                                    ) {
                                        Text("SIMA 読込", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                    }
                                }
                                LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    items(measuredPoints.indices.toList()) { ptIdx ->
                                        val pt = measuredPoints[ptIdx]
                                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                            Row(
                                                Modifier.padding(10.dp).fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Column(Modifier.weight(1f)) {
                                                    Text("${pt.name} (${pt.code})", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                                    Text(
                                                        "X:${"%.3f".format(pt.x)} Y:${"%.3f".format(pt.y)} Z:${"%.3f".format(pt.z)}",
                                                        fontFamily = FontFamily.Monospace,
                                                        fontSize = 11.sp
                                                    )
                                                }
                                                IconButton(
                                                    onClick = {
                                                        if (ptIdx in measuredPoints.indices) measuredPoints.removeAt(ptIdx)
                                                    },
                                                    modifier = Modifier.size(32.dp)
                                                ) {
                                                    Icon(Icons.Default.Delete, contentDescription = "削除", tint = Color(0xFF94A3B8))
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.SETTINGS -> {
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("設定 (スタイル・音声・S5通信)")
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .verticalScroll(rememberScrollState())
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("スタイル切替", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            listOf("blue" to "青", "red" to "赤", "light" to "L").forEach { (id, lbl) ->
                                                FilterChip(
                                                    selected = sokurimoStyle == id,
                                                    onClick = { sokurimoStyle = id },
                                                    label = { Text("スタイル-$lbl") }
                                                )
                                            }
                                        }
                                        Row(
                                            Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("音声ガイド・確認ビープ音", fontSize = 13.sp)
                                            Switch(checked = voiceEnabled, onCheckedChange = { voiceEnabled = it })
                                        }
                                    }
                                }

                                Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("Trimble S5 接続設定", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                        Button(
                                            onClick = { showConnectSheet = true },
                                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0E9AA7)),
                                            modifier = Modifier.fillMaxWidth()
                                        ) { Text("Bluetooth接続先を選択") }
                                        OutlinedTextField(
                                            value = toleranceMm,
                                            onValueChange = { toleranceMm = it },
                                            label = { Text("測設許容誤差 (mm)") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                    }
                                }
                            }
                        }
                    }

                    SokurimoScreen.MAP -> {
                        var mapTappedPt by remember { mutableStateOf<SurveyPoint?>(null) }
                        Column(modifier = Modifier.fillMaxSize()) {
                            SokurimoHeader("現場マップ [${activeJob.name}]")
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState())
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                AndroidBgMap.entries.forEach { m ->
                                    FilterChip(
                                        selected = bgMap == m,
                                        onClick = { bgMap = m },
                                        label = { Text(m.label, fontSize = 11.sp) }
                                    )
                                }
                            }
                            Column(
                                modifier = Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 4.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                FieldPlanMapCanvas(
                                    stationX = stationX,
                                    stationY = stationY,
                                    points = measuredPoints,
                                    liveHaRad = telemetry.haRad,
                                    liveHd = telemetry.hd,
                                    laserOn = telemetry.laserPointer,
                                    bgMap = bgMap,
                                    highlightStationName = stationName,
                                    onPointTap = { _, pt -> mapTappedPt = pt },
                                    modifier = Modifier.fillMaxWidth().weight(1f)
                                )
                                mapTappedPt?.let { tapped ->
                                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Column(Modifier.weight(1f)) {
                                                Text("${tapped.name} (${tapped.code})", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                                Text(
                                                    "X:${"%.3f".format(tapped.x)} Y:${"%.3f".format(tapped.y)}",
                                                    fontFamily = FontFamily.Monospace,
                                                    fontSize = 10.sp
                                                )
                                            }
                                            Button(
                                                onClick = {
                                                    stationName = tapped.name
                                                    stationX = tapped.x
                                                    stationY = tapped.y
                                                    stationZ = tapped.z
                                                    showSetupDialog = true
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0077CC)),
                                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                                modifier = Modifier.height(34.dp)
                                            ) {
                                                Text("器械点にセット", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                }
                                Text(
                                    "平面直角 第${activeJob.zone}系 · ${measuredPoints.size}点 (点をタップして選択可能)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }

            // PERSISTENT DARK RIGHT TS CONTROL DOCK (Sokurimo Signature)
            Column(
                modifier = Modifier
                    .width(76.dp)
                    .fillMaxHeight()
                    .background(Color(0xFF2F3338))
                    .padding(4.dp),
                verticalArrangement = Arrangement.SpaceBetween,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    DockTileButton(
                        label = "TS接続",
                        icon = Icons.Default.SwapHoriz,
                        bg = Color(0xFF0E9AA7),
                        onClick = { showConnectSheet = true }
                    )
                    DockTileButton(
                        label = "自動視準",
                        icon = Icons.Default.CenterFocusStrong,
                        bg = if (telemetry.trackingMode != TrackingMode.MANUAL) Color(0xFF2389DA) else Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.setTrackingMode(TrackingMode.AUTOLOCK) } }
                    )
                    DockTileButton(
                        label = "手動視準",
                        icon = Icons.Default.Visibility,
                        bg = if (telemetry.trackingMode == TrackingMode.MANUAL) Color(0xFF2389DA) else Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.setTrackingMode(TrackingMode.MANUAL) } }
                    )
                    DockTileButton(
                        label = "プリズム",
                        subLabel = "${prismConstMm.toInt()}mm",
                        icon = Icons.Default.GpsFixed,
                        bg = if (targetKind == TargetKind.PRISM) Color(0xFF0077CC) else Color(0xFF3A3F45),
                        onClick = {
                            targetKind = TargetKind.PRISM
                            scope.launch { controller.setEdmMode(EdmMode.STD) }
                        }
                    )
                    DockTileButton(
                        label = "ノンプリ",
                        icon = Icons.Default.Sensors,
                        bg = if (targetKind == TargetKind.NONPRISM) Color(0xFFB91C1C) else Color(0xFF3A3F45),
                        onClick = {
                            targetKind = TargetKind.NONPRISM
                            scope.launch { controller.setEdmMode(EdmMode.DR) }
                        }
                    )
                    DockTileButton(
                        label = "シート",
                        subLabel = "0mm",
                        icon = Icons.Default.GridOn,
                        bg = if (targetKind == TargetKind.SHEET) Color(0xFF0077CC) else Color(0xFF3A3F45),
                        onClick = {
                            targetKind = TargetKind.SHEET
                            prismConstMm = 0.0
                            scope.launch { controller.setEdmMode(EdmMode.STD) }
                        }
                    )
                    DockTileButton(
                        label = "+ 定数",
                        icon = Icons.Default.Add,
                        bg = Color(0xFF3A3F45),
                        onClick = { showConstDialog = true }
                    )

                    HorizontalDivider(color = Color(0xFF4B5563), modifier = Modifier.padding(vertical = 2.dp))

                    DockTileButton(
                        label = "レーザー",
                        subLabel = if (telemetry.laserPointer) "ON" else "未確認",
                        icon = Icons.Default.Flare,
                        bg = if (telemetry.laserPointer) Color(0xFFB91C1C) else Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.toggleLaserPointer() } }
                    )
                    DockTileButton(
                        label = "ガイド",
                        subLabel = if (telemetry.tracklight) "ON" else "未確認",
                        icon = Icons.Default.Lightbulb,
                        bg = if (telemetry.tracklight) Color(0xFFD97706) else Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.toggleTracklight() } }
                    )
                    DockTileButton(
                        label = "サーチ",
                        icon = Icons.Default.Search,
                        bg = if (telemetry.isSearching) Color(0xFF0E9AA7) else Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.searchPrism() } }
                    )
                    DockTileButton(
                        label = "反転F${telemetry.face}",
                        icon = Icons.Default.Refresh,
                        bg = Color(0xFF3A3F45),
                        onClick = { scope.launch { controller.changeFace() } }
                    )
                    DockTileButton(
                        label = "旋回",
                        icon = Icons.Default.RotateRight,
                        bg = Color(0xFF3A3F45),
                        onClick = { showSlewDialog = true }
                    )
                }

                Column(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.padding(top = 4.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (currentScreen == SokurimoScreen.TIE) Color(0xFF0077CC) else Color(0xFFE5E7EB))
                            .clickable { navigateTo(SokurimoScreen.TIE) }
                            .padding(vertical = 7.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            "▽ 対辺測定",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (currentScreen == SokurimoScreen.TIE) Color.White else Color(0xFF111827),
                            maxLines = 1
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(Color(0xFF4B5563))
                            .clickable { currentScreen = SokurimoScreen.HOME },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.Apps, contentDescription = "画面一覧", tint = Color.White)
                    }
                }
            }
        }
    }

    if (showConnectSheet) {
        ModalBottomSheet(onDismissRequest = { showConnectSheet = false }) {
            Column(Modifier.padding(16.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Trimble S5 実機接続", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                if (bondedBtNames.isEmpty()) {
                    Text("ペアリング済みBluetooth SPP機器なし", fontSize = 12.sp)
                } else {
                    bondedBtNames.forEach { (name, action) ->
                        OutlinedButton(
                            onClick = {
                                action()
                                showConnectSheet = false
                            },
                            modifier = Modifier.fillMaxWidth().height(46.dp)
                        ) { Text(name) }
                    }
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }

    if (showConstDialog) {
        var constText by remember { mutableStateOf(prismConstMm.toString()) }
        var htText by remember { mutableStateOf(htInput) }
        AlertDialog(
            onDismissRequest = { showConstDialog = false },
            title = { Text("定数・目標高設定", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = constText, onValueChange = { constText = it }, label = { Text("プリズム定数 (mm)") })
                    OutlinedTextField(value = htText, onValueChange = { htText = it }, label = { Text("目標高 HT (m)") })
                }
            },
            confirmButton = {
                Button(onClick = {
                    prismConstMm = constText.toDoubleOrNull() ?: 0.0
                    htInput = htText
                    showConstDialog = false
                }) { Text("確定") }
            },
            dismissButton = {
                TextButton(onClick = { showConstDialog = false }) { Text("取消") }
            }
        )
    }

    if (showSlewDialog) {
        AlertDialog(
            onDismissRequest = { showSlewDialog = false },
            title = {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("サーボ旋回 (0x73 / 0x5B)", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "F${telemetry.face}",
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0077CC)
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("上下反転", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Switch(
                            checked = invertSlewVa,
                            onCheckedChange = { invertSlewVa = it }
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { scope.launch { controller.jogServo(-12.57, 0.0, 400L) } },
                            modifier = Modifier.weight(1f)
                        ) { Text("← 左5°") }
                        OutlinedButton(
                            onClick = { scope.launch { controller.jogServo(12.57, 0.0, 400L) } },
                            modifier = Modifier.weight(1f)
                        ) { Text("右5° →") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val upSign = if (invertSlewVa) 1.0 else -1.0
                        val downSign = -upSign
                        OutlinedButton(
                            onClick = { scope.launch { controller.jogServo(0.0, upSign * 20.95, 250L) } },
                            modifier = Modifier.weight(1f)
                        ) { Text("↑ 上5°") }
                        OutlinedButton(
                            onClick = { scope.launch { controller.jogServo(0.0, downSign * 20.95, 250L) } },
                            modifier = Modifier.weight(1f)
                        ) { Text("↓ 下5°") }
                    }
                    Button(
                        onClick = { scope.launch { controller.stopJog() } },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("停止 (0x5B)", fontWeight = FontWeight.Bold)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showSlewDialog = false }) { Text("閉じる") }
            }
        )
    }

    if (showElectronicLevelDialog) {
        val tiltMagSec = hypot(telemetry.tiltXSec, telemetry.tiltYSec)
        val levelOut = telemetry.tiltOutOfRange || telemetry.compensatorStatus == 1 || tiltMagSec > 360.0
        val compLabel = when {
            levelOut -> "補償範囲外 (要整準)"
            telemetry.compensatorStatus == 4 -> "補償器待機 (動揺で自動更新)"
            telemetry.compensatorStatus == 2 -> "リアルタイム追跡中 (0x02)"
            else -> "水平待機 (${telemetry.compensatorStatus})"
        }
        AlertDialog(
            onDismissRequest = { showElectronicLevelDialog = false },
            title = { Text("電子気泡管 · 2軸チルトモニター", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        compLabel,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (levelOut) Color(0xFFDC2626) else Color(0xFF047857)
                    )
                    Canvas(modifier = Modifier.size(180.dp)) {
                        val r = size.minDimension / 2f
                        val c = Offset(r, r)
                        drawCircle(Color(0xFF0B1220), radius = r - 2f, center = c)
                        drawCircle(
                            color = if (levelOut) Color(0xFFEF4444) else Color(0xFF475569),
                            radius = r - 8f,
                            center = c,
                            style = Stroke(width = 3f)
                        )
                        drawCircle(Color(0xFF10B981), radius = (r - 8f) / 6f, center = c, style = Stroke(width = 2f))
                        drawLine(Color(0xFF334155), Offset(r, 8f), Offset(r, size.height - 8f), strokeWidth = 1.5f)
                        drawLine(Color(0xFF334155), Offset(8f, r), Offset(size.width - 8f, r), strokeWidth = 1.5f)
                        val normMag = min(1.04, tiltMagSec / 360.0)
                        val scale = if (tiltMagSec > 1e-6) (normMag * (r - 18f)) / tiltMagSec else 0.0
                        val bx = (r + telemetry.tiltXSec * scale).toFloat()
                        val by = (r - telemetry.tiltYSec * scale).toFloat()
                        drawCircle(
                            color = if (levelOut) Color(0xFFEF4444) else if (tiltMagSec > 30.0) Color(0xFFF59E0B) else Color(0xFF10B981),
                            radius = 12f,
                            center = Offset(bx, by)
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly
                    ) {
                        Text("X: ${"%+.1f".format(telemetry.tiltXSec)}″", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                        Text("Y: ${"%+.1f".format(telemetry.tiltYSec)}″", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { controller.calibrateTiltZero() },
                            modifier = Modifier.weight(1f)
                        ) { Text("0″ 較正", fontSize = 11.sp) }
                        if (telemetry.tiltZeroCalibrated) {
                            OutlinedButton(
                                onClick = { controller.resetTiltCalibration() },
                                modifier = Modifier.weight(1f)
                            ) { Text("較正解除", fontSize = 11.sp) }
                        } else {
                            OutlinedButton(
                                onClick = { scope.launch { controller.refreshTiltStream() } },
                                modifier = Modifier.weight(1f)
                            ) { Text("再要求", fontSize = 11.sp) }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showElectronicLevelDialog = false }) { Text("閉じる") }
            }
        )
    }

    if (showSimaImportDialog) {
        var simaRawText by remember { mutableStateOf("A01,1,K-1,120.500,85.200,12.400,\nA01,2,K-2,145.800,110.600,12.650,") }
        AlertDialog(
            onDismissRequest = { showSimaImportDialog = false },
            title = { Text("SIMAテキスト読込", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = simaRawText,
                    onValueChange = { simaRawText = it },
                    label = { Text("A01行を含むSIMAデータ") },
                    minLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    val pts = SurveyMath.parseSima(simaRawText)
                    if (pts.isNotEmpty()) {
                        measuredPoints.addAll(0, pts)
                    }
                    showSimaImportDialog = false
                }) { Text("取込") }
            },
            dismissButton = {
                TextButton(onClick = { showSimaImportDialog = false }) { Text("取消") }
            }
        )
    }

    if (showSetupDialog) {
        var stIdx by remember { mutableIntStateOf(0) }
        var bsIdx by remember { mutableIntStateOf(min(1, max(0, measuredPoints.lastIndex))) }
        var stNameEdit by remember { mutableStateOf(stationName) }
        var stXEdit by remember { mutableStateOf("%.3f".format(stationX)) }
        var stYEdit by remember { mutableStateOf("%.3f".format(stationY)) }
        var stZEdit by remember { mutableStateOf("%.3f".format(stationZ)) }
        var hiEdit by remember { mutableStateOf("%.3f".format(hi)) }
        var mapPickMode by remember { mutableIntStateOf(0) } // 0: 器械点, 1: 後視点
        AlertDialog(
            onDismissRequest = { showSetupDialog = false },
            title = { Text("器械設置 (既知点 / 後視方位)", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    if (measuredPoints.isNotEmpty()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip(
                                selected = mapPickMode == 0,
                                onClick = { mapPickMode = 0 },
                                label = { Text("① 器械点を図面選択", fontSize = 10.sp) }
                            )
                            FilterChip(
                                selected = mapPickMode == 1,
                                onClick = { mapPickMode = 1 },
                                label = { Text("② 後視点を図面選択", fontSize = 10.sp) }
                            )
                        }
                        FieldPlanMapCanvas(
                            stationX = stXEdit.toDoubleOrNull() ?: stationX,
                            stationY = stYEdit.toDoubleOrNull() ?: stationY,
                            points = measuredPoints,
                            liveHaRad = telemetry.haRad,
                            liveHd = telemetry.hd,
                            laserOn = telemetry.laserPointer,
                            bgMap = bgMap,
                            highlightStationName = stNameEdit,
                            highlightBacksightName = measuredPoints.getOrNull(bsIdx)?.name,
                            onPointTap = { idx, p ->
                                if (mapPickMode == 0) {
                                    stIdx = idx
                                    stNameEdit = p.name
                                    stXEdit = "%.3f".format(p.x)
                                    stYEdit = "%.3f".format(p.y)
                                    stZEdit = "%.3f".format(p.z)
                                    if (bsIdx == idx && measuredPoints.size > 1) {
                                        bsIdx = (idx + 1) % measuredPoints.size
                                    }
                                    mapPickMode = 1
                                } else if (idx != stIdx) {
                                    bsIdx = idx
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(155.dp)
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(
                                onClick = {
                                    stIdx = (stIdx + 1) % measuredPoints.size
                                    val p = measuredPoints[stIdx]
                                    stNameEdit = p.name
                                    stXEdit = "%.3f".format(p.x)
                                    stYEdit = "%.3f".format(p.y)
                                    stZEdit = "%.3f".format(p.z)
                                },
                                modifier = Modifier.weight(1f)
                            ) { Text("器械点: $stNameEdit", fontSize = 11.sp) }
                            OutlinedButton(
                                onClick = { bsIdx = (bsIdx + 1) % measuredPoints.size },
                                modifier = Modifier.weight(1f)
                            ) { Text("後視: ${measuredPoints.getOrNull(bsIdx)?.name ?: "-"}", fontSize = 11.sp) }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(value = stNameEdit, onValueChange = { stNameEdit = it }, label = { Text("点名") }, modifier = Modifier.weight(1f), singleLine = true)
                        OutlinedTextField(value = hiEdit, onValueChange = { hiEdit = it }, label = { Text("器械高HI") }, modifier = Modifier.weight(1f), singleLine = true)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(value = stXEdit, onValueChange = { stXEdit = it }, label = { Text("X (北)") }, modifier = Modifier.weight(1f), singleLine = true)
                        OutlinedTextField(value = stYEdit, onValueChange = { stYEdit = it }, label = { Text("Y (東)") }, modifier = Modifier.weight(1f), singleLine = true)
                    }
                    OutlinedTextField(value = stZEdit, onValueChange = { stZEdit = it }, label = { Text("Z (標高)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    val curNx = stXEdit.toDoubleOrNull() ?: stationX
                    val curNy = stYEdit.toDoubleOrNull() ?: stationY
                    val curBsPt = measuredPoints.getOrNull(bsIdx)
                    if (curBsPt != null && (curBsPt.x != curNx || curBsPt.y != curNy)) {
                        val calcBsHd = hypot(curBsPt.x - curNx, curBsPt.y - curNy)
                        val resMm = (telemetry.hd - calcBsHd) * 1000.0
                        val overTol = abs(resMm) > 15.0
                        Text(
                            "計算HD ${"%.3f".format(calcBsHd)}m · 実測較差 ${"%.1f".format(resMm)}mm ${if (overTol) "⚠ 公差超過(>15mm)" else "✓ 公差内"}",
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (overTol) Color(0xFFB91C1C) else Color(0xFF065F46)
                        )
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val nx = stXEdit.toDoubleOrNull() ?: stationX
                    val ny = stYEdit.toDoubleOrNull() ?: stationY
                    val nz = stZEdit.toDoubleOrNull() ?: stationZ
                    val nhi = hiEdit.toDoubleOrNull() ?: hi
                    stationName = stNameEdit.ifBlank { "T-1" }
                    stationX = nx
                    stationY = ny
                    stationZ = nz
                    hi = nhi
                    val bsPt = measuredPoints.getOrNull(bsIdx)
                    if (bsPt != null && (bsPt.x != nx || bsPt.y != ny)) {
                        val bsAz = SurveyMath.normalizeRad(atan2(bsPt.y - ny, bsPt.x - nx))
                        val f1Ha = if (telemetry.face == 1) telemetry.haRad else SurveyMath.normalizeRad(telemetry.haRad - PI)
                        zeroOffsetRad = SurveyMath.normalizeRad(bsAz - f1Ha)
                    }
                    showSetupDialog = false
                }) { Text("設置確定") }
            },
            dismissButton = {
                TextButton(onClick = { showSetupDialog = false }) { Text("取消") }
            }
        )
    }

    if (showManualPointDialog) {
        var ptName by remember { mutableStateOf("P-${measuredPoints.size + 1}") }
        var ptX by remember { mutableStateOf("%.3f".format(stationX + 10.0)) }
        var ptY by remember { mutableStateOf("%.3f".format(stationY + 10.0)) }
        var ptZ by remember { mutableStateOf("%.3f".format(stationZ)) }
        var ptCode by remember { mutableStateOf("測設点") }
        AlertDialog(
            onDismissRequest = { showManualPointDialog = false },
            title = { Text("座標新規登録", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(value = ptName, onValueChange = { ptName = it }, label = { Text("点名") }, modifier = Modifier.weight(1f), singleLine = true)
                        OutlinedTextField(value = ptCode, onValueChange = { ptCode = it }, label = { Text("種別/コード") }, modifier = Modifier.weight(1f), singleLine = true)
                    }
                    OutlinedTextField(value = ptX, onValueChange = { ptX = it }, label = { Text("X (北)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = ptY, onValueChange = { ptY = it }, label = { Text("Y (東)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = ptZ, onValueChange = { ptZ = it }, label = { Text("Z (標高)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                }
            },
            confirmButton = {
                Button(onClick = {
                    val x = ptX.toDoubleOrNull()
                    val y = ptY.toDoubleOrNull()
                    val z = ptZ.toDoubleOrNull() ?: 0.0
                    if (ptName.isNotBlank() && x != null && y != null) {
                        measuredPoints.add(0, SurveyPoint(ptName.trim(), x, y, z, ptCode.ifBlank { "手入力" }))
                    }
                    showManualPointDialog = false
                }) { Text("登録") }
            },
            dismissButton = {
                TextButton(onClick = { showManualPointDialog = false }) { Text("取消") }
            }
        )
    }
}

@Composable
private fun SokurimoTileGlyph(
    screen: SokurimoScreen,
    tint: Color,
    accentTint: Color,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val sw = w * 0.075f
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val thinStroke = Stroke(width = sw * 0.8f, cap = StrokeCap.Round, join = StrokeJoin.Round)

        when (screen) {
            SokurimoScreen.JOBS -> {
                // Folder + mountain peak + sun
                val p = Path().apply {
                    moveTo(w * 0.14f, h * 0.24f)
                    lineTo(w * 0.40f, h * 0.24f)
                    lineTo(w * 0.48f, h * 0.34f)
                    lineTo(w * 0.86f, h * 0.34f)
                    lineTo(w * 0.86f, h * 0.80f)
                    lineTo(w * 0.14f, h * 0.80f)
                    close()
                }
                drawPath(p, color = tint, style = stroke)
                val mtn = Path().apply {
                    moveTo(w * 0.22f, h * 0.72f)
                    lineTo(w * 0.42f, h * 0.46f)
                    lineTo(w * 0.58f, h * 0.64f)
                    lineTo(w * 0.70f, h * 0.52f)
                    lineTo(w * 0.80f, h * 0.72f)
                }
                drawPath(mtn, color = accentTint, style = thinStroke)
                drawCircle(color = accentTint, radius = w * 0.06f, center = Offset(w * 0.69f, h * 0.43f))
            }

            SokurimoScreen.OBSERVE -> {
                // Total station yoke + telescope + 3-leg tripod
                drawRoundRect(
                    color = accentTint,
                    topLeft = Offset(w * 0.30f, h * 0.14f),
                    size = Size(w * 0.40f, h * 0.20f),
                    cornerRadius = CornerRadius(w * 0.06f, w * 0.06f),
                    style = stroke
                )
                drawCircle(color = tint, radius = w * 0.07f, center = Offset(w * 0.50f, h * 0.24f))
                drawLine(tint, Offset(w * 0.26f, h * 0.44f), Offset(w * 0.74f, h * 0.44f), strokeWidth = sw)
                drawLine(tint, Offset(w * 0.50f, h * 0.35f), Offset(w * 0.50f, h * 0.86f), strokeWidth = sw)
                drawLine(tint, Offset(w * 0.42f, h * 0.44f), Offset(w * 0.20f, h * 0.86f), strokeWidth = sw)
                drawLine(tint, Offset(w * 0.58f, h * 0.44f), Offset(w * 0.80f, h * 0.86f), strokeWidth = sw)
            }

            SokurimoScreen.STAKEOUT -> {
                // Hammer striking boundary stake
                drawRect(
                    color = tint,
                    topLeft = Offset(w * 0.24f, h * 0.48f),
                    size = Size(w * 0.20f, h * 0.38f),
                    style = stroke
                )
                drawLine(accentTint, Offset(w * 0.24f, h * 0.60f), Offset(w * 0.44f, h * 0.60f), strokeWidth = sw * 0.75f)
                drawLine(tint, Offset(w * 0.56f, h * 0.28f), Offset(w * 0.86f, h * 0.14f), strokeWidth = sw * 1.1f)
                val head = Path().apply {
                    moveTo(w * 0.46f, h * 0.20f)
                    lineTo(w * 0.64f, h * 0.36f)
                    lineTo(w * 0.54f, h * 0.44f)
                    lineTo(w * 0.36f, h * 0.28f)
                    close()
                }
                drawPath(head, color = accentTint)
            }

            SokurimoScreen.COGO -> {
                // Pocket calculator
                drawRoundRect(
                    color = tint,
                    topLeft = Offset(w * 0.22f, h * 0.12f),
                    size = Size(w * 0.56f, h * 0.76f),
                    cornerRadius = CornerRadius(w * 0.08f, w * 0.08f),
                    style = stroke
                )
                drawRect(
                    color = accentTint,
                    topLeft = Offset(w * 0.31f, h * 0.21f),
                    size = Size(w * 0.38f, h * 0.16f),
                    style = thinStroke
                )
                for (r in 0..2) {
                    for (c in 0..2) {
                        drawCircle(
                            color = tint,
                            radius = w * 0.045f,
                            center = Offset(w * (0.34f + c * 0.16f), h * (0.48f + r * 0.13f))
                        )
                    }
                }
            }

            SokurimoScreen.BROWSE -> {
                // Magnifying glass over scatter marks
                drawCircle(color = accentTint, radius = w * 0.055f, center = Offset(w * 0.24f, h * 0.74f))
                drawCircle(color = accentTint, radius = w * 0.055f, center = Offset(w * 0.46f, h * 0.50f))
                drawCircle(
                    color = tint,
                    radius = w * 0.24f,
                    center = Offset(w * 0.48f, h * 0.46f),
                    style = stroke
                )
                drawLine(tint, Offset(w * 0.65f, h * 0.63f), Offset(w * 0.85f, h * 0.84f), strokeWidth = sw * 1.4f)
            }

            SokurimoScreen.TRAVERSE -> {
                // M-shaped 5-node zigzag traverse route
                val pts = listOf(
                    Offset(w * 0.14f, h * 0.72f),
                    Offset(w * 0.30f, h * 0.32f),
                    Offset(w * 0.50f, h * 0.56f),
                    Offset(w * 0.70f, h * 0.24f),
                    Offset(w * 0.86f, h * 0.66f)
                )
                for (i in 0 until pts.lastIndex) {
                    drawLine(tint, pts[i], pts[i + 1], strokeWidth = sw)
                }
                pts.forEach { p ->
                    drawCircle(color = accentTint, radius = w * 0.08f, center = p)
                }
            }

            SokurimoScreen.EXCHANGE -> {
                // Bold opposing bidirectional arrows
                drawLine(tint, Offset(w * 0.18f, h * 0.35f), Offset(w * 0.80f, h * 0.35f), strokeWidth = sw * 1.15f)
                val topHead = Path().apply {
                    moveTo(w * 0.64f, h * 0.21f)
                    lineTo(w * 0.84f, h * 0.35f)
                    lineTo(w * 0.64f, h * 0.49f)
                }
                drawPath(topHead, color = tint, style = stroke)

                drawLine(accentTint, Offset(w * 0.20f, h * 0.65f), Offset(w * 0.82f, h * 0.65f), strokeWidth = sw * 1.15f)
                val botHead = Path().apply {
                    moveTo(w * 0.36f, h * 0.51f)
                    lineTo(w * 0.16f, h * 0.65f)
                    lineTo(w * 0.36f, h * 0.79f)
                }
                drawPath(botHead, color = accentTint, style = stroke)
            }

            SokurimoScreen.SETTINGS -> {
                // 3 vertical equalizer fader sliders
                val xs = listOf(w * 0.25f, w * 0.50f, w * 0.75f)
                val knobYs = listOf(h * 0.34f, h * 0.64f, h * 0.42f)
                xs.forEachIndexed { idx, x ->
                    drawLine(tint, Offset(x, h * 0.16f), Offset(x, h * 0.84f), strokeWidth = sw)
                    drawCircle(color = accentTint, radius = w * 0.09f, center = Offset(x, knobYs[idx]))
                }
            }

            SokurimoScreen.MAP -> {
                // Folded 3-panel map with marker pin
                val mapPath = Path().apply {
                    moveTo(w * 0.14f, h * 0.26f)
                    lineTo(w * 0.38f, h * 0.18f)
                    lineTo(w * 0.62f, h * 0.28f)
                    lineTo(w * 0.86f, h * 0.20f)
                    lineTo(w * 0.86f, h * 0.76f)
                    lineTo(w * 0.62f, h * 0.84f)
                    lineTo(w * 0.38f, h * 0.74f)
                    lineTo(w * 0.14f, h * 0.82f)
                    close()
                }
                drawPath(mapPath, color = tint, style = stroke)
                drawLine(tint, Offset(w * 0.38f, h * 0.18f), Offset(w * 0.38f, h * 0.74f), strokeWidth = sw * 0.7f)
                drawLine(tint, Offset(w * 0.62f, h * 0.28f), Offset(w * 0.62f, h * 0.84f), strokeWidth = sw * 0.7f)
                drawCircle(color = accentTint, radius = w * 0.075f, center = Offset(w * 0.50f, h * 0.46f))
            }

            else -> {
                drawCircle(color = tint, radius = w * 0.25f, style = stroke)
            }
        }
    }
}

@Composable
private fun SokurimoHeader(title: String) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF383C42))
            .padding(horizontal = 12.dp, vertical = 8.dp)
    ) {
        Text(
            title,
            color = Color.White,
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun DockTileButton(
    label: String,
    subLabel: String? = null,
    icon: ImageVector,
    bg: Color,
    onClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(6.dp))
            .background(bg)
            .clickable(onClick = onClick)
            .padding(vertical = 5.dp, horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(icon, contentDescription = label, tint = Color.White, modifier = Modifier.size(16.dp))
        Text(
            label,
            color = Color.White,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Clip
        )
        if (subLabel != null) {
            Text(
                subLabel,
                color = Color.White.copy(alpha = 0.85f),
                fontSize = 9.sp,
                maxLines = 1
            )
        }
    }
}

@Composable
private fun FieldPlanMapCanvas(
    stationX: Double,
    stationY: Double,
    points: List<SurveyPoint>,
    liveHaRad: Double,
    liveHd: Double,
    laserOn: Boolean,
    bgMap: AndroidBgMap = AndroidBgMap.GRID,
    highlightStationName: String? = null,
    highlightBacksightName: String? = null,
    onPointTap: ((Int, SurveyPoint) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    var canvasSize by remember { mutableStateOf(IntSize.Zero) }
    val latestOnPointTap by rememberUpdatedState(onPointTap)
    val allX = if (points.isNotEmpty()) points.map { it.x } else listOf(stationX)
    val allY = if (points.isNotEmpty()) points.map { it.y } else listOf(stationY)
    val minX = allX.minOrNull() ?: stationX
    val maxX = allX.maxOrNull() ?: stationX
    val minY = allY.minOrNull() ?: stationY
    val maxY = allY.maxOrNull() ?: stationY
    val centerWorldX = (minX + maxX) / 2.0
    val centerWorldY = (minY + maxY) / 2.0
    val spanX = max(12.0, maxX - minX)
    val spanY = max(12.0, maxY - minY)

    ElevatedCard(modifier = modifier, shape = RoundedCornerShape(10.dp)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(bgMap.bgColor))
                .onSizeChanged { canvasSize = it }
                .pointerInput(points.size, centerWorldX, centerWorldY, spanX, spanY, canvasSize) {
                    if (latestOnPointTap != null && canvasSize.width > 0 && canvasSize.height > 0) {
                        detectTapGestures { tap ->
                            val w = canvasSize.width.toFloat()
                            val h = canvasSize.height.toFloat()
                            val sc = min((w * 0.72) / spanY, (h * 0.72) / spanX).toFloat()
                            val cx = w / 2f
                            val cy = h / 2f
                            var bestIdx = -1
                            var bestDist = 48f
                            points.forEachIndexed { idx, pt ->
                                val sx = cx + ((pt.y - centerWorldY) * sc).toFloat()
                                val sy = cy - ((pt.x - centerWorldX) * sc).toFloat()
                                val d = hypot((tap.x - sx).toDouble(), (tap.y - sy).toDouble()).toFloat()
                                if (d < bestDist) {
                                    bestDist = d
                                    bestIdx = idx
                                }
                            }
                            if (bestIdx >= 0) {
                                latestOnPointTap?.invoke(bestIdx, points[bestIdx])
                            }
                        }
                    }
                }
        ) {
            val scale = min((size.width * 0.72) / spanY, (size.height * 0.72) / spanX).toFloat()

            val cx = size.width / 2f
            val cy = size.height / 2f

            fun toScreen(xN: Double, yE: Double): Offset {
                val sx = cx + ((yE - centerWorldY) * scale).toFloat()
                val sy = cy - ((xN - centerWorldX) * scale).toFloat()
                return Offset(sx, sy)
            }

            val stepPx = max(24f, 10f * scale)
            var gx = cx % stepPx
            while (gx < size.width) {
                drawLine(Color(bgMap.gridColor), Offset(gx, 0f), Offset(gx, size.height), strokeWidth = 1f)
                gx += stepPx
            }
            var gy = cy % stepPx
            while (gy < size.height) {
                drawLine(Color(bgMap.gridColor), Offset(0f, gy), Offset(size.width, gy), strokeWidth = 1f)
                gy += stepPx
            }

            val hSt = highlightStationName?.let { n -> points.firstOrNull { it.name == n } }
            val hBs = highlightBacksightName?.let { n -> points.firstOrNull { it.name == n } }
            if (hSt != null && hBs != null && hSt.name != hBs.name) {
                drawLine(
                    color = Color(0xFF059669),
                    start = toScreen(hSt.x, hSt.y),
                    end = toScreen(hBs.x, hBs.y),
                    strokeWidth = 4f,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 6f), 0f)
                )
            }

            val stPos = toScreen(stationX, stationY)
            val rayX = stationX + liveHd * cos(liveHaRad)
            val rayY = stationY + liveHd * sin(liveHaRad)
            drawLine(
                color = if (laserOn) Color(0xFFDC2626) else Color(0xFFD97706),
                start = stPos,
                end = toScreen(rayX, rayY),
                strokeWidth = 3f,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 6f), 0f)
            )

            points.forEach { pt ->
                val p = toScreen(pt.x, pt.y)
                if (pt.name == highlightStationName) {
                    drawCircle(color = Color(0xFF0077CC), radius = 16f, center = p, style = Stroke(width = 4f))
                }
                if (pt.name == highlightBacksightName) {
                    drawCircle(color = Color(0xFF059669), radius = 15f, center = p, style = Stroke(width = 4f))
                }
                val color = when (pt.code) {
                    "器械点" -> Color(0xFF0077CC)
                    "測設点", "SIMA読込" -> Color(0xFFEA580C)
                    "トラバース", "座標計算" -> Color(0xFF059669)
                    else -> if (bgMap == AndroidBgMap.PHOTO) Color(0xFFF8FAFC) else Color(0xFF0F172A)
                }
                drawCircle(color = color, radius = 9f, center = p)
            }
        }
    }
}

@Composable
private fun TelemetryCard(
    telemetry: S5TelemetryState,
    coord: SurveyPoint,
    onOpenLevel: () -> Unit = {}
) {
    Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("水平角 ${SurveyMath.formatDMS(telemetry.haRad)}", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                Text("鉛直角 ${SurveyMath.formatDMS(telemetry.vaRad)}", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("HD ${"%.3f".format(telemetry.hd)} m", fontFamily = FontFamily.Monospace, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0077CC))
                Text("SD ${"%.4f".format(telemetry.sd)} m", fontFamily = FontFamily.Monospace, fontSize = 13.sp)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    "X:${"%.3f".format(coord.x)}  Y:${"%.3f".format(coord.y)}  Z:${"%.3f".format(coord.z)}",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
                Text(
                    "Bat ${telemetry.batteryPct}% · F${telemetry.face}",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (telemetry.batteryPct <= 20) Color(0xFFDC2626) else Color(0xFF047857)
                )
            }
            val levelOk = !telemetry.tiltOutOfRange && telemetry.compensatorStatus != 1
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (levelOk) Color(0xFFECFDF5) else Color(0xFFFEF2F2))
                    .clickable(onClick = onOpenLevel)
                    .padding(horizontal = 8.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "気泡管 X:${"%+.1f".format(telemetry.tiltXSec)}″  Y:${"%+.1f".format(telemetry.tiltYSec)}″  [${if (levelOk) "整準OK" else "要整準"}]",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (levelOk) Color(0xFF047857) else Color(0xFFDC2626)
                )
                Text(
                    "確認・整準",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF0077CC)
                )
            }
        }
    }
}
