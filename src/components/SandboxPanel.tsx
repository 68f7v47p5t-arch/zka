import { useEffect, useState } from 'react';
import { Monitor, RefreshCw, Save, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { SandboxApp } from '../types';

interface SandboxPanelProps {
  sandboxApps: SandboxApp[];
  onSandboxUpdated: (next: SandboxApp[]) => void;
}

export function SandboxPanel({ sandboxApps, onSandboxUpdated }: SandboxPanelProps) {
  const [selectedId, setSelectedId] = useState(sandboxApps[0]?.id ?? '');
  const active = sandboxApps.find((s) => s.id === selectedId) ?? sandboxApps[0];

  const [title, setTitle] = useState(active?.title ?? 'معاينة جديدة');
  const [code, setCode] = useState(active?.html ?? '');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (active) {
      setSelectedId(active.id);
      setTitle(active.title);
      setCode(active.html);
    }
  }, [active?.id, active?.html, active?.title]);

  async function handleSave() {
    if (!code.trim()) return;
    setSaving(true);
    const res = await apiRequest<{ sandboxApps: SandboxApp[] }>('/api/sandbox/save', {
      method: 'POST',
      body: JSON.stringify({
        id: active?.id,
        title,
        description: active?.description ?? 'معاينة معزولة',
        html: code,
      }),
    });
    setSaving(false);
    if (res.ok && res.data.sandboxApps) {
      onSandboxUpdated(res.data.sandboxApps);
      setReloadKey((k) => k + 1);
    }
  }

  return (
    <div className="flex h-full min-h-0">
      {/* Code & Apps Sidebar */}
      <div className="w-[440px] max-w-[46%] shrink-0 flex flex-col border-l border-[#2E3033] bg-[#18191B] min-h-0">
        <div className="p-4 border-b border-[#2E3033] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">كود الساندبوكس المعزول</h2>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ وتشغيل'}</span>
            </button>
          </div>

          <select
            value={active?.id ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full h-9 px-3 rounded-lg bg-[#1A1B1E] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
          >
            {sandboxApps.map((app) => (
              <option key={app.id} value={app.id}>
                {app.title}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان التطبيق أو اللعبة"
            className="w-full h-9 px-3 rounded-lg bg-[#1A1B1E] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
          />
        </div>

        <textarea
          dir="ltr"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="flex-1 w-full bg-[#131314] p-4 font-mono text-xs text-[#E3E3E3] leading-6 focus:outline-none resize-none"
        />
      </div>

      {/* Live Isolated Preview */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#131314]">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#2E3033] bg-[#18191B]">
          <div className="text-xs text-[#9AA0A6]">
            وضع العزل: <span className="font-mono text-[#81C995]">sandbox="allow-scripts"</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>بدون صلاحيات الجلسة أو الدومين الأم</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#282A2C] rounded-lg">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewport === 'desktop' ? 'bg-[#1A73E8] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
                title="عرض سطح المكتب"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewport === 'mobile' ? 'bg-[#1A73E8] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
                title="عرض الجوال"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="p-2 rounded-lg border border-[#3C4043] text-[#9AA0A6] hover:text-white cursor-pointer"
              title="إعادة تشغيل المعاينة"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
          <div
            className={`h-full min-h-[460px] rounded-xl border border-[#3C4043] overflow-hidden bg-[#0F131B] transition-all ${
              viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
            }`}
          >
            <iframe
              key={`${active?.id ?? 'none'}_${reloadKey}`}
              title={title || 'معاينة الساندبوكس'}
              sandbox="allow-scripts"
              srcDoc={code}
              className="w-full h-full border-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
