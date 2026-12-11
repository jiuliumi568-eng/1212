package com.fieldsurvey.s5.math

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin

data class SurveyPoint(
    val name: String,
    val x: Double, // 北方向 (N)
    val y: Double, // 東方向 (E)
    val z: Double, // 標高 (H)
    val code: String = "現況"
)

data class StakeoutDelta(
    val targetAzimuthRad: Double,
    val targetHd: Double,
    val inOut: Double,     // + 奥へ, - 手前へ
    val leftRight: Double, // + 右へ, - 左へ
    val cutFill: Double    // + 盛土, - 切土
)

enum class TraverseMethod(val label: String) {
    CLOSED("閉合"),
    OPEN("開放"),
    CONNECTING("結合"),
    TWO_POINT("2点結合"),
    THREE_POINT("3点結合"),
    RADIAL("放射座標")
}

data class TraverseLegInput(
    val toName: String,
    val haDeg: Int,
    val haMin: Int,
    val haSec: Double,
    val hd: Double,
    val vd: Double
)

data class TraverseCalcPoint(
    val name: String,
    val azimuthRad: Double,
    val rawX: Double,
    val rawY: Double,
    val rawZ: Double,
    val adjX: Double,
    val adjY: Double,
    val adjZ: Double,
    val hd: Double
)

data class TraverseCalcResult(
    val points: List<TraverseCalcPoint>,
    val closureDx: Double,
    val closureDy: Double,
    val closureDist: Double,
    val totalLength: Double,
    val closingRatioText: String,
    val angleMisclosureSec: Double = 0.0
)

data class CogoResult(
    val name: String,
    val x: Double,
    val y: Double,
    val z: Double,
    val detail: String
)

object SurveyMath {

    val JAPAN_ZONES: List<Pair<Int, String>> = listOf(
        1 to "第1系 (長崎・鹿児島南)",
        2 to "第2系 (福岡・熊本・大分・宮崎)",
        3 to "第3系 (山口・島根・広島)",
        4 to "第4系 (香川・愛媛・徳島・高知)",
        5 to "第5系 (兵庫・鳥取・岡山)",
        6 to "第6系 (京都・大阪・福井・滋賀・三重)",
        7 to "第7系 (石川・富山・岐阜・愛知)",
        8 to "第8系 (新潟・長野・山梨・静岡)",
        9 to "第9系 (関東・福島)",
        10 to "第10系 (東北)",
        11 to "第11系 (北海道西)",
        12 to "第12系 (北海道中)",
        13 to "第13系 (北海道東)",
        14 to "第14系 (小笠原)",
        15 to "第15系 (沖縄本島)",
        16 to "第16系 (先島諸島)",
        17 to "第17系 (大東諸島)",
        18 to "第18系 (沖ノ鳥島)",
        19 to "第19系 (南鳥島)"
    )

    fun normalizeRad(rad: Double): Double {
        val twoPi = 2.0 * PI
        var r = rad % twoPi
        if (r < 0.0) r += twoPi
        return r
    }

    fun dmsToRad(deg: Int, min: Int, sec: Double): Double {
        val sign = if (deg < 0) -1.0 else 1.0
        val absDeg = abs(deg) + min / 60.0 + sec / 3600.0
        return normalizeRad(sign * absDeg * PI / 180.0)
    }

    fun formatDMS(rad: Double): String {
        val degVal = normalizeRad(rad) * 180.0 / PI
        val totalSec = (degVal * 3600.0).roundToInt()
        val deg = (totalSec / 3600) % 360
        val min = (totalSec % 3600) / 60
        val sec = totalSec % 60
        return "%03d°%02d′%02d″".format(deg, min, sec)
    }

