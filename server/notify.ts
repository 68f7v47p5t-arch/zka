import { getSecretValue } from './store';

export interface PhoneAlertPayload {
  title: string;
  body: string;
  severity?: 'info' | 'warning' | 'error';
}

export interface PhoneAlertStatus {
  telegramConfigured: boolean;
  botTokenSet: boolean;
  chatIdSet: boolean;
}

export function getPhoneAlertStatus(): PhoneAlertStatus {
  const token = getSecretValue('TELEGRAM_BOT_TOKEN');
  const chatId = getSecretValue('TELEGRAM_CHAT_ID');
  return {
    telegramConfigured: Boolean(token && chatId),
    botTokenSet: Boolean(token),
    chatIdSet: Boolean(chatId),
  };
}

function isValidChatId(chatId: string): boolean {
  return /^-?[0-9]{4,20}$/.test(chatId) || /^@[a-zA-Z0-9_]{5,40}$/.test(chatId);
}

export async function sendPhoneAlert(payload: PhoneAlertPayload): Promise<{
  ok: boolean;
  sent: boolean;
  error?: string;
}> {
  const token = getSecretValue('TELEGRAM_BOT_TOKEN');
  const chatId = getSecretValue('TELEGRAM_CHAT_ID');
  if (!token || !chatId) {
    return {
      ok: false,
      sent: false,
      error: 'مفاتيح TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID غير مضبوطة على السيرفر.',
    };
  }
  if (!isValidChatId(chatId)) {
    return {
      ok: false,
      sent: false,
      error: 'صيغة TELEGRAM_CHAT_ID غير صالحة (يجب أن تكون رقمية مثل 123456789).',
    };
  }

  const prefix =
    payload.severity === 'error'
      ? 'تنبيه عاجل'
      : payload.severity === 'warning'
        ? 'تحذير'
        : 'إشعار نواة ستوديو';
  const title = payload.title.trim().slice(0, 120);
  const body = payload.body.trim().slice(0, 900);
  const text = `${prefix}: ${title}\n${body}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        sent: false,
        error: `رفض Telegram الإرسال (${res.status}). تحقق من صحة التوكن ومعرّف المحادثة.`,
      };
    }
    return { ok: true, sent: true };
  } catch (err) {
    return {
      ok: false,
      sent: false,
      error: `تعذر الاتصال بـ Telegram: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function firePhoneAlertAsync(payload: PhoneAlertPayload): void {
  const status = getPhoneAlertStatus();
  if (!status.telegramConfigured) return;
  sendPhoneAlert(payload).catch(() => undefined);
}
