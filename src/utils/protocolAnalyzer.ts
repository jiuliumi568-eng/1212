import {formatDMS} from './surveyMath';

export interface ParsedLogPacket {
  id: string;
  index: number;
  direction: 'TX' | 'RX' | 'UNK';
  timestamp: string;
  channel: string;
  bytes: Uint8Array;
  hex: string;
  ascii: string;
  s5Summary?: string;
  s5CmdHex?: string;
  isKeepalive?: boolean;
}

export interface ByteDecodeResult {
  offset: number;
  u8: number;
  i16LE?: number;
  i16BE?: number;
  u16LE?: number;
  u16BE?: number;
  i32LE?: number;
  i32BE?: number;
  u32LE?: number;
  u32BE?: number;
  f32LE?: number;
  f32BE?: number;
  f64LE?: number;
  f64BE?: number;
}

export interface S5DecodedPacketInfo {
  kind: 'KEEPALIVE' | 'PRE_SESSION' | 'CMD_REQ' | 'CMD_RESP' | 'STREAM_64' | 'EVENT' | 'UNKNOWN';
  cmdHex?: string;
  title: string;
  details: string[];
  haRad?: number;
  vaRad?: number;
  haGon?: number;
  vaGon?: number;
  sdM?: number;
  measHaRad?: number;
  measVaRad?: number;
  measShotId?: number;
  measMetric?: number;
  measCompleted?: boolean;
  motorStatus?: number;
  trackingA?: number;
  trackingB?: number;
  isMoving?: boolean;
  tiltOutOfRange?: boolean;
  compensatorOk?: boolean;
  compensatorStatus?: number;
  tempC?: number;
  pressureHpa?: number;
  batteryPct?: number;
  tiltXRaw?: number;
  tiltYRaw?: number;
  seq?: number;
  instrumentMaker?: string;
  instrumentModel?: string;
  instrumentSerial?: string;
  cmdStatus?: number;
  authChallenge?: number[];
}

export const SLIP_END = 0xc0;
export const SLIP_ESC = 0xdb;
export const SLIP_ESC_END = 0xdc;
export const SLIP_ESC_ESC = 0xdd;

export const S5_GON_FULL_CIRCLE = 400_000_000; // 400 gon in 10^-6 gon units
export const S5_VEL_UNITS_PER_DEG_PER_SEC = 4294967296 / (360 * 1000); // 1 unit = 1/2^32 rev/ms
export const S5_TILT_COUNTS_PER_ARCSEC = 10_000_000 / 3240; // ~3086.42 counts/" (10^-7 gon: 1,000,000 = 0.1 gon = 324" = 5.4')

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export function bytesToAscii(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
    .join('');
}

export function slipEncode(frame: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (const b of frame) {
    if (b === SLIP_END) {
      out.push(SLIP_ESC, SLIP_ESC_END);
    } else if (b === SLIP_ESC) {
      out.push(SLIP_ESC, SLIP_ESC_ESC);
    } else {
      out.push(b);
    }
  }
  out.push(SLIP_END);
  return new Uint8Array(out);
}

export class SlipStreamDecoder {
  private buf: number[] = [];
  private escaped = false;

  public push(chunk: Uint8Array): Uint8Array[] {
    const frames: Uint8Array[] = [];
    for (const b of chunk) {
      if (b === SLIP_END) {
        if (this.buf.length > 0) {
          frames.push(new Uint8Array(this.buf));
          this.buf = [];
        }
        this.escaped = false;
      } else if (this.escaped) {
        if (b === SLIP_ESC_END) this.buf.push(SLIP_END);
        else if (b === SLIP_ESC_ESC) this.buf.push(SLIP_ESC);
        else this.buf.push(b);
        this.escaped = false;
      } else if (b === SLIP_ESC) {
        this.escaped = true;
      } else {
        this.buf.push(b);
      }
    }
    return frames;
  }

  public reset() {
    this.buf = [];
    this.escaped = false;
  }
}

export function gonUnitsToRad(units: number): number {
  const norm = ((units % S5_GON_FULL_CIRCLE) + S5_GON_FULL_CIRCLE) % S5_GON_FULL_CIRCLE;
  return (norm / S5_GON_FULL_CIRCLE) * Math.PI * 2;
}

export function radToGonUnits(rad: number): number {
  const twoPi = Math.PI * 2;
  const norm = ((rad % twoPi) + twoPi) % twoPi;
  return Math.round((norm / twoPi) * S5_GON_FULL_CIRCLE);
}