    fun calcPointFromPolar(
        stationX: Double,
        stationY: Double,
        stationZ: Double,
        hi: Double,
        ht: Double,
        haRad: Double,
        vaRad: Double,
        sd: Double,
        zeroOffsetRad: Double,
        scaleFactor: Double = 1.0,
        prismConstMm: Double = 2.0,
        face: Int = 1,
        curvatureRefraction: Boolean = true,
        ppm: Double = 0.0
    ): SurveyPoint {
        val effHa = if (face == 2) normalizeRad(haRad - PI) else normalizeRad(haRad)
        val effVa = if (face == 2) normalizeRad(2 * PI - vaRad) else normalizeRad(vaRad)

        val sdCorr = sd * (1.0 + ppm * 1e-6) + prismConstMm / 1000.0
        val hdRaw = abs(sdCorr * sin(effVa))
        val hd = hdRaw * scaleFactor
        val crCorr = if (curvatureRefraction) ((1.0 - 0.13) * hdRaw * hdRaw) / (2.0 * 6371000.0) else 0.0
        val vd = sdCorr * cos(effVa) + crCorr
        val az = normalizeRad(effHa + zeroOffsetRad)

        return SurveyPoint(
            name = "",
            x = stationX + hd * cos(az),
            y = stationY + hd * sin(az),
            z = stationZ + hi + vd - ht
        )
    }

    fun calcStakeoutDelta(
        stationX: Double,
        stationY: Double,
        currentX: Double,
        currentY: Double,
        currentZ: Double,
        target: SurveyPoint
    ): StakeoutDelta {
        val dx = target.x - stationX
        val dy = target.y - stationY
        val targetHd = hypot(dx, dy)
        val targetAz = normalizeRad(atan2(dy, dx))

        val dtx = target.x - currentX
        val dty = target.y - currentY

        val ux = cos(targetAz)
        val uy = sin(targetAz)
        val rx = -sin(targetAz)
        val ry = cos(targetAz)

        return StakeoutDelta(
            targetAzimuthRad = targetAz,
            targetHd = targetHd,
            inOut = dtx * ux + dty * uy,
            leftRight = dtx * rx + dty * ry,
            cutFill = target.z - currentZ
        )
    }

