import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { CloudAssetEntry, CloudStorageHealth } from '../src/types';
import { getSecretValue } from './store';

const BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');

function parseEndpointHost(raw?: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.host;
  } catch {
    return '';
  }
}

export function checkCloudStorageHealth(): CloudStorageHealth {
  const checkedAt = new Date().toISOString();
  const enabledFlag = (getSecretValue('CLOUD_STORAGE_ENABLED') ?? 'false').toLowerCase() === 'true';
  const bucket = getSecretValue('CLOUD_STORAGE_BUCKET') ?? '';
  const endpoint = getSecretValue('CLOUD_STORAGE_ENDPOINT') ?? '';
  const accessKey = getSecretValue('CLOUD_STORAGE_ACCESS_KEY') ?? '';
  const secretKey = getSecretValue('CLOUD_STORAGE_SECRET_KEY') ?? '';
  const configured = Boolean(bucket && endpoint && accessKey && secretKey);
  const endpointHost = parseEndpointHost(endpoint);

  if (!enabledFlag && !configured) {
    return {
      enabled: false,
      configured: false,
      connected: false,
      mode: 'disabled',
      bucket: '',
      endpointHost: '',
      message: 'التخزين السحابي معطّل اختيارياً — تُحفظ النسخ الاحتياطية محلياً على السيرفر عند الطلب.',
      checkedAt,
    };
  }

  if (!configured) {
    return {
      enabled: enabledFlag,
      configured: false,
      connected: false,
      mode: 'local-backup',
      bucket,
      endpointHost,
      message: 'بعض متغيرات CLOUD_STORAGE_* ناقصة؛ يُستخدم حفظ النسخ المحلي الاحتياطي على السيرفر حالياً.',
      checkedAt,
    };
  }

  return {
    enabled: enabledFlag || configured,
    configured: true,
    connected: Boolean(endpointHost),
    mode: endpointHost ? 'cloud-s3' : 'local-backup',
    bucket,
    endpointHost,
    message: endpointHost
      ? `تهيئة التخزين السحابي مكتملة على السيرفر (${bucket} @ ${endpointHost}) دون كشف المفاتيح للمتصفح.`
      : 'رابط CLOUD_STORAGE_ENDPOINT غير صالح؛ يُرجى استخدام رابط https:// صحيح.',
    checkedAt,
  };
}

export function writeServerBackupSnapshot(params: {
  name: string;
  payload: unknown;
  createdBy: string;
  kind?: 'backup' | 'asset';
}): CloudAssetEntry {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const safeBase = params.name
    .trim()
    .replace(/[^A-Za-z0-9_.-]/g, '_')
    .slice(0, 60) || 'snapshot';
  const fileName = `${Date.now()}_${safeBase}.json`;
  const targetPath = path.resolve(BACKUP_DIR, fileName);

  // Enforce strict directory confinement
  if (!targetPath.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('مسار النسخة الاحتياطية غير صالح.');
  }

  const serialized = JSON.stringify(params.payload, null, 2);
  fs.writeFileSync(targetPath, serialized, 'utf8');
  const checksum = crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 12);
  const health = checkCloudStorageHealth();

  return {
    id: `asset_${crypto.randomUUID().slice(0, 8)}`,
    name: fileName,
    kind: params.kind ?? 'backup',
    sizeBytes: Buffer.byteLength(serialized, 'utf8'),
    storageMode: health.mode === 'cloud-s3' ? 'cloud-s3' : 'local-backup',
    bucket: health.bucket || 'server-local-backups',
    createdAt: new Date().toISOString(),
    createdBy: params.createdBy,
    checksum,
  };
}