function readZeroTerminatedAscii(bytes: Uint8Array, start: number, maxLen: number): string {
  const end = Math.min(bytes.length, start + maxLen);
  let text = '';
  for (let i = start; i < end; i++) {
    if (bytes[i] === 0) break;
    if (bytes[i] >= 32 && bytes[i] <= 126) text += String.fromCharCode(bytes[i]);
  }
  return text.trim();
}

export function decodeTrimbleS5Packet(bytes: Uint8Array): S5DecodedPacketInfo | null {
  if (bytes.length === 0) return null;

  if (bytes.length === 1 && bytes[0] === 0xff) {
    return {
      kind: 'KEEPALIVE',
      cmdHex: 'FF',
      title: 'Keepalive (FF)',
      details: ['約2.5秒周期のセッション維持ハートビート'],
    };
  }

  if (bytes.length === 1 && bytes[0] === 0xfe) {
    return {
      kind: 'EVENT',
      cmdHex: 'FE',
      title: 'SLIP Abort / 不正電文応答 (0xFE)',
      details: ['未対応ASCII電文(%R1Q等)または不正フレーム検出'],
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Pre-session probe 0x0B / 0x2B
  if (bytes.length >= 12 && (bytes[0] === 0x0b || bytes[0] === 0x2b)) {
    const isTx = bytes[0] === 0x0b;
    const op = bytes[5];
    if (!isTx && bytes.length >= 20) {
      const serial = readZeroTerminatedAscii(bytes, 12, 32);
      return {
        kind: 'PRE_SESSION',
        cmdHex: '2B',
        title: `Pre-Session 機器応答 (S/N: ${serial || '-'})`,
        details: [`フレーム長: ${bytes.length}B`, `シリアル: ${serial || '-'}`],
        instrumentSerial: serial || undefined,
      };
    }
    if (isTx) {
      const ep = bytes[6];
      const opLabel =
        op === 0x09
          ? '機器探索 (09)'
          : op === 0x01
          ? `セッション開始要求 (01 · EP=${ep.toString(16).padStart(2, '0').toUpperCase()})`
          : op === 0x03
          ? `セッション解放 (03 · EP=${ep.toString(16).padStart(2, '0').toUpperCase()})`
          : op === 0x0b
          ? `リンク確立要求 (0B · EP=${ep.toString(16).padStart(2, '0').toUpperCase()})`
          : `op=0x${op.toString(16).padStart(2, '0').toUpperCase()}`;
      return {
        kind: 'PRE_SESSION',
        cmdHex: '0B',
        title: `Pre-Session ${opLabel}`,
        details: [`フレーム長: ${bytes.length}B`, `From=${bytes[3]} To=${bytes[4]} EP=${ep}`],
      };
    }
    const status = bytes[6];
    const ep = bytes[7];
    const statusLabel =
      status === 0x01
        ? 'OK (01)'
        : status === 0x02
        ? '再接続 (02)'
        : status === 0x03
        ? '占有中/CU接続中 BUSY (03)'
        : status === 0x04
        ? '切断完了 (04)'
        : `status=0x${status.toString(16).padStart(2, '0').toUpperCase()}`;
    return {
      kind: 'PRE_SESSION',
      cmdHex: '2B',
      title: `Pre-Session 応答 (${statusLabel} · EP=${ep.toString(16).padStart(2, '0').toUpperCase()})`,
      details: [`フレーム長: ${bytes.length}B`, `Op=0x${op.toString(16).padStart(2, '0').toUpperCase()} / ${statusLabel}`],
    };
  }

  // 69-byte angle & telemetry stream: 02 45 00 02 <clientId> 64 C0 <seq> ...
  if (
    bytes.length >= 69 &&
    bytes[0] === 0x02 &&
    bytes[3] === 0x02 &&
    bytes[4] >= 0x01 &&
    bytes[4] !== 0x02 &&
    bytes[5] === 0x64 &&
    bytes[6] === 0xc0
  ) {
    const seq = bytes[7];
    const measShotId = view.getUint16(9, true);
    const compStatus = bytes[12];
    const compensatorOk = compStatus === 0x02 || compStatus === 0x04;
    const tiltOutOfRange = compStatus === 0x01;
    const motorStatus = bytes[13];
    const motorFlag = bytes[14];
    const isMoving = motorFlag === 0x56;
    const trackingA = bytes[16];
    const trackingB = bytes[17];
    const batteryRaw = bytes[20];
    const batteryPct = batteryRaw <= 100 ? batteryRaw : undefined;
    const measCompleted = bytes[21] === 0x4f;
    const measHaUnits = view.getUint32(22, true);
    const measVaUnits = view.getUint32(26, true);
    const measHaRad = measHaUnits > 0 ? gonUnitsToRad(measHaUnits) : undefined;
    const measVaRad = measVaUnits > 0 ? gonUnitsToRad(measVaUnits) : undefined;
    const haUnits = view.getUint32(30, true);
    const vaUnits = view.getUint32(34, true);
    const haGon = haUnits / 1_000_000;
    const vaGon = vaUnits / 1_000_000;
    const haRad = gonUnitsToRad(haUnits);
    const vaRad = gonUnitsToRad(vaUnits);
    const tiltXRaw = view.getInt32(46, true);
    const tiltYRaw = view.getInt32(50, true);
    const tiltXSec = tiltXRaw / S5_TILT_COUNTS_PER_ARCSEC;
    const tiltYSec = tiltYRaw / S5_TILT_COUNTS_PER_ARCSEC;
    const sdRaw = view.getUint32(54, true);
    const sdM = sdRaw > 0 && sdRaw < 200_000_000 ? sdRaw / 100_000 : undefined;
    const measMetric = view.getUint32(58, true);
    const tempRaw = view.getInt16(62, true);
    const pressRaw = view.getUint16(64, true);
    const tempC = tempRaw !== 0 && Math.abs(tempRaw) < 1000 ? tempRaw / 10 : undefined;
    const pressureHpa = pressRaw > 5000 && pressRaw < 15000 ? pressRaw / 10 : undefined;

    const compLabel =
      compStatus === 0x02
        ? '整準OK・追跡中 (02)'
        : compStatus === 0x04
        ? '補償器待機・整準OK (04)'
        : compStatus === 0x01
        ? 'チルト範囲外 (01)'
        : `状態 (${compStatus.toString(16).padStart(2, '0')})`;

    const details = [
      `Seq: #${seq} / 状態: ${isMoving ? `旋回中 (${motorStatus.toString(16).padStart(2, '0')} 56)` : `停止 (${motorStatus.toString(16).padStart(2, '0')} ${motorFlag.toString(16).padStart(2, '0')})`} / 補償器: ${compLabel}`,
      `HA: ${formatDMS(haRad)} (${haGon.toFixed(5)} gon)`,
      `VA: ${formatDMS(vaRad)} (${vaGon.toFixed(5)} gon)`,
      `チルト: X=${tiltXSec >= 0 ? '+' : ''}${tiltXSec.toFixed(1)}″, Y=${tiltYSec >= 0 ? '+' : ''}${tiltYSec.toFixed(1)}″ (raw X=${tiltXRaw}, Y=${tiltYRaw})`,
    ];
    if (batteryPct !== undefined) {
      details.push(`バッテリー: ${batteryPct}%`);
    }
    if (sdM !== undefined) {
      details.push(
        `斜距離SD: ${sdM.toFixed(5)} m (ShotID=0x${measShotId.toString(16).padStart(4, '0')}${measCompleted ? ' · 完了パルス 4F' : ''})`
      );
    }
    if (tempC !== undefined || pressureHpa !== undefined) {
      details.push(
        `気象値: ${tempC !== undefined ? `${tempC.toFixed(1)}°C` : '-'} / ${
          pressureHpa !== undefined ? `${pressureHpa.toFixed(1)}hPa` : '-'
        }`
      );
    }

    return {
      kind: 'STREAM_64',
      cmdHex: '64',
      title: `角度ストリーム 0x64 (#${seq} ${isMoving ? '旋回中' : '停止'}${batteryPct !== undefined ? ` · Bat ${batteryPct}%` : ''}${sdM !== undefined ? ` · SD ${sdM.toFixed(3)}m` : ''}${tiltOutOfRange ? ' · 要整準' : ''})`,
      details,
      haRad,
      vaRad,
      haGon,
      vaGon,
      sdM,
      measHaRad,
      measVaRad,
      measShotId,
      measMetric,
      measCompleted,
      motorStatus,
      trackingA,
      trackingB,
      isMoving,
      tiltOutOfRange,
      compensatorOk,
      compensatorStatus: compStatus,
      tempC,
      pressureHpa,
      batteryPct,
      tiltXRaw,
      tiltYRaw,
      seq,
    };
  }

  // Standard S5 command/response/event: [type] [lenLE:u16] [src] [dst] [cmd] [dirFlag] ...
  if (bytes.length >= 7 && (bytes[0] === 0x13 || bytes[0] === 0x12 || bytes[0] === 0x02)) {
    const cmd = bytes[5];
    const cmdHex = cmd.toString(16).padStart(2, '0').toUpperCase();
    const dirFlag = bytes[6];

    // TX request (0x40)
    if (bytes[4] === 0x02 && dirFlag === 0x40) {
      if (cmd === 0x69) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `単発測距 EDM 0x69 (mode=${bytes.length >= 8 ? bytes[7] : 2})`,
          details: ['EDM 測距トリガコマンド (結果は 0x64 offset 54 に格納)'],
        };
      }
      if (cmd === 0x6e && bytes.length >= 20) {
        const haTarget100 = view.getUint32(8, true);
        const vaTarget100 = view.getUint32(12, true);
        const haTargetRad = gonUnitsToRad(haTarget100 * 100);
        const vaTargetRad = gonUnitsToRad(vaTarget100 * 100);
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `指定角自動旋回 0x6E (HA=${formatDMS(haTargetRad)}, VA=${formatDMS(vaTargetRad)})`,
          details: [
            `目標HA=${(haTarget100 / 10000).toFixed(4)} gon`,
            `目標VA=${(vaTarget100 / 10000).toFixed(4)} gon`,
            `Flags/Tail=${bytesToHex(bytes.slice(16, 20))}`,
          ],
          haRad: haTargetRad,
          vaRad: vaTargetRad,
        };
      }
      if (cmd === 0x98) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: 'プリズム探索準備 0x98',
          details: ['サーチ前準備コマンド'],
        };
      }
      if (cmd === 0x6b) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `プリズムサーチ開始 0x6B (${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '-'})`,
          details: [`Payload: ${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '-'}`],
        };
      }
      if (cmd === 0x78) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `EDM条件設定 0x78 (${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '-'})`,
          details: [`Payload: ${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '-'}`],
        };
      }
      if (cmd === 0x6d) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `器械補正パラメータ 0x6D (${bytes.length}B)`,
          details: [`Payload: ${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '-'}`],
        };
      }
      if (cmd === 0x73 && bytes.length >= 19) {
        const vHa = view.getInt32(7, true);
        const vVa = view.getInt32(11, true);
        const haDegS = vHa / S5_VEL_UNITS_PER_DEG_PER_SEC;
        const vaDegS = vVa / S5_VEL_UNITS_PER_DEG_PER_SEC;
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `連続旋回 0x73 (HA ${haDegS >= 0 ? '+' : ''}${haDegS.toFixed(2)}°/s, VA ${vaDegS >= 0 ? '+' : ''}${vaDegS.toFixed(2)}°/s)`,
          details: [
            `vHA=${vHa} (${haDegS.toFixed(3)} °/s)`,
            `vVA=${vVa} (${vaDegS.toFixed(3)} °/s)`,
            `Tail: ${bytesToHex(bytes.slice(15, 19))}`,
          ],
        };
      }
      if (cmd === 0x5b) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: 'サーボ停止 0x5B',
          details: ['旋回/サーチ停止コマンド'],
        };
      }
      if (cmd === 0xbf && bytes.length >= 11) {
        const yr = view.getUint16(7, true);
        const mo = bytes[9];
        const dy = bytes[10];
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `日付同期 0xBF (${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')})`,
          details: [`設定日付: ${yr}年${mo}月${dy}日`],
        };
      }
      if (cmd === 0x68 && bytes.length >= 8) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `角度・センサー出力開始 0x68 (${bytes[7]}Hz)`,
          details: [`配信レート設定: ${bytes[7]} Hz`],
        };
      }
      if (cmd === 0x99 && bytes.length >= 11) {
        const modeDesc =
          bytes[7] === 0x02 && bytes[9] === 0x02
            ? 'Autolock/プリズム'
            : bytes[7] === 0x01 && bytes[9] === 0x01
            ? 'ノンプリ/DR設定'
            : bytes[7] === 0x01 && bytes[9] === 0x02
            ? '手動/非追尾'
            : 'カスタム';
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: `追尾・ターゲットモード 0x99 (${modeDesc})`,
          details: [`Payload: ${bytesToHex(bytes.slice(7))}`],
        };
      }
      if (cmd === 0xad) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: '機種・シリアル照会 0xAD',
          details: ['機器情報の要求'],
        };
      }
      if (cmd === 0xab) {
        return {
          kind: 'CMD_REQ',
          cmdHex,
          title: '機能・ステータス照会 0xAB',
          details: ['機能一覧の要求'],
        };
      }

      const initLabels: Record<number, string> = {
        0xa0: '認証チャレンジ要求 0xA0',
        0xa1: '認証レスポンス送信 0xA1',
        0xa2: '機器構成取得 0xA2',
        0xe4: '動作モード設定 0xE4',
        0xae: '機器能力照会 0xAE',
        0x9f: '補償器・センサー照会 0x9F',
        0xbd: 'システム状態照会 0xBD',
        0x87: 'EDM待機状態設定 0x87',
        0x97: '機器状態・ターゲット制御 0x97',
      };

      return {
        kind: 'CMD_REQ',
        cmdHex,
        title: initLabels[cmd] ?? `コマンド送信 0x${cmdHex}`,
        details: [`Payload: ${bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '(なし)'}`],
      };
    }

    // RX response (0x80)
    if (bytes[3] === 0x02 && dirFlag === 0x80) {
      const status = bytes.length >= 8 ? bytes[7] : 0;
      if (cmd === 0xad && bytes.length >= 130) {
        const maker = readZeroTerminatedAscii(bytes, 18, 30);
        const model = readZeroTerminatedAscii(bytes, 48, 30);
        const serial = readZeroTerminatedAscii(bytes, 78, 30);
        return {
          kind: 'CMD_RESP',
          cmdHex,
          title: `機種情報応答 0xAD (${maker} ${model} #${serial})`,
          details: [`メーカー: ${maker}`, `モデル: ${model}`, `シリアル: ${serial}`],
          instrumentMaker: maker || undefined,
          instrumentModel: model || undefined,
          instrumentSerial: serial || undefined,
          cmdStatus: status,
        };
      }
      const authChallenge =
        cmd === 0xa0 && status === 0x00 && bytes.length >= 12
          ? Array.from(bytes.slice(8, 12))
          : undefined;
      const statusSuffix =
        status === 0x00
          ? authChallenge
            ? `OK 0x00 · Challenge=${authChallenge
                .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
                .join('')}`
            : 'OK 0x00'
          : status === 0x58
          ? '0x58 · 未認証拒否 (0xA1認証失敗)'
          : status === 0x62
          ? '0x62 · セッションBUSY/待機不足'
          : status === 0x63
          ? '0x63 · 認証チャレンジ不一致'
          : `0x${status.toString(16).padStart(2, '0').toUpperCase()}`;
      return {
        kind: 'CMD_RESP',
        cmdHex,
        title: `応答 0x${cmdHex} (${statusSuffix})`,
        details: [`Payload: ${bytes.length > 8 ? bytesToHex(bytes.slice(8)) : '(OK)'}`],
        cmdStatus: status,
        authChallenge,
      };
    }

    // RX event (0xC0)
    if (bytes[3] === 0x02 && bytes[4] >= 0x01 && bytes[4] !== 0x02 && dirFlag === 0xc0) {
      const payloadHex = bytes.length > 7 ? bytesToHex(bytes.slice(7)) : '';
      if (cmd === 0x62) {
        const rawText = bytesToAscii(bytes.slice(7));
        const batMatch = rawText.match(/Bat(\d+)/);
        const tmpMatch = rawText.match(/Tmp(-?\d+)/);
        const batteryPct = batMatch ? Math.min(100, Math.max(0, parseInt(batMatch[1], 10))) : undefined;
        const tempC = tmpMatch ? parseInt(tmpMatch[1], 10) / 10 : undefined;
        const diagTitle =
          batteryPct !== undefined || tempC !== undefined
            ? `機器内部テレメトリ 0x62 (${batteryPct !== undefined ? `Bat ${batteryPct}%` : ''}${
                batteryPct !== undefined && tempC !== undefined ? ' · ' : ''
              }${tempC !== undefined ? `${tempC.toFixed(1)}°C` : ''})`
            : '機器内部ログ 0x62';
        return {
          kind: 'EVENT',
          cmdHex,
          title: diagTitle,
          details: [`ASCII: ${rawText.replace(/\.+/g, ' ').trim()}`],
          batteryPct,
          tempC,
        };
      }
      if (cmd === 0x8c) {
        return {
          kind: 'EVENT',
          cmdHex,
          title: `チルト/補償器警告イベント 0x8C (${payloadHex || '-'})`,
          details: [
            `Payload: ${payloadHex || '(なし)'}`,
            '本体整準（チルト補償範囲）またはセンサー状態の変化を検出しました',
          ],
          tiltOutOfRange: true,
        };
      }
      if (cmd === 0xc0) {
        return {
          kind: 'EVENT',
          cmdHex,
          title: `機器ステータス通知 0xC0 (${payloadHex || '00'})`,
          details: [`Payload: ${payloadHex || '00'}`],
        };
      }
      return {
        kind: 'EVENT',
        cmdHex,
        title: `通知イベント 0x${cmdHex}`,
        details: [`Payload: ${payloadHex || '(なし)'}`],
      };
    }
  }

  return null;
}

