import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, AlertCircle, ArrowLeft } from 'lucide-react';
import { apiRequest, setSessionToken } from '../lib/api';
import type { AuthStatus } from '../types';

interface AdminLoginGateProps {
  authStatus: AuthStatus;
  onAuthenticated: (label: string) => void;
}

export function AdminLoginGate({ authStatus, onAuthenticated }: AdminLoginGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = authStatus.requiresSetup;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isSetup && password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    if (password.trim().length < (isSetup ? 6 : 1)) {
      setError(isSetup ? 'اختر كلمة مرور من 6 أحرف على الأقل.' : 'يرجى إدخال كلمة مرور الأدمن.');
      return;
    }

    setSubmitting(true);
    const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
    const res = await apiRequest<{ token?: string; adminLabel?: string }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setSubmitting(false);

    if (!res.ok || !res.data.token) {
      setError(res.error ?? 'تعذر التحقق من بيانات الدخول.');
      return;
    }

    setSessionToken(res.data.token);
    onAuthenticated(res.data.adminLabel ?? 'أدمن النظام');
  }

  return (
    <div className="min-h-screen w-full bg-[#131314] text-[#E3E3E3] flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-[#2E3033] bg-[#1E1F20] rounded-2xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-full bg-[#1B2A41] flex items-center justify-center text-[#A8C7FA] shrink-0">
            {isSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">نواة ستوديو</h1>
            <p className="text-xs text-[#9AA0A6]">
              {isSetup ? 'إعداد كلمة مرور الأدمن لأول مرة' : 'بوابة دخول الأدمن المحمية'}
            </p>
          </div>
        </div>

        <p className="text-sm text-[#C4C7C5] leading-relaxed mb-6">
          {isSetup
            ? 'لم يتم ضبط متغير البيئة ADMIN_PASSCODE بعد. عيّن كلمة مرور الأدمن الآن لتأمين بيئة التطوير والأدوات ومفاتيح السيرفر.'
            : 'يتطلب الوصول إلى المحادثة، راوتر النماذج، مستودعات GitHub، أو أدوات الرصيد التحقق من هوية الأدمن على السيرفر.'}
        </p>

        {authStatus.envPasscodeActive && !isSetup && (
          <div className="mb-5 text-xs text-[#A8C7FA] bg-[#1B2A41] rounded-xl px-3.5 py-2.5">
            التحقق مرتبط حالياً بمتغير البيئة <span className="font-mono">ADMIN_PASSCODE</span> على السيرفر.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-[#C4C7C5] mb-1.5">
              {isSetup ? 'كلمة مرور الأدمن الجديدة' : 'كلمة مرور الأدمن'}
            </label>
            <input
              id="admin-password"
              type="password"
              autoFocus
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetup ? '6 أحرف على الأقل' : 'أدخل كلمة المرور'}
              className="w-full h-11 px-4 rounded-xl bg-[#131314] border border-[#3C4043] text-sm text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
            />
          </div>

          {isSetup && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-xs font-medium text-[#C4C7C5] mb-1.5">
                تأكيد كلمة المرور
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد إدخال كلمة المرور"
                className="w-full h-11 px-4 rounded-xl bg-[#131314] border border-[#3C4043] text-sm text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
              />
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/25 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 flex items-center justify-center gap-2 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-60 text-[#062E6F] text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>{submitting ? 'جاري التحقق...' : isSetup ? 'تفعيل الدخول وفتح الاستوديو' : 'تسجيل الدخول'}</span>
            {!submitting && <ArrowLeft className="w-4 h-4" />}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#2E3033] text-[11px] text-[#8E918F] flex items-center justify-between gap-2">
          <span>الجلسة تُحفظ في الذاكرة فقط</span>
          <span className="font-mono">Bearer Auth</span>
        </div>
      </div>
    </div>
  );
}