    /**
     * トラバース計算 (閉合・開放・結合・2点/3点結合・放射座標) - 角度事前均等配賦 + コンパス則/トランジット則対応
     */
    fun solveTraverse(
        method: TraverseMethod,
        startPt: SurveyPoint,
        backsightPt: SurveyPoint,
        endPt: SurveyPoint?,
        legs: List<TraverseLegInput>,
        scaleFactor: Double = 1.0,
        useTransitRule: Boolean = false,
        distributeAngleError: Boolean = true,
        closingForesightAzRad: Double? = null,
        closingAngleRad: Double? = null
    ): TraverseCalcResult {
        if (legs.isEmpty()) {
            return TraverseCalcResult(emptyList(), 0.0, 0.0, 0.0, 0.0, "-")
        }

        val autoAzimuthFromEnd =
            (method == TraverseMethod.TWO_POINT || method == TraverseMethod.THREE_POINT) &&
                backsightPt.name == startPt.name &&
                endPt != null

        val bsAz = if (autoAzimuthFromEnd) 0.0 else normalizeRad(atan2(backsightPt.y - startPt.y, backsightPt.x - startPt.x))

        // Angular misclosure check & equal distribution when closing azimuth or closed-loop closing angle is known
        var angleMisclosureRad = 0.0
        var perLegAngleCorrRad = 0.0
        val targetClosingAz = when {
            method == TraverseMethod.CLOSED && closingAngleRad != null -> bsAz
            closingForesightAzRad != null &&
                (method == TraverseMethod.CONNECTING || method == TraverseMethod.THREE_POINT) -> closingForesightAzRad
            else -> null
        }

        if (targetClosingAz != null && !autoAzimuthFromEnd && legs.isNotEmpty()) {
            var testPrevAz = normalizeRad(bsAz + PI)
            var lastAz = bsAz
            for (i in legs.indices) {
                val inner = dmsToRad(legs[i].haDeg, legs[i].haMin, legs[i].haSec)
                lastAz = normalizeRad(normalizeRad(testPrevAz + PI) + inner)
                testPrevAz = lastAz
            }
            val observedClosingAz = if (method == TraverseMethod.CLOSED && closingAngleRad != null) {
                normalizeRad(lastAz + PI + closingAngleRad)
            } else {
                lastAz
            }
            val angleStations = if (method == TraverseMethod.CLOSED && closingAngleRad != null) legs.size + 1 else legs.size
            var diff = normalizeRad(observedClosingAz) - normalizeRad(targetClosingAz)
            if (diff > PI) diff -= 2.0 * PI
            if (diff < -PI) diff += 2.0 * PI
            angleMisclosureRad = diff
            if (distributeAngleError) {
                perLegAngleCorrRad = -angleMisclosureRad / angleStations
            }
        }

        val rawPts = mutableListOf<TraverseCalcPoint>()
        var curX = startPt.x
        var curY = startPt.y
        var curZ = startPt.z
        var prevAz = normalizeRad(bsAz + PI)
        var totalLen = 0.0
        var sumAbsDx = 0.0
        var sumAbsDy = 0.0
        val legDeltas = mutableListOf<Pair<Double, Double>>()

        for (leg in legs) {
            val innerAngle = dmsToRad(leg.haDeg, leg.haMin, leg.haSec)
            val hdScaled = leg.hd * scaleFactor
            totalLen += hdScaled

            val az = if (method == TraverseMethod.RADIAL) {
                normalizeRad(bsAz + innerAngle)
            } else {
                val backAz = normalizeRad(prevAz + PI)
                normalizeRad(backAz + innerAngle + perLegAngleCorrRad)
            }

            val baseX = if (method == TraverseMethod.RADIAL) startPt.x else curX
            val baseY = if (method == TraverseMethod.RADIAL) startPt.y else curY
            val baseZ = if (method == TraverseMethod.RADIAL) startPt.z else curZ

            val ddx = hdScaled * cos(az)
            val ddy = hdScaled * sin(az)
            val nx = baseX + ddx
            val ny = baseY + ddy
            val nz = baseZ + leg.vd

            sumAbsDx += abs(ddx)
            sumAbsDy += abs(ddy)
            legDeltas.add(ddx to ddy)

            rawPts.add(
                TraverseCalcPoint(
                    name = leg.toName,
                    azimuthRad = az,
                    rawX = nx,
                    rawY = ny,
                    rawZ = nz,
                    adjX = nx,
                    adjY = ny,
                    adjZ = nz,
                    hd = hdScaled
                )
            )
            if (method != TraverseMethod.RADIAL) {
                curX = nx
                curY = ny
                curZ = nz
                prevAz = az
            }
        }

        if (autoAzimuthFromEnd && endPt != null && rawPts.isNotEmpty()) {
            val lastRaw = rawPts.last()
            val calcDx = lastRaw.rawX - startPt.x
            val calcDy = lastRaw.rawY - startPt.y
            val targetDx = endPt.x - startPt.x
            val targetDy = endPt.y - startPt.y
            if (hypot(calcDx, calcDy) > 1e-6 && hypot(targetDx, targetDy) > 1e-6) {
                val rot = atan2(targetDy, targetDx) - atan2(calcDy, calcDx)
                val cr = cos(rot)
                val sr = sin(rot)
                for (i in rawPts.indices) {
                    val p = rawPts[i]
                    val dx = p.rawX - startPt.x
                    val dy = p.rawY - startPt.y
                    val rx = startPt.x + dx * cr - dy * sr
                    val ry = startPt.y + dx * sr + dy * cr
                    rawPts[i] = p.copy(
                        azimuthRad = normalizeRad(p.azimuthRad + rot),
                        rawX = rx,
                        rawY = ry,
                        adjX = rx,
                        adjY = ry
                    )
                }
            }
        }

        var closureDx = 0.0
        var closureDy = 0.0
        var closureDz = 0.0
        val closingTarget = when (method) {
            TraverseMethod.CLOSED -> startPt
            TraverseMethod.CONNECTING,
            TraverseMethod.TWO_POINT,
            TraverseMethod.THREE_POINT -> endPt
            else -> null
        }

        val adjustedPts = if (closingTarget != null && totalLen > 1e-6) {
            val last = rawPts.last()
            closureDx = closingTarget.x - last.rawX
            closureDy = closingTarget.y - last.rawY
            closureDz = closingTarget.z - last.rawZ

            var cumLen = 0.0
            var cumAbsDx = 0.0
            var cumAbsDy = 0.0
            rawPts.mapIndexed { idx, p ->
                cumLen += p.hd
                cumAbsDx += abs(legDeltas[idx].first)
                cumAbsDy += abs(legDeltas[idx].second)
                val ratioX = if (useTransitRule && sumAbsDx > 1e-6) cumAbsDx / sumAbsDx else cumLen / totalLen
                val ratioY = if (useTransitRule && sumAbsDy > 1e-6) cumAbsDy / sumAbsDy else cumLen / totalLen
                val ratioZ = cumLen / totalLen
                p.copy(
                    adjX = p.rawX + closureDx * ratioX,
                    adjY = p.rawY + closureDy * ratioY,
                    adjZ = p.rawZ + closureDz * ratioZ
                )
            }
        } else {
            rawPts
        }

        val closureDist = hypot(closureDx, closureDy)
        val ratioText = if (closingTarget != null && closureDist > 1e-6 && totalLen > 0.0) {
            "1 / ${(totalLen / closureDist).roundToInt()}"
        } else if (closingTarget != null) {
            "誤差 0.0mm"
        } else {
            "開放/放射"
        }

        return TraverseCalcResult(
            points = adjustedPts,
            closureDx = closureDx,
            closureDy = closureDy,
            closureDist = closureDist,
            totalLength = totalLen,
            closingRatioText = ratioText,
            angleMisclosureSec = (angleMisclosureRad * 180.0 * 3600.0) / PI
        )
    }

