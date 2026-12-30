import { useState } from 'react';
import { Check, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ProjectSettings, SecretStatus } from '../types';

interface VaultPanelProps {
  secrets: SecretStatus[];
  settings: ProjectSettings;
  onSecretsUpdated: (next: SecretStatus[]) => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => Promise<void>;
}

const SOURCE_LABELS: Record<SecretStatus['source'], string> = {
  env: 'متغير بيئة السيرفر',
  runtime: 'ذاكرة السيرفر المؤقتة',
  none: 'غير مضبوط',
};

export function VaultPanel({ secrets, settings, onSecretsUpdated, onUpdateSettings }: VaultPanelProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [testingOpenRouter, setTestingOpenRouter] = useState(false);
  const [testingGitHub, setTestingGitHub] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveSecret(key: string) {
    setSavingKey(key);
    setNotice(null);
    const value = drafts[key] ?? '';
    const res = await apiRequest<{ ok: boolean; secrets?: SecretStatus[]; error?: string }>(
      '/api/vault/secrets',
      {
        method: 'POST',
        body: JSON.stringify({ key, value }),
      }
    );
    setSavingKey(null);
    if (!res.ok) {
      setNotice(res.error ?? 'تعذر حفظ المفتاح.');
      return;
    }
    if (res.data.secrets) onSecretsUpdated(res.data.secrets);
    setDrafts((prev) => ({ ...prev, [key]: '' }));
    setNotice(`تم تحديث ${key} على السيرفر فقط دون إرسال القيمة إلى المتصفح.`);
  }

  async function testOpenRouter() {
    setTestingOpenRouter(true);
    setNotice(null);
    const res = await apiRequest<{
      ok: boolean;
      isFreeTier?: boolean;
      limitRemaining?: number | null;
      error?: string;
    }>('/api/vault/test-openrouter', { method: 'POST' });
    setTestingOpenRouter(false);
    if (!res.ok) {
      setNotice(res.error ?? res.data.error ?? 'فشل اختبار اتصال OpenRouter.');
      return;
    }
    const tierText = res.data.isFreeTier ? 'طبقة مجانية رسمية' : 'حساب قياسي';
    setNotice(`تم التحقق من اتصال OpenRouter بنجاح (${tierText}). نموذج openrouter/free جاهز للاستخدام.`);
  }

  async function testGitHub() {
    setTestingGitHub(true);
    setNotice(null);
    const res = await apiRequest<{
      ok: boolean;
      login?: string;
      scopes?: string;
      privateRepos?: number | null;
      error?: string;
    }>('/api/vault/test-github', { method: 'POST' });
    setTestingGitHub(false);
    if (!res.ok) {
      setNotice(res.error ?? res.data.error ?? 'فشل اختبار اتصال GitHub.');
      return;
    }
    const repoCountText =
      typeof res.data.privateRepos === 'number' ? ` · المستودعات الخاصة: ${res.data.privateRepos}` : '';
    const scopeText = res.data.scopes ? ` · الصلاحيات: ${res.data.scopes}` : '';
    setNotice(`متصل بحساب GitHub: ${res.data.login}${repoCountText}${scopeText}. اضغط تحديث بجانب قائمة المستودعات.`);
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="border-b border-[#2E3033] pb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">الخزنة وإعدادات السيرفر والمشروع</h2>
            <p className="text-sm text-[#9AA0A6] mt-1 leading-relaxed">
              تُحفظ جميع المفاتيح على السيرفر فقط (Environment Variables / ذاكرة السيرفر) ولا تُخزَّن أو تُعرض في المتصفح مطلقاً.
              لحفظ دائم بين عمليات إعادة التشغيل، استخدم لوحة <span className="text-[#C4C7C5] font-medium">Settings → Secrets</span> وفق أسماء المتغيرات في <span className="font-mono">.env.example</span>.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-[#81C995] shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span>حماية Server-Only</span>
          </div>
        </div>

        {notice && (
          <div className="text-xs text-[#81C995] bg-[#81C995]/10 border border-[#81C995]/25 rounded-lg px-4 py-2.5 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Secrets List */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-white">مفاتيح الربط والنماذج</h3>
          <div className="divide-y divide-[#2E3033] border border-[#2E3033] rounded-xl bg-[#1A1B1E]">
            {secrets.map((secret) => (
              <div key={secret.key} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {secret.readOnly ? (
                      <Lock className="w-3.5 h-3.5 text-[#A8C7FA]" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5 text-[#9AA0A6]" />
                    )}
                    <span className="text-sm font-medium text-white">{secret.label}</span>
                    <span className="text-[11px] font-mono text-[#8E918F]">{secret.key}</span>
                  </div>
                  <div className="text-xs text-[#9AA0A6]">
                    {secret.note}
                  </div>
                  <div className="text-[11px]">
                    <span className={secret.configured ? 'text-[#81C995]' : 'text-[#8E918F]'}>
                      {secret.configured ? 'مُفعّل' : 'غير مضبوط'}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-[#8E918F]">·</span>
                    <span className="text-[#9AA0A6]">{SOURCE_LABELS[secret.source]}</span>
                  </div>
                </div>

                {secret.readOnly ? (
                  <div className="text-xs text-[#A8C7FA] bg-[#282A2C]/60 border border-[#8AB4F8]/20 rounded-lg px-3 py-2 shrink-0 whitespace-nowrap">
                    مُدار تلقائياً عبر Settings → Secrets
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {secret.key === 'OPENROUTER_API_KEY' && secret.configured && (
                      <button
                        type="button"
                        disabled={testingOpenRouter}
                        onClick={testOpenRouter}
                        className="h-9 px-3 rounded-lg border border-[#3C4043] hover:bg-[#282A2C] text-[#A8C7FA] text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        {testingOpenRouter ? 'جاري الفحص...' : 'اختبار الاتصال'}
                      </button>
                    )}
                    {secret.key === 'GITHUB_PAT' && secret.configured && (
                      <button
                        type="button"
                        disabled={testingGitHub}
                        onClick={testGitHub}
                        className="h-9 px-3 rounded-lg border border-[#3C4043] hover:bg-[#282A2C] text-[#A8C7FA] text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        {testingGitHub ? 'جاري الفحص...' : 'اختبار GitHub'}
                      </button>
                    )}
                    <input
                      type="password"
                      autoComplete="new-password"
                      dir="ltr"
                      value={drafts[secret.key] ?? ''}
                      onChange={(e) => setDrafts((p) => ({ ...p, [secret.key]: e.target.value }))}
                      placeholder={secret.configured ? '•••••••• (أدخل لتحديثه)' : 'أدخل القيمة للسيرفر'}
                      className="w-56 h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs font-mono text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
                    />
                    <button
                      type="button"
                      disabled={savingKey === secret.key}
                      onClick={() => saveSecret(secret.key)}
                      className="h-9 px-3.5 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] disabled:opacity-50 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      {savingKey === secret.key ? 'حفظ...' : 'حفظ آمن'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Project Default Instructions */}
        <div className="bg-[#1A1B1E] border border-[#2E3033] rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">تعليمات النظام الافتراضية للمشروع</h3>
          <textarea
            rows={5}
            value={settings.systemInstructions}
            onChange={(e) => onUpdateSettings({ systemInstructions: e.target.value })}
            className="w-full rounded-lg bg-[#131314] border border-[#3C4043] p-3.5 text-sm text-[#E3E3E3] leading-relaxed focus:outline-none focus:border-[#8AB4F8]"
          />
        </div>
      </div>
    </div>
  );
}