export function parseHexString(input: string): Uint8Array {
  const cleaned = input
    .replace(/0x/gi, '')
    .replace(/[^0-9a-fA-F]/g, ' ')
    .trim();
  if (!cleaned) return new Uint8Array(0);
  const tokens = cleaned.split(/\s+/);
  const out: number[] = [];
  for (const tok of tokens) {
    if (tok.length <= 2) {
      const val = parseInt(tok, 16);
      if (!Number.isNaN(val)) out.push(val);
    } else {
      for (let i = 0; i < tok.length; i += 2) {
        const sub = tok.slice(i, i + 2);
        if (sub.length === 2) {
          const val = parseInt(sub, 16);
          if (!Number.isNaN(val)) out.push(val);
        }
      }
    }
  }
  return new Uint8Array(out);
}

function formatBtTimestamp(tsHigh: number, tsLow: number): string {
  const totalSec = Math.floor((tsHigh * 4294967296 + tsLow) / 1_000_000) % 86400;
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Parses Android btsnoop_hci.log (RFC 1761) binary file, extracts RFCOMM / ACL data packets,
 * and reassembles SLIP frames per direction (TX / RX) when SLIP delimiters (0xC0) are present.
 */
export function parseBtSnoopLog(buffer: ArrayBuffer): {
  packets: ParsedLogPacket[];
  datalink: number;
  rawChunkCount: number;
  slipReassembled: boolean;
  instrumentLabel?: string;
  error?: string;
} {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 16) {
    return {
      packets: [],
      datalink: 0,
      rawChunkCount: 0,
      slipReassembled: false,
      error: 'ファイルサイズが小さすぎます (16バイト未満)',
    };
  }

  const magic = bytesToAscii(bytes.slice(0, 8));
  if (!magic.startsWith('btsnoop')) {
    return {
      packets: [],
      datalink: 0,
      rawChunkCount: 0,
      slipReassembled: false,
      error: 'btsnoop_hci.log 形式ではありません（先頭ヘッダが btsnoop ではありません）',
    };
  }

  const datalink = view.getUint32(12, false);
  const rawChunks: Array<{
    direction: 'TX' | 'RX';
    timestamp: string;
    channel: string;
    payload: Uint8Array;
  }> = [];

  let offset = 16;

  while (offset + 24 <= bytes.length) {
    const inclLen = view.getUint32(offset + 4, false);
    const flags = view.getUint32(offset + 8, false);
    const tsHigh = view.getUint32(offset + 16, false);
    const tsLow = view.getUint32(offset + 20, false);
    const dataStart = offset + 24;
    const dataEnd = dataStart + inclLen;
    if (dataEnd > bytes.length) break;

    const direction: 'TX' | 'RX' = (flags & 0x01) === 0 ? 'TX' : 'RX';
    const isCommandOrEvent = (flags & 0x02) !== 0;
    const raw = bytes.slice(dataStart, dataEnd);

    let payload: Uint8Array | null = null;
    let channel = 'ACL';

    if (datalink === 1002 && raw.length > 5 && raw[0] === 0x02) {
      if (raw.length >= 9) {
        const l2capLen = raw[5] | (raw[6] << 8);
        const cid = raw[7] | (raw[8] << 8);
        if (cid >= 0x0040 && raw.length >= 9 + Math.min(l2capLen, 3)) {
          const rfcomm = raw.slice(9);
          if (rfcomm.length >= 4) {
            const addr = rfcomm[0];
            const dlci = addr >> 2;
            const ctrl = rfcomm[1];
            const isUIH = (ctrl & 0xef) === 0xef;
            if (isUIH && dlci > 0) {
              const hasExtendedLen = (rfcomm[2] & 0x01) === 0;
              let headerLen = hasExtendedLen ? 4 : 3;
              const infoLen = hasExtendedLen
                ? (rfcomm[2] >> 1) | (rfcomm[3] << 7)
                : rfcomm[2] >> 1;
              const pfBit = (ctrl & 0x10) !== 0;
              if (pfBit && rfcomm.length > headerLen) {
                headerLen += 1;
              }
              const bodyEnd = Math.min(rfcomm.length, headerLen + infoLen);
              const body = rfcomm.slice(headerLen, bodyEnd);
              if (body.length > 0) {
                payload = body;
                channel = `RFCOMM DLCI:${dlci}`;
              }
            }
          }
        }
      }
    } else if (!isCommandOrEvent && raw.length > 0) {
      payload = raw;
    }

    if (payload && payload.length > 0) {
      rawChunks.push({
        direction,
        timestamp: formatBtTimestamp(tsHigh, tsLow),
        channel,
        payload,
      });
    }

    offset = dataEnd;
  }

  // Detect SLIP framing (0xC0 delimiter)
  const hasSlipDelimiter = rawChunks.some((c) => c.payload.includes(SLIP_END));
  const packets: ParsedLogPacket[] = [];
  let instrumentLabel: string | undefined;

  if (hasSlipDelimiter) {
    const decoders = {
      TX: new SlipStreamDecoder(),
      RX: new SlipStreamDecoder(),
    };
    const pendingTimestamp: Record<'TX' | 'RX', string | null> = {TX: null, RX: null};
    let idx = 0;

    for (const chunk of rawChunks) {
      const dec = decoders[chunk.direction];
      if (!pendingTimestamp[chunk.direction]) {
        pendingTimestamp[chunk.direction] = chunk.timestamp;
      }
      // Also preserve plain ASCII commands (e.g. %R1Q) sent outside SLIP delimiters
      if (!chunk.payload.includes(SLIP_END) && !chunk.payload.includes(SLIP_ESC)) {
        const ascii = bytesToAscii(chunk.payload).trim();
        if (ascii.startsWith('%R1Q') || ascii.startsWith('%R1P')) {
          idx += 1;
          packets.push({
            id: `bt_${idx}`,
            index: idx,
            direction: chunk.direction,
            timestamp: chunk.timestamp,
            channel: `${chunk.channel} · ASCII`,
            bytes: chunk.payload,
            hex: bytesToHex(chunk.payload),
            ascii,
            s5Summary: `非SLIP ASCII (${ascii})`,
            s5CmdHex: 'ASC',
          });
          dec.reset();
          pendingTimestamp[chunk.direction] = null;
          continue;
        }
      }
      const frames = dec.push(chunk.payload);
      for (const frame of frames) {
        idx += 1;
        const s5 = decodeTrimbleS5Packet(frame);
        if (s5?.cmdHex === 'AD' && s5.kind === 'CMD_RESP' && s5.details.length >= 3) {
          instrumentLabel = `${s5.details[0].replace('メーカー: ', '')} ${s5.details[1].replace('モデル: ', '')} (${s5.details[2].replace('シリアル: ', 'S/N ')})`;
        } else if (!instrumentLabel && s5?.cmdHex === '2B') {
          instrumentLabel = s5.title.replace('Pre-Session 機器応答 ', '');
        }
        packets.push({
          id: `bt_${idx}`,
          index: idx,
          direction: chunk.direction,
          timestamp: pendingTimestamp[chunk.direction] ?? chunk.timestamp,
          channel: `${chunk.channel} · SLIP`,
          bytes: frame,
          hex: bytesToHex(frame),
          ascii: bytesToAscii(frame),
          s5Summary: s5?.title,
          s5CmdHex: s5?.cmdHex,
          isKeepalive: s5?.kind === 'KEEPALIVE',
        });
        pendingTimestamp[chunk.direction] = chunk.timestamp;
      }
    }
  } else {
    rawChunks.forEach((chunk, i) => {
      const s5 = decodeTrimbleS5Packet(chunk.payload);
      packets.push({
        id: `bt_${i + 1}`,
        index: i + 1,
        direction: chunk.direction,
        timestamp: chunk.timestamp,
        channel: chunk.channel,
        bytes: chunk.payload,
        hex: bytesToHex(chunk.payload),
        ascii: bytesToAscii(chunk.payload),
        s5Summary: s5?.title,
        s5CmdHex: s5?.cmdHex,
        isKeepalive: s5?.kind === 'KEEPALIVE',
      });
    });
  }

  return {
    packets,
    datalink,
    rawChunkCount: rawChunks.length,
    slipReassembled: hasSlipDelimiter,
    instrumentLabel,
  };
}