    /**
     * 4点交点計算 (線分 P1-P2 と 線分 P3-P4 の交点)
     */
    fun calcFourPointIntersection(
        p1: SurveyPoint,
        p2: SurveyPoint,
        p3: SurveyPoint,
        p4: SurveyPoint,
        outName: String = "K-INT"
    ): CogoResult? {
        val a1 = p2.x - p1.x
        val b1 = -(p4.x - p3.x)
        val c1 = p3.x - p1.x

        val a2 = p2.y - p1.y
        val b2 = -(p4.y - p3.y)
        val c2 = p3.y - p1.y

        val det = a1 * b2 - a2 * b1
        if (abs(det) < 1e-9) return null

        val t = (c1 * b2 - c2 * b1) / det
        val ix = p1.x + t * (p2.x - p1.x)
        val iy = p1.y + t * (p2.y - p1.y)
        val iz = p1.z + t * (p2.z - p1.z)
        val dFromP1 = hypot(ix - p1.x, iy - p1.y)
        return CogoResult(
            name = outName,
            x = ix,
            y = iy,
            z = iz,
            detail = "${p1.name}から ${"%.3f".format(dFromP1)}m"
        )
    }

    /**
     * 3点垂直計算 (点Pから直線A-Bへの垂線の足)
     */
    fun calcPerpendicularPoint(
        a: SurveyPoint,
        b: SurveyPoint,
        p: SurveyPoint,
        outName: String = "H-FOOT"
    ): CogoResult? {
        val dx = b.x - a.x
        val dy = b.y - a.y
        val len2 = dx * dx + dy * dy
        if (len2 < 1e-9) return null
        val t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
        val fx = a.x + t * dx
        val fy = a.y + t * dy
        val dist = hypot(p.x - fx, p.y - fy)
        return CogoResult(
            name = outName,
            x = fx,
            y = fy,
            z = a.z + t * (b.z - a.z),
            detail = "垂線長 ${"%.3f".format(dist)}m (延長率 ${(t * 100).roundToInt()}%)"
        )
    }

