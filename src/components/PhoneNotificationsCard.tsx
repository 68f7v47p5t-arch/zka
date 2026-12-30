import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, RefreshCw, Send, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  getDevicePermission,
  isDeviceAlertsEnabled,
  requestDeviceNotificationPermission,
  setDeviceAlertsEnabled,
  showDeviceNotification,
} from '../lib/notifications';

interface TelegramStatus {
  telegramConfigured: boolean;
  botTokenSet: boolean;
  chatIdSet: boolean;
}

export function PhoneNotificationsCard() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getDevicePermission()
  );
  const [enabled, setEnabled] = useState<boolean>(() => isDeviceAlertsEnabled());
  const [localMsg, setLocalMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [tgStatus, setTgStatus] = useState<TelegramStatus | null>(null);
  const [loadingTg, setLoadingTg] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [tgMsg, setTgMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadTgStatus = useCallback(async () => {
    setLoadingTg(true);
    const res = await apiRequest<TelegramStatus>('/api/notifications/status');
    setLoadingTg(false);
    if (res.ok) setTgStatus(res.data);
  }, []);

  useEffect(() => {
    loadTgStatus();
  }, [loadTgStatus]);

  async function handleToggleDeviceAlerts() {
    setLocalMsg(null);
    if (permission === 'unsupported') {
      setLocalMsg({ ok: false, text: 'هذا المتصفح لا يدعم إشعارات النظام.' });
      return;
    }
    if (permission !== 'granted') {
      const next = await requestDeviceNotificationPermission();
      setPermission(next);
      if (next === 'granted') {
        setEnabled(true);
        setLocalMsg({ ok: true, text: 'تم تفعيل إشعارات هذا الجهاز بنجاح.' });
      } else {
        setEnabled(false);
        setLocalMsg({
          ok: false,
          text: 'تم رفض إذن الإشعارات. يمكنك تفعيله من إعدادات المتصفح أو الهاتف.',
        });
      }
      return;
    }
    const nextEnabled = !enabled;
    setDeviceAlertsEnabled(nextEnabled);
    setEnabled(nextEnabled);
    setLocalMsg({
      ok: true,
      text: nextEnabled ? 'تم تشغيل الإشعارات على هذا الجهاز.' : 'تم إيقاف الإشعارات على هذا الجهاز.',
    });
  }

  async function handleTestLocal() {
    setLocalMsg(null);
    if (permission !== 'granted') {
      const next = await requestDeviceNotificationPermission();
      setPermission(next);
      if (next !== 'granted') {
        setLocalMsg({ ok: false, text: 'يجب السماح بالإشعارات أولاً لإرسال تنبيه تجريبي.' });
        return;
      }
      setEnabled(true);
    }
    const sent = await showDeviceNotification(
      'نواة ستوديو',
      'إشعار تجريبي: ستصلك تنبيهات الخصم والجولات والأمان هنا فوراً.',
      'nawat-test'
    );
    setLocalMsg(
      sent
        ? { ok: true, text: 'تم إرسال إشعار تجريبي إلى هذا الجهاز.' }
        : { ok: false, text: 'تأكد من تفعيل الإشعارات في نظام الهاتف أو المتصفح.' }
    );
  }

  async function handleTestTelegram() {
    setTestingTg(true);
    setTgMsg(null);
    const res = await apiRequest<{ ok: boolean; error?: string }>('/api/notifications/test', {
      method: 'POST',
    });
    setTestingTg(false);
    if (!res.ok) {
      setTgMsg({ ok: false, text: res.error ?? res.data?.error ?? 'تعذر إرسال إشعار Telegram.' });
      return;
    }
    setTgMsg({ ok: true, text: 'تم إرسال الإشعار التجريبي إلى هاتفك عبر Telegram بنجاح.' });
  }

  return (
    <section className="space-y-4 bg-[#18191B] border border-[#2E3033] rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2E3033] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#A8C7FA] shrink-0" />
            <h3 className="text-base font-semibold text-white">إشعارات الهاتف الفورية</h3>
          </div>
          <p className="text-xs text-[#9AA0A6]">
            احصل على تنبيه فوري عند كل خصم رصيد أو بدء/تسوية جولة أو محاولة دخول فاشلة.
          </p>
        </div>

        <button
          type="button"
          onClick={loadTgStatus}
          disabled={loadingTg}
          className="h-8 px-3 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-[#C4C7C5] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingTg ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {/* Device / PWA Notifications */}
        <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-white font-medium">
              <Smartphone className="w-4 h-4 text-[#A8C7FA]" />
              <span>إشعارات التطبيق (PWA)</span>
            </span>
            <span
              className={
                permission === 'granted' && enabled
                  ? 'text-[#81C995]'
                  : permission === 'denied'
                    ? 'text-[#F28B82]'
                    : 'text-[#FDD663]'
              }
            >
              {permission === 'unsupported'
                ? 'غير مدعوم'
                : permission === 'denied'
                  ? 'محظور'
                  : permission === 'granted' && enabled
                    ? 'مفعّل'
                    : 'متوقف'}
            </span>
          </div>

          <p className="text-xs text-[#9AA0A6] leading-relaxed">
            ثبّت التطبيق على شاشة هاتفك وفعّل الإشعارات لاستقبال التنبيهات الفورية أثناء تشغيل الجلسة.
          </p>

          {localMsg && (
            <div
              className={`text-xs rounded-lg p-2.5 border ${
                localMsg.ok
                  ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                  : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
              }`}
            >
              {localMsg.text}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleToggleDeviceAlerts}
              className="h-9 px-4 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {permission === 'granted' && enabled ? (
                <>
                  <BellOff className="w-3.5 h-3.5" />
                  <span>إيقاف مؤقت</span>
                </>
              ) : (
                <>
                  <Bell className="w-3.5 h-3.5" />
                  <span>تفعيل على جهازي</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleTestLocal}
              className="h-9 px-3.5 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-[#E3E3E3] cursor-pointer"
            >
              إشعار تجريبي
            </button>
          </div>
        </div>

        {/* Telegram Background Push */}
        <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-white font-medium">
              <Send className="w-4 h-4 text-[#81C995]" />
              <span>إشعارات الخلفية عبر Telegram</span>
            </span>
            <span className={tgStatus?.telegramConfigured ? 'text-[#81C995]' : 'text-[#FDD663]'}>
              {tgStatus?.telegramConfigured ? 'متصل' : 'غير مضبوط'}
            </span>
          </div>

          <p className="text-xs text-[#9AA0A6] leading-relaxed">
            تصلك التنبيهات على هاتفك فوراً حتى لو كان المتصفح مغلقاً. أنشئ بوت من{' '}
            <span className="font-mono text-[#E3E3E3]" dir="ltr">@BotFather</span> ثم أضف{' '}
            <span className="font-mono text-[#E3E3E3]" dir="ltr">TELEGRAM_BOT_TOKEN</span> و{' '}
            <span className="font-mono text-[#E3E3E3]" dir="ltr">TELEGRAM_CHAT_ID</span> في تبويب{' '}
            <strong>الخزنة والإعدادات</strong>.
          </p>

          {tgMsg && (
            <div
              className={`text-xs rounded-lg p-2.5 border ${
                tgMsg.ok
                  ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                  : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
              }`}
            >
              {tgMsg.text}
            </div>
          )}

          <button
            type="button"
            disabled={testingTg || !tgStatus?.telegramConfigured}
            onClick={handleTestTelegram}
            className="h-9 px-4 rounded-full bg-[#282A2C] hover:bg-[#333639] disabled:opacity-50 border border-[#3C4043] text-xs text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5 text-[#81C995]" />
            <span>{testingTg ? 'جاري الإرسال...' : 'إرسال إشعار تجريبي لهاتفي'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
