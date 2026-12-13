import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppSettings,
  ApprovedRecord,
  BatchLockState,
  DEFAULT_BATCH_LOCK,
  DEFAULT_SETTINGS,
  ScannedFormItem,
} from '../types/reservation';

const KEYS = {
  SETTINGS: '@eclaro/settings_v1',
  BATCH_LOCK: '@eclaro/batch_lock_v1',
  SCAN_QUEUE: '@eclaro/scan_queue_v1',
  APPROVED_QUEUE: '@eclaro/approved_queue_v1',
};

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

export async function loadBatchLock(): Promise<BatchLockState> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.BATCH_LOCK);
    if (!raw) return DEFAULT_BATCH_LOCK;
    return { ...DEFAULT_BATCH_LOCK, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_BATCH_LOCK;
  }
}

export async function saveBatchLock(lock: BatchLockState): Promise<void> {
  await AsyncStorage.setItem(KEYS.BATCH_LOCK, JSON.stringify(lock));
}

export async function loadScanQueue(): Promise<ScannedFormItem[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SCAN_QUEUE);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveScanQueue(items: ScannedFormItem[]): Promise<void> {
  // Strip base64 from persisted storage to keep AsyncStorage fast and lightweight;
  // photoUri remains on disk so it can be re-read on retry if needed.
  const lightweight = items.map(({ photoBase64: _drop, ...rest }) => rest);
  await AsyncStorage.setItem(KEYS.SCAN_QUEUE, JSON.stringify(lightweight));
}

export async function loadApprovedQueue(): Promise<ApprovedRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.APPROVED_QUEUE);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveApprovedQueue(records: ApprovedRecord[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.APPROVED_QUEUE, JSON.stringify(records));
}

export function buildCsvBackup(records: ApprovedRecord[]): string {
  const headers = [
    'LAST NAME',
    'FIRST NAME',
    'MIDDLE NAME',
    'LRN NUMBER',
    'AGE',
    'SEX',
    'FB NAME',
    'EMAIL ADDRESS',
    "STUDENT'S CONTACT NUMBER",
    'NAME OF GUARDIAN',
    "GUARDIAN'S CONTACT NUMBER",
    'NAME OF SCHOOL',
    'GRADE / SECTION',
    'NAME OF ADVISER',
  ];

  const escapeCell = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;

  const rows = records.map((r) =>
    [
      r.lastName,
      r.firstName,
      r.middleName,
      r.lrn ? `="${r.lrn}"` : '',
      r.age,
      r.sex,
      r.fbName,
      r.email,
      r.studentContact ? `="${r.studentContact}"` : '',
      r.guardianName,
      r.guardianContact ? `="${r.guardianContact}"` : '',
      r.schoolName,
      r.gradeSection,
      r.adviserName,
    ]
      .map(escapeCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