    /**
     * 延長オフセット計算 (A→B方向へstationDist進み、右直角にoffsetRight離隔)
     */
    fun calcExtensionOffset(
        a: SurveyPoint,
        b: SurveyPoint,
        stationDist: Double,
        offsetRight: Double,
        outName: String = "OFF-1"
    ): CogoResult? {
        val dx = b.x - a.x
        val dy = b.y - a.y
        val len = hypot(dx, dy)
        if (len < 1e-9) return null
        val az = atan2(dy, dx)
        val nx = a.x + stationDist * cos(az) - offsetRight * sin(az)
        val ny = a.y + stationDist * sin(az) + offsetRight * cos(az)
        val nz = a.z + (stationDist / len) * (b.z - a.z)
        return CogoResult(
            name = outName,
            x = nx,
            y = ny,
            z = nz,
            detail = "基線距離 ${"%.3f".format(stationDist)}m / 幅員 ${"%.3f".format(offsetRight)}m"
        )
    }

    /**
     * 座標法(靴紐公式)による面積計算 (m²)
     */
    fun calcPolygonArea(pts: List<SurveyPoint>): Double {
        if (pts.size < 3) return 0.0
        var sum = 0.0
        for (i in pts.indices) {
            val j = (i + 1) % pts.size
            sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y
        }
        return abs(sum) * 0.5
    }

    fun exportSima(jobName: String, points: List<SurveyPoint>): String {
        val sb = StringBuilder()
        sb.append("G00,01,$jobName,\r\n")
        sb.append("Z00,座標データ,${points.size},\r\n")
        sb.append("A00,\r\n")
        points.forEachIndexed { idx, pt ->
            sb.append("A01,${idx + 1},${pt.name},${"%.3f".format(pt.x)},${"%.3f".format(pt.y)},${"%.3f".format(pt.z)},\r\n")
        }
        sb.append("A99,\r\n")
        sb.append("G99,\r\n")
        return sb.toString()
    }

    /**
     * SIMA (.sim) テキストからA01座標を抽出 (6列・5列両対応)
     */
    fun parseSima(text: String): List<SurveyPoint> {
        val result = mutableListOf<SurveyPoint>()
        for (raw in text.split('\n')) {
            val line = raw.trim()
            if (!line.uppercase().startsWith("A01,")) continue
            val cols = line.split(',').map { it.trim().trim('"') }
            val stdX = cols.getOrNull(3)?.toDoubleOrNull()
            val stdY = cols.getOrNull(4)?.toDoubleOrNull()
            if (cols.size >= 5 && stdX != null && stdY != null) {
                val name = cols.getOrNull(2)?.ifEmpty { cols.getOrNull(1) } ?: "PT-${result.size + 1}"
                val z = cols.getOrNull(5)?.toDoubleOrNull() ?: 0.0
                result.add(SurveyPoint(name, stdX, stdY, z, "SIMA読込"))
            } else if (cols.size >= 4) {
                val altX = cols.getOrNull(2)?.toDoubleOrNull()
                val altY = cols.getOrNull(3)?.toDoubleOrNull()
                if (altX != null && altY != null) {
                    val name = cols.getOrNull(1)?.ifEmpty { "PT-${result.size + 1}" } ?: "PT-${result.size + 1}"
                    val z = cols.getOrNull(4)?.toDoubleOrNull() ?: 0.0
                    result.add(SurveyPoint(name, altX, altY, z, "SIMA読込"))
                }
            }
        }
        return result
    }
}
