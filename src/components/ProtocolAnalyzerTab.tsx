import React, {useMemo, useRef, useState} from 'react';
import {Check, Copy, FileSearch, Play, Upload} from 'lucide-react';
import {
  calcChecksums,
  decodeAtOffset,
  decodeTrimbleS5Packet,
  formatAngleInterpretations,
  formatGonAngleInterpretation,
  parseBtSnoopLog,
  ParsedLogPacket,
  parseTextLog,
} from '../utils/protocolAnalyzer';

type PacketFilter = 'all' | 'commands' | 'slew' | 'stream';

const SAMPLE_S5_LOG_URL = '/assets/aistudio/btsnoop_hci_6a3eab1f.log';

export const ProtocolAnalyzerTab: React.FC = () => {
  const [packets, setPackets] = useState<ParsedLogPacket[]>([]);
  const [rawText, setRawText] = useState('');
  const [selectedPacketId, setSelectedPacketId] = useState<string | null>(null);
  const [selectedOffset, setSelectedOffset] = useState<number>(30);
  const [filter, setFilter] = useState<PacketFilter>('commands');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredPackets = useMemo(() => {
    if (filter === 'all') return packets;
    if (filter === 'commands') {
      return packets.filter((p) => !p.isKeepalive && p.s5CmdHex !== '64');
    }
    if (filter === 'slew') {
      return packets.filter((p) =>
        p.s5CmdHex === '73' ||
        p.s5CmdHex === '5B' ||
        p.s5CmdHex === '69' ||
        p.s5CmdHex === '6E' ||
        p.s5CmdHex === '6B' ||
        p.s5CmdHex === '98' ||
        p.s5CmdHex === '99'
      );
    }
    return packets.filter((p) => p.s5CmdHex === '64');
  }, [packets, filter]);

  const selectedPacket =
    filteredPackets.find((p) => p.id === selectedPacketId) ??
    packets.find((p) => p.id === selectedPacketId) ??
    filteredPackets[0] ??
    packets[0] ??
    null;

  const s5Decoded = useMemo(() => {
    if (!selectedPacket) return null;
    return decodeTrimbleS5Packet(selectedPacket.bytes);
  }, [selectedPacket]);

  const decoded = useMemo(() => {
    if (!selectedPacket) return null;
    const safeOffset = Math.min(selectedOffset, Math.max(0, selectedPacket.bytes.length - 1));
    return decodeAtOffset(selectedPacket.bytes, safeOffset);
  }, [selectedPacket, selectedOffset]);

  const checksums = useMemo(() => {
    if (!selectedPacket) return null;
    return calcChecksums(selectedPacket.bytes);
  }, [selectedPacket]);

  const loadArrayBuffer = (buf: ArrayBuffer, name: string) => {
    const header = new TextDecoder('ascii', {fatal: false}).decode(buf.slice(0, 7));
    if (header === 'btsnoop') {
      const res = parseBtSnoopLog(buf);
      if (res.error) {
        setStatusMsg(res.error);
      } else {
        setPackets(res.packets);
        const firstCmd = res.packets.find((p) => !p.isKeepalive && p.s5CmdHex !== '64');
        setSelectedPacketId((firstCmd ?? res.packets[0])?.id ?? null);
        setSelectedOffset(0);
        const slipNote = res.slipReassembled ? '（SLIP復元済み）' : '';
        const instNote = res.instrumentLabel ? ` · 検出機器: ${res.instrumentLabel}` : '';
        setStatusMsg(
          `${name} から ${res.packets.length} フレーム${slipNote}を抽出しました${instNote}`
        );
      }
    } else {
      const text = new TextDecoder('utf-8', {fatal: false}).decode(buf);
      setRawText(text);
      const parsed = parseTextLog(text);
      setPackets(parsed);
      setSelectedPacketId(parsed[0]?.id ?? null);
      setSelectedOffset(0);
      setStatusMsg(`${name} から ${parsed.length} 行を解析しました`);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    loadArrayBuffer(buf, file.name);
    e.target.value = '';
  };

  const handleLoadCapturedSample = async () => {
    try {
      setStatusMsg('実機キャプチャログを読込中...');
      const res = await fetch(SAMPLE_S5_LOG_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      loadArrayBuffer(buf, 'btsnoop_hci_2026-12-08_S5.log');
    } catch (err) {
      setStatusMsg(`サンプル読込エラー: ${(err as Error).message}`);
    }
  };

  const handleParseText = () => {
    const parsed = parseTextLog(rawText);
    setPackets(parsed);
    setSelectedPacketId(parsed[0]?.id ?? null);
    setSelectedOffset(0);
    setStatusMsg(`${parsed.length} パケットを解析しました`);
  };

  const handleCopyForAnalysis = async () => {
    const summary = filteredPackets
      .slice(0, 120)
      .map(
        (p) =>
          `${p.timestamp} [${p.direction}] (${p.bytes.length}B) ${p.s5Summary ? `{${p.s5Summary}} ` : ''}${p.hex}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      {/* Capture Workflow Guide */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
        <div className="font-bold text-slate-800">
          Trimble S5 SLIP / btsnoop_hci.log 自動デコーダ
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          SLIP境界 (<span className="font-mono">0xC0 / 0xDB DC / 0xDB DD</span>) を自動復元し、
          <span className="font-mono">0x69</span> 単発測距・
          <span className="font-mono">0x6E</span> 指定角旋回・
          <span className="font-mono">0x6B/0x98</span> サーチ・
          <span className="font-mono">0x73/0x5B</span> 連続旋回・
          <span className="font-mono">0x64</span> 角度/SDストリームを自動解読します。
        </p>
      </div>

      {/* Upload & Quick Sample Test */}
      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFileUpload}
        className="hidden"
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[44px] px-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
        >
          <Upload className="w-4 h-4" />
          <span>btsnoop / ログ読込</span>
        </button>

        <button
          type="button"
          onClick={handleLoadCapturedSample}
          className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Play className="w-4 h-4" />
          <span>実機S5ログでテスト</span>
        </button>

        <button
          type="button"
          onClick={handleCopyForAnalysis}
          disabled={filteredPackets.length === 0}
          className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white disabled:opacity-40 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5"
        >
          {copiedSummary ? (
            <Check className="w-4 h-4 text-emerald-600" />
          ) : (
            <Copy className="w-4 h-4" />
          )}
          <span>{copiedSummary ? 'コピー完了' : '解析用テキストコピー'}</span>
        </button>
      </div>

      <div className="space-y-1.5">
        <textarea
          rows={2}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Hexダンプを貼り付けて手動解析 (例: TX: 13 13 00 01 02 73 40 10 B6 FD FF 00 00 00 00 02 08 00 00)"
          className="w-full p-2.5 rounded-xl border border-slate-300 bg-white font-mono text-[11px] text-slate-900"
        />
        <button
          type="button"
          onClick={handleParseText}
          disabled={!rawText.trim()}
          className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-slate-100 disabled:opacity-40 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5"
        >
          <FileSearch className="w-3.5 h-3.5" />
          <span>貼り付けたログを解析</span>
        </button>
      </div>

      {statusMsg && (
        <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-[11px] font-medium text-amber-950">
          {statusMsg}
        </div>
      )}

      {/* Filter Tabs */}
      {packets.length > 0 && (
        <div className="grid grid-cols-4 gap-1 text-[11px] font-bold">
          {(
            [
              {id: 'commands', label: 'コマンド・応答'},
              {id: 'slew', label: '測距/旋回/探索'},
              {id: 'stream', label: '角度/SD (64)'},
              {id: 'all', label: `全件 (${packets.length})`},
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id);
                if (f.id === 'stream') setSelectedOffset(30);
                else setSelectedOffset(0);
              }}
              className={`min-h-[34px] px-1.5 rounded-lg border transition-colors ${
                filter === f.id
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* Packet List */}
      {filteredPackets.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-950 text-slate-200 overflow-hidden">
          <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>表示パケット ({filteredPackets.length}件) · タップして詳細デコード</span>
            <span>SLIP</span>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/80">
            {filteredPackets.map((p) => {
              const isSel = selectedPacket?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPacketId(p.id);
                    setSelectedOffset(p.s5CmdHex === '64' ? 30 : 0);
                  }}
                  className={`w-full text-left px-2.5 py-2 font-mono text-[11px] flex flex-col gap-0.5 transition-colors ${
                    isSel ? 'bg-amber-500/25' : 'hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-2 w-full">
                    <span className="text-slate-500 shrink-0">{p.timestamp}</span>
                    <span
                      className={`shrink-0 font-bold ${
                        p.direction === 'TX'
                          ? 'text-sky-400'
                          : p.direction === 'RX'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {p.direction}
                    </span>
                    <span className="text-slate-400 shrink-0">{p.bytes.length}B</span>
                    {p.s5Summary && (
                      <span className="text-amber-300 font-sans font-bold truncate">
                        {p.s5Summary}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-slate-300 w-full">{p.hex}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* S5 Automatic Decode Summary */}
      {s5Decoded && (
        <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 space-y-1 text-xs">
          <div className="font-bold text-emerald-900">{s5Decoded.title}</div>
          <div className="font-mono text-[11px] text-emerald-800 space-y-0.5">
            {s5Decoded.details.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        </div>
      )}

      {/* Byte Offset Inspector */}
      {selectedPacket && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              バイト位置デコーダ (Offset {selectedOffset} / {selectedPacket.bytes.length}B)
            </span>
            {checksums && (
              <span className="font-mono text-[11px] text-slate-500">
                XOR:{checksums.xor8} SUM:{checksums.sum8} CRC16:{checksums.crc16Modbus}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            {Array.from(selectedPacket.bytes).map((b, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSelectedOffset(i)}
                className={`px-1.5 py-1 rounded font-mono text-[11px] border transition-colors ${
                  i === selectedOffset
                    ? 'bg-amber-600 text-white border-amber-600 font-bold'
                    : i > selectedOffset && i < selectedOffset + 4
                    ? 'bg-amber-100 text-amber-950 border-amber-300'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
                title={`Offset ${i}`}
              >
                {b.toString(16).padStart(2, '0').toUpperCase()}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-mono text-slate-500 break-all">
            ASCII: {selectedPacket.ascii}
          </div>

          {decoded && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
              <div className="p-2 rounded-lg bg-white border border-slate-200 sm:col-span-2">
                <div className="text-slate-400">Trimble S5 10⁻⁶ gon (UInt32 LE)</div>
                <div className="text-slate-900 font-bold">
                  {formatGonAngleInterpretation(decoded.u32LE)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <div className="text-slate-400">Float32 LE / BE</div>
                <div className="text-slate-900">
                  LE: {formatAngleInterpretations(decoded.f32LE)}
                </div>
                <div className="text-slate-700">
                  BE: {formatAngleInterpretations(decoded.f32BE)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <div className="text-slate-400">Float64 LE / BE</div>
                <div className="text-slate-900">
                  LE: {formatAngleInterpretations(decoded.f64LE)}
                </div>
                <div className="text-slate-700">
                  BE: {formatAngleInterpretations(decoded.f64BE)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200 sm:col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                <span>UInt16 LE/BE: {decoded.u16LE ?? '-'} / {decoded.u16BE ?? '-'}</span>
                <span>Int32 LE/BE: {decoded.i32LE ?? '-'} / {decoded.i32BE ?? '-'}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