/**
 * Parses pasted text logs (e.g. "TX: 10 02 ...", Wireshark hex dump, or ASCII lines)
 */
export function parseTextLog(text: string): ParsedLogPacket[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const packets: ParsedLogPacket[] = [];

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    let direction: 'TX' | 'RX' | 'UNK' = 'UNK';
    if (/\b(TX|OUT|SEND|->|SENT)\b/i.test(line)) direction = 'TX';
    else if (/\b(RX|IN|RECV|<-|RCVD)\b/i.test(line)) direction = 'RX';

    const afterPrefix = line.replace(/^.*?(\[?(TX|RX|OUT|IN)\]?[:\s]+)/i, '');
    const hexCandidate = afterPrefix.trim();
    const isHexLine = /^([0-9a-fA-F]{2}[\s,:-]*){2,}$/.test(hexCandidate);

    const bytes = isHexLine
      ? parseHexString(hexCandidate)
      : new TextEncoder().encode(afterPrefix);

    if (bytes.length > 0) {
      const s5 = decodeTrimbleS5Packet(bytes);
      packets.push({
        id: `txt_${idx + 1}`,
        index: idx + 1,
        direction,
        timestamp: `#${idx + 1}`,
        channel: isHexLine ? 'HEX' : 'ASCII',
        bytes,
        hex: bytesToHex(bytes),
        ascii: bytesToAscii(bytes),
        s5Summary: s5?.title,
        s5CmdHex: s5?.cmdHex,
        isKeepalive: s5?.kind === 'KEEPALIVE',
      });
    }
  });

  return packets;
}

