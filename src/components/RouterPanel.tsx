import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  ModelDefinition,
  ProjectSettings,
  RoutingPriorityConfig,
  SecretStatus,
  TaskPriorityType,
} from '../types';

interface RouterPanelProps {
  models: ModelDefinition[];
  secrets: SecretStatus[];
  priorities: RoutingPriorityConfig;
  settings: ProjectSettings;
  onPrioritiesUpdated: (next: RoutingPriorityConfig) => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => Promise<void>;
}

const LANE_META: Record<TaskPriorityType, { title: string; desc: string }> = {
  fast: { title: 'مهام سريعة / يومية', desc: 'استجابة فورية للمهام القصيرة والملخصات.' },
  coding: { title: 'مهام برمجية / ربط أدوات', desc: 'كتابة الكود، Function Calling، وتحرير الملفات.' },
  review: { title: 'مراجعة / تحكيم (Council)', desc: 'تدقيق الأخطاء ومقارنة الآراء قبل القرار النهائي.' },
};

export function RouterPanel({
  models,
  secrets,
  priorities,
  settings,
  onPrioritiesUpdated,
  onUpdateSettings,
}: RouterPanelProps) {
  const [draft, setDraft] = useState<RoutingPriorityConfig>(priorities);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  function moveModel(lane: TaskPriorityType, idx: number, dir: -1 | 1) {
    const list = [...draft[lane]];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    setDraft((prev) => ({ ...prev, [lane]: list }));
    setSavedFlag(false);
  }

  async function handleSave() {
    setSaving(true);
    const res = await apiRequest<{ priorities: RoutingPriorityConfig }>('/api/router/priorities', {
      method: 'PUT',
      body: JSON.stringify(draft),
    });
    setSaving(false);
    if (res.ok && res.data.priorities) {
      onPrioritiesUpdated(res.data.priorities);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2000);
    }
  }

  function isModelReady(m: ModelDefinition): boolean {
    if (m.provider === 'gemini') {
      return secrets.some(
        (s) => s.key.startsWith('GEMINI_API_KEY') && s.configured
      );
    }
    return Boolean(secrets.find((s) => s.key === m.secretKey)?.configured);
  }

  const configuredCount = models.filter(isModelReady).length;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#2E3033] pb-5">
          <div>
            <h2 className="text-xl font-semibold text-white">راوتر النماذج والتبديل التلقائي</h2>
            <p className="text-sm text-[#9AA0A6] mt-1">
              {models.length} نموذجاً عبر 8 مزوّدين · الجاهز للتنفيذ حالياً:{' '}
              <span className="text-[#81C995] tabular-nums font-medium">{configuredCount}</span> نموذج.
              عند أخطاء 429 أو Timeout أو فشل التنسيق يتم الانتقال تلقائياً للخيار التالي في القائمة.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#C4C7C5] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.councilModeDefault}
                onChange={(e) => onUpdateSettings({ councilModeDefault: e.target.checked })}
                className="accent-[#1A73E8]"
              />
              <span>تفعيل وضع التحكيم افتراضياً</span>
            </label>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {savedFlag ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{savedFlag ? 'تم حفظ الترتيب' : saving ? 'جاري الحفظ...' : 'حفظ الأولويات'}</span>
            </button>
          </div>
        </div>

        {/* Priority Lanes */}
        <div className="grid lg:grid-cols-3 gap-5">
          {(['fast', 'coding', 'review'] as TaskPriorityType[]).map((lane) => (
            <div key={lane} className="bg-[#1A1B1E] border border-[#2E3033] rounded-xl p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">{LANE_META[lane].title}</h3>
                <p className="text-xs text-[#9AA0A6] mt-0.5">{LANE_META[lane].desc}</p>
              </div>
              <div className="divide-y divide-[#2E3033]">
                {draft[lane].map((modelId, idx) => {
                  const def = models.find((m) => m.id === modelId);
                  if (!def) return null;
                  const ready = isModelReady(def);
                  return (
                    <div key={modelId} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[#8E918F] tabular-nums">{idx + 1}.</span>
                          <span className="font-mono text-[#E3E3E3] truncate">{def.id}</span>
                        </div>
                        <div className="text-[11px] text-[#9AA0A6] mt-0.5 pr-5">
                          {def.providerLabel} ·{' '}
                          <span className={ready ? 'text-[#81C995]' : 'text-[#8E918F]'}>
                            {ready ? 'جاهز' : `ينقص ${def.secretKey}`}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveModel(lane, idx, -1)}
                          disabled={idx === 0}
                          aria-label="رفع الأولوية"
                          className="p-1 rounded text-[#9AA0A6] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveModel(lane, idx, 1)}
                          disabled={idx === draft[lane].length - 1}
                          aria-label="خفض الأولوية"
                          className="p-1 rounded text-[#9AA0A6] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Full Model Catalog Table */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-white">كتالوج النماذج الموحد (15 نموذجاً)</h3>
          <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#1A1B1E]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                <tr>
                  <th className="py-3 px-4 font-medium">النموذج</th>
                  <th className="py-3 px-4 font-medium">المزوّد</th>
                  <th className="py-3 px-4 font-medium">الفئة</th>
                  <th className="py-3 px-4 font-medium">المفتاح المطلوب</th>
                  <th className="py-3 px-4 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E3033]">
                {models.map((m) => {
                  const ready = isModelReady(m);
                  return (
                    <tr key={m.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4 font-mono text-[#E3E3E3]">{m.id}</td>
                      <td className="py-2.5 px-4 text-[#C4C7C5]">{m.providerLabel}</td>
                      <td className="py-2.5 px-4 text-[#9AA0A6]">{m.speedTier} · {m.contextLabel}</td>
                      <td className="py-2.5 px-4 font-mono text-[#9AA0A6]">{m.secretKey}</td>
                      <td className="py-2.5 px-4">
                        <span className={ready ? 'text-[#81C995]' : 'text-[#8E918F]'}>
                          {ready ? 'مُفعّل على السيرفر' : 'بانتظار المفتاح'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
