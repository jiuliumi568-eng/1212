import React, {useMemo, useState} from 'react';
import {Check, Eye, EyeOff, Filter, Search, X} from 'lucide-react';
import {SurveyPoint} from '../types/survey';
import {
  buildPointPrefixGroups,
  extractPointPrefix,
  isSimaImportedPoint,
  matchPointPrefixStrict,
  NUMERIC_ONLY_PREFIX_KEY,
} from '../utils/pointVisibility';

interface PointVisibilityModalProps {
  points: SurveyPoint[];
  hiddenPointIds: string[];
  coordDecimals?: 3 | 4;
  initialScope?: 'all' | 'sima';
  onApply: (nextHiddenIds: string[]) => void;
  onClose: () => void;
}

export const PointVisibilityModal: React.FC<PointVisibilityModalProps> = ({
  points,
  hiddenPointIds,
  coordDecimals = 3,
  initialScope,
  onApply,
  onClose,
}) => {
  const simaCount = useMemo(
    () => points.filter((p) => isSimaImportedPoint(p)).length,
    [points]
  );

  const [scope, setScope] = useState<'all' | 'sima'>(
    initialScope ?? (simaCount > 0 ? 'sima' : 'all')
  );
  const [chipActionMode, setChipActionMode] = useState<'toggle' | 'solo'>('toggle');
  const [prefixQuery, setPrefixQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [draftHiddenIds, setDraftHiddenIds] = useState<string[]>(() => {
    const valid = new Set(points.map((p) => p.id));
    return hiddenPointIds.filter((id) => valid.has(id));
  });

  const draftHiddenSet = useMemo(() => new Set(draftHiddenIds), [draftHiddenIds]);

  const effectiveScope = scope === 'sima' && simaCount > 0 ? 'sima' : 'all';

  const scopedPoints = useMemo(
    () =>
      effectiveScope === 'sima'
        ? points.filter((p) => isSimaImportedPoint(p))
        : points,
    [effectiveScope, points]
  );

  const prefixGroups = useMemo(
    () => buildPointPrefixGroups(scopedPoints, draftHiddenSet),
    [scopedPoints, draftHiddenSet]
  );

  const prefixMatchedIds = useMemo(() => {
    const q = prefixQuery.trim();
    if (!q) return [];
    return scopedPoints
      .filter((p) => matchPointPrefixStrict(p.name, q))
      .map((p) => p.id);
  }, [prefixQuery, scopedPoints]);

  const filteredListPoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPoints.filter((p) => {
      const isHidden = draftHiddenSet.has(p.id);
      if (stateFilter === 'visible' && isHidden) return false;
      if (stateFilter === 'hidden' && !isHidden) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.note || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedPoints, draftHiddenSet, stateFilter, searchQuery]);

  const setIdsVisibility = (ids: string[], visible: boolean) => {
    const idSet = new Set(ids);
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      if (visible) {
        idSet.forEach((id) => next.delete(id));
      } else {
        idSet.forEach((id) => next.add(id));
      }
      return Array.from(next);
    });
  };

  const soloShowIdsInScope = (ids: string[]) => {
    const keepSet = new Set(ids);
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      for (const pt of scopedPoints) {
        if (keepSet.has(pt.id)) {
          next.delete(pt.id);
        } else {
          next.add(pt.id);
        }
      }
      return Array.from(next);
    });
  };

  const handlePrefixChipClick = (groupKey: string, groupIds: string[], visibleCount: number) => {
    if (chipActionMode === 'solo') {
      soloShowIdsInScope(groupIds);
      return;
    }
    const shouldShow = visibleCount < groupIds.length;
    setIdsVisibility(groupIds, shouldShow);
  };

  const togglePointId = (id: string) => {
    setDraftHiddenIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const invertFilteredList = () => {
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredListPoints) {
        if (next.has(p.id)) next.delete(p.id);
        else next.add(p.id);
      }
      return Array.from(next);
    });
  };

  const totalVisibleCount = points.length - draftHiddenSet.size;
  const scopedVisibleCount = scopedPoints.filter((p) => !draftHiddenSet.has(p.id)).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white border-b border-amber-300 px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Filter className="w-4 h-4 text-[#B45309] shrink-0" />
            <div className="min-w-0">
              <div className="font-extrabold text-sm text-slate-950 truncate">
                図面・一覧の表示点を選択
              </div>
              <div className="text-[10.5px] font-bold text-slate-600">
                接頭辞（「G」と「GT」を区別）や個別の点で表示/非表示を切り替え
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope & Summary Strip */}
        <div className="bg-slate-100 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1.5">
            {simaCount > 0 && (
              <button
                type="button"
                onClick={() => setScope('sima')}
                className={`min-h-[32px] px-2.5 rounded-lg border font-bold text-[11px] ${
                  effectiveScope === 'sima'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                SIMA取込点のみ ({simaCount}点)
              </button>
            )}
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`min-h-[32px] px-2.5 rounded-lg border font-bold text-[11px] ${
                effectiveScope === 'all'
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              すべての点 ({points.length}点)
            </button>
          </div>
          <div className="font-mono text-[11px] font-bold text-slate-700">
            対象表示: <span className="text-[#92400E]">{scopedVisibleCount}</span> / {scopedPoints.length}点
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {effectiveScope === 'sima' && points.length > simaCount && (
            <div className="px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-[11px] font-bold">
              ※ 器械点・観測点などSIMA取込以外の {points.length - simaCount}点は表示状態を維持します
            </div>
          )}

          {/* Prefix Quick Chips */}
          <div className="rounded-xl border border-amber-200 bg-[#FEFCE8] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-[#92400E]">
                接頭辞からワンタップ一括選択
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setChipActionMode('toggle')}
                  className={`min-h-[26px] px-2 rounded border text-[10.5px] font-bold ${
                    chipActionMode === 'toggle'
                      ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                      : 'bg-white border-slate-300 text-slate-600'
                  }`}
                >
                  ON/OFF切替
                </button>
                <button
                  type="button"
                  onClick={() => setChipActionMode('solo')}
                  className={`min-h-[26px] px-2 rounded border text-[10.5px] font-bold ${
                    chipActionMode === 'solo'
                      ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                      : 'bg-white border-slate-300 text-slate-600'
                  }`}
                >
                  これだけ表示
                </button>
              </div>
            </div>

            {prefixGroups.length === 0 ? (
              <div className="text-slate-500 text-[11px]">対象の点データがありません</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {prefixGroups.map((grp) => {
                  const allVisible = grp.visibleCount === grp.points.length;
                  const partialVisible = grp.visibleCount > 0 && grp.visibleCount < grp.points.length;
                  const ids = grp.points.map((p) => p.id);
                  return (
                    <button
                      key={grp.key}
                      type="button"
                      onClick={() => handlePrefixChipClick(grp.key, ids, grp.visibleCount)}
                      className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                        allVisible
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-2xs'
                          : partialVisible
                          ? 'bg-amber-100 border-amber-400 text-amber-950'
                          : 'bg-white border-slate-300 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      {allVisible ? (
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                      ) : partialVisible ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="font-mono">
                        {grp.key === NUMERIC_ONLY_PREFIX_KEY ? grp.label : `${grp.label}*`}
                      </span>
                      <span className="text-[10px] font-mono opacity-80">
                        ({grp.visibleCount}/{grp.points.length})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-200/80">
              <button
                type="button"
                onClick={() => setIdsVisibility(scopedPoints.map((p) => p.id), true)}
                className="min-h-[28px] px-2.5 rounded-md bg-white hover:bg-amber-50 border border-amber-300 text-[#92400E] text-[11px] font-bold"
              >
                対象をすべて表示
              </button>
              <button
                type="button"
                onClick={() => setIdsVisibility(scopedPoints.map((p) => p.id), false)}
                className="min-h-[28px] px-2.5 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold"
              >
                対象をすべて非表示
              </button>
            </div>
          </div>

          {/* Prefix Text Input (Strict Match) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-extrabold text-slate-800">
                接頭辞を指定して一括選択
              </span>
              <span className="text-[10.5px] font-bold text-slate-500">
                ※「G」指定時は「GT」を除外して厳密一致 (カンマ区切り可)
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-1.5">
              <input
                type="text"
                value={prefixQuery}
                onChange={(e) => setPrefixQuery(e.target.value)}
                placeholder="接頭辞を入力 (例: G または GT または G, K)"
                className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono font-bold text-xs placeholder:font-sans placeholder:font-normal placeholder:text-slate-400"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-1 rounded bg-white border border-slate-200 font-mono text-[11px] font-bold text-slate-700">
                  一致 {prefixMatchedIds.length}点
                </span>
                <button
                  type="button"
                  disabled={prefixMatchedIds.length === 0}
                  onClick={() => soloShowIdsInScope(prefixMatchedIds)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-[11px] disabled:opacity-45 whitespace-nowrap"
                >
                  一致のみ表示
                </button>
                <button
                  type="button"
                  disabled={prefixMatchedIds.length === 0}
                  onClick={() => setIdsVisibility(prefixMatchedIds, true)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] disabled:opacity-45 whitespace-nowrap"
                >
                  表示
                </button>
                <button
                  type="button"
                  disabled={prefixMatchedIds.length === 0}
                  onClick={() => setIdsVisibility(prefixMatchedIds, false)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white font-bold text-[11px] disabled:opacity-45 whitespace-nowrap"
                >
                  非表示
                </button>
              </div>
            </div>
          </div>

          {/* Individual Point Checklist */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative flex-1 min-w-[150px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="点名・コードで絞込"
                  className="w-full h-8 pl-8 pr-2 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    {id: 'all', label: 'すべて'},
                    {id: 'visible', label: '表示中'},
                    {id: 'hidden', label: '非表示'},
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStateFilter(st.id)}
                    className={`min-h-[30px] px-2 rounded-md border text-[11px] font-bold ${
                      stateFilter === st.id
                        ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <span className="font-bold text-slate-600">
                個別選択 ({filteredListPoints.length}点)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={filteredListPoints.length === 0}
                  onClick={() => setIdsVisibility(filteredListPoints.map((p) => p.id), true)}
                  className="min-h-[26px] px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 disabled:opacity-45"
                >
                  表示中を全ON
                </button>
                <button
                  type="button"
                  disabled={filteredListPoints.length === 0}
                  onClick={() => setIdsVisibility(filteredListPoints.map((p) => p.id), false)}
                  className="min-h-[26px] px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 disabled:opacity-45"
                >
                  全OFF
                </button>
                <button
                  type="button"
                  disabled={filteredListPoints.length === 0}
                  onClick={invertFilteredList}
                  className="min-h-[26px] px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 disabled:opacity-45"
                >
                  反転
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 max-h-[260px] overflow-y-auto bg-white">
              {filteredListPoints.length === 0 ? (
                <div className="p-4 text-center text-slate-500">該当する点はありません</div>
              ) : (
                filteredListPoints.map((pt) => {
                  const isVisible = !draftHiddenSet.has(pt.id);
                  const pfx = extractPointPrefix(pt.name);
                  return (
                    <label
                      key={pt.id}
                      className={`px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isVisible ? 'bg-white hover:bg-amber-50/40' : 'bg-slate-50/80 opacity-65 hover:opacity-90'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isVisible}
                          onChange={() => togglePointId(pt.id)}
                          className="w-4 h-4 accent-[#CA8A04] shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-extrabold text-xs text-slate-900">
                              {pt.name}
                            </span>
                            {pfx && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-50 border border-amber-200 font-mono text-[10px] font-bold text-[#92400E]">
                                {pfx}
                              </span>
                            )}
                            {isSimaImportedPoint(pt) && (
                              <span className="px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-800">
                                SIMA
                              </span>
                            )}
                            {pt.code && (
                              <span className="text-[10.5px] text-slate-500 truncate max-w-[120px]">
                                {pt.code}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                            X {pt.x.toFixed(coordDecimals)} · Y {pt.y.toFixed(coordDecimals)} · Z{' '}
                            {pt.z.toFixed(3)}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          isVisible
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isVisible ? '表示' : '非表示'}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs font-bold text-slate-700 font-mono">
            全体表示: <span className="text-[#92400E]">{totalVisibleCount}</span> / {points.length}点
          </div>
          <div className="flex items-center gap-1.5">
            {draftHiddenIds.length > 0 && (
              <button
                type="button"
                onClick={() => setDraftHiddenIds([])}
                className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs"
              >
                全表示に戻す
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draftHiddenIds);
                onClose();
              }}
              className="min-h-[38px] px-4 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs"
            >
              この表示を適用
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
