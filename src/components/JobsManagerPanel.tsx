import React, {useState} from 'react';
import {CheckCircle2, Plus, Trash2} from 'lucide-react';
import {SurveyJob} from '../types/survey';
import {JAPAN_JGD_ZONES} from '../utils/surveyMath';
import {calcPlaneRectScaleFactor} from '../utils/japanGeo';
import {IconFolderAdd, IconStationSetupIllust} from './SokurimoIcons';

interface JobsManagerPanelProps {
  jobs: SurveyJob[];
  activeJobId: string;
  onSelectJob: (jobId: string) => void;
  onCreateJob: (name: string, zone: number) => void;
  onDeleteJob: (jobId: string) => void;
  onUpdateActiveJobMeta: (patch: {name?: string; zone?: number; scaleFactor?: number}) => void;
  onOpenStationSetup: () => void;
}

export const JobsManagerPanel: React.FC<JobsManagerPanelProps> = ({
  jobs,
  activeJobId,
  onSelectJob,
  onCreateJob,
  onDeleteJob,
  onUpdateActiveJobMeta,
  onOpenStationSetup,
}) => {
  const [newName, setNewName] = useState('');
  const [newZone, setNewZone] = useState(2);

  const activeJob = jobs.find((j) => j.id === activeJobId) ?? jobs[0];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateJob(newName.trim(), newZone);
    setNewName('');
  };

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
        <span className="text-sm font-bold text-slate-900">現場管理</span>
        <button
          type="button"
          onClick={onOpenStationSetup}
          className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
        >
          <IconStationSetupIllust className="w-5 h-5 shrink-0" />
          <span>器械設置</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
          {jobs.map((j) => {
            const isActive = j.id === activeJobId;
            return (
              <div
                key={j.id}
                className={`p-3 flex items-center justify-between gap-2 ${
                  isActive ? 'bg-[#FEF9C3]/80' : 'bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectJob(j.id)}
                  className="flex-1 text-left min-w-0 min-h-[44px] flex flex-col justify-center"
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-900">
                    {isActive && <CheckCircle2 className="w-4 h-4 text-[#B45309] shrink-0" />}
                    <span className="truncate">{j.name}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                    第{j.zone}系 · 縮尺 {j.scaleFactor} · 座標 {j.points.length}点 · 観測{' '}
                    {j.observations.length}件 · 写真 {j.photos.length}枚
                  </div>
                </button>
                {jobs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteJob(j.id)}
                    aria-label={`${j.name}を削除`}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-red-600 shrink-0 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {activeJob && (
          <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2.5 shadow-sm">
            <div className="font-bold text-[#92400E]">選択中現場の設定</div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">現場名</label>
              <input
                type="text"
                value={activeJob.name}
                onChange={(e) => onUpdateActiveJobMeta({name: e.target.value})}
                className="w-full h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-bold text-sm sm:text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">座標系 (1〜19系)</label>
                <select
                  value={activeJob.zone}
                  onChange={(e) => onUpdateActiveJobMeta({zone: Number(e.target.value)})}
                  className="w-full h-10 px-2.5 rounded border border-slate-300 bg-slate-50 text-slate-900 font-bold text-sm sm:text-xs"
                >
                  {JAPAN_JGD_ZONES.map((z) => (
                    <option key={z.zone} value={z.zone}>
                      {z.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] text-slate-500">縮尺係数</label>
                  <button
                    type="button"
                    onClick={() => {
                      const autoSf = calcPlaneRectScaleFactor(
                        activeJob.station.stationX,
                        activeJob.station.stationY,
                        activeJob.zone
                      );
                      onUpdateActiveJobMeta({scaleFactor: autoSf});
                    }}
                    className="text-[11px] font-bold text-[#B45309] hover:underline"
                  >
                    位置から自動算出
                  </button>
                </div>
                <input
                  type="number"
                  step="0.000001"
                  value={activeJob.scaleFactor}
                  onChange={(e) =>
                    onUpdateActiveJobMeta({scaleFactor: parseFloat(e.target.value) || 1.0})
                  }
                  className="w-full h-10 px-2.5 rounded border border-slate-300 bg-slate-50 text-slate-900 font-mono tabular-nums font-bold text-sm sm:text-xs"
                />
              </div>
            </div>
          </div>
        )}

        <form
          onSubmit={handleCreate}
          className="bg-white rounded-lg border border-slate-200 p-3 space-y-2.5 shadow-sm"
        >
          <div className="font-bold text-slate-800 flex items-center gap-2">
            <IconFolderAdd className="w-6 h-6 shrink-0" />
            <span>新規現場を作成</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="現場名 (例: R8号線 境界確定)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="flex-1 h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-semibold text-sm sm:text-xs"
            />
            <select
              value={newZone}
              onChange={(e) => setNewZone(Number(e.target.value))}
              className="h-10 px-2.5 rounded border border-slate-300 bg-slate-50 text-slate-900 font-bold text-sm sm:text-xs"
            >
              {JAPAN_JGD_ZONES.map((z) => (
                <option key={z.zone} value={z.zone}>
                  {z.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>新規作成して開く</span>
          </button>
        </form>
      </div>
    </div>
  );
};