export function decodeAtOffset(bytes: Uint8Array, offset: number): ByteDecodeResult | null {
  if (offset < 0 || offset >= bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rem = bytes.length - offset;

  const res: ByteDecodeResult = {
    offset,
    u8: view.getUint8(offset),
  };
  if (rem >= 2) {
    res.i16LE = view.getInt16(offset, true);
    res.i16BE = view.getInt16(offset, false);
    res.u16LE = view.getUint16(offset, true);
    res.u16BE = view.getUint16(offset, false);
  }
  if (rem >= 4) {
    res.i32LE = view.getInt32(offset, true);
    res.i32BE = view.getInt32(offset, false);
    res.u32LE = view.getUint32(offset, true);
    res.u32BE = view.getUint32(offset, false);
    res.f32LE = view.getFloat32(offset, true);
    res.f32BE = view.getFloat32(offset, false);
  }
  if (rem >= 8) {
    res.f64LE = view.getFloat64(offset, true);
    res.f64BE = view.getFloat64(offset, false);
  }
  return res;
}

export function formatAngleInterpretations(val: number | undefined): string {
  if (val === undefined || !Number.isFinite(val)) return '-';
  if (Math.abs(val) <= Math.PI * 2 + 0.01) {
    return `${val.toFixed(6)} rad (${formatDMS(val)})`;
  }
  if (Math.abs(val) <= 360.01) {
    return `${val.toFixed(5)}° (${formatDMS((val * Math.PI) / 180)})`;
  }
  return `${val.toFixed(4)}`;
}

export function formatGonAngleInterpretation(u32Val: number | undefined): string {
  if (u32Val === undefined || u32Val > S5_GON_FULL_CIRCLE) return '-';
  const gon = u32Val / 1_000_000;
  const rad = gonUnitsToRad(u32Val);
  return `${gon.toFixed(6)} gon (${formatDMS(rad)})`;
}

export function calcChecksums(bytes: Uint8Array): {xor8: string; sum8: string; crc16Modbus: string} {
  let xor = 0;
  let sum = 0;
  let crc = 0xffff;
  for (const b of bytes) {
    xor ^= b;
    sum = (sum + b) & 0xff;
    crc ^= b;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return {
    xor8: xor.toString(16).padStart(2, '0').toUpperCase(),
    sum8: sum.toString(16).padStart(2, '0').toUpperCase(),
    crc16Modbus: crc.toString(16).padStart(4, '0').toUpperCase(),
  };
}
