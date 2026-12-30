const PREF_KEY = 'nawat_device_alerts_enabled';

export function isDeviceNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getDevicePermission(): NotificationPermission | 'unsupported' {
  if (!isDeviceNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isDeviceAlertsEnabled(): boolean {
  if (!isDeviceNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    return localStorage.getItem(PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setDeviceAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export async function requestDeviceNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isDeviceNotificationSupported()) return 'unsupported';
  const result = await Notification.requestPermission();
  if (result === 'granted') {
    setDeviceAlertsEnabled(true);
  }
  return result;
}

export async function showDeviceNotification(
  title: string,
  body: string,
  tag = 'nawat-alert'
): Promise<boolean> {
  if (!isDeviceNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  if (!isDeviceAlertsEnabled()) return false;

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    dir: 'rtl',
    lang: 'ar',
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
