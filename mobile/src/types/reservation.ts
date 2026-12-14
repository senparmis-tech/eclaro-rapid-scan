import * as Application from 'expo-application';

/** True in the side-by-side "Eclaro Scan TEST" build (com.eclaroacademy.rapidscan.test). */
export const IS_TEST_BUILD = (Application.applicationId ?? '').endsWith('.test');

export type SexValue = 'M' | 'F' | '';

export interface ReservationData {
  consentChecked: boolean;
  lastName: string;
  firstName: string;
  middleName: string;
  lrn: string;
  age: string;
  sex: SexValue;
  fbName: string;
  email: string;
  studentContact: string;
  guardianName: string;
  guardianContact: string;
  schoolName: string;
  gradeSection: string;
  adviserName: string;
}

export type SyncStatus = 'PENDING' | 'SYNCED' | 'DUPLICATE' | 'ERROR';

export interface ApprovedRecord extends ReservationData {
  id: string;
  createdAt: string;
  syncStatus: SyncStatus;
  syncError?: string;
}

export type ScanItemStatus = 'QUEUED' | 'EXTRACTING' | 'READY' | 'FAILED';

export interface ScannedFormItem {
  id: string;
  photoUri: string;
  photoBase64?: string;
  capturedAt: string;
  status: ScanItemStatus;
  errorMessage?: string;
  extracted: ReservationData;
  aiDetected?: {
    schoolName: string;
    gradeSection: string;
    adviserName: string;
  };
  flaggedFields: string[];
  flagReasons: string[];
  /** e.g. "Groq" or "Gemini"; shown as a badge on Verify. */
  providerUsed?: string;
  durationMs?: number;
}

export type VisionProviderId = 'gemini' | 'groq' | 'mistral' | 'openrouter' | 'nvidia' | 'custom';

export interface VisionProviderConfig {
  enabled: boolean;
  /** Several keys separated by newlines or commas. Gemini keys live in AppSettings.geminiApiKey instead. */
  keys: string;
  /** Blank = provider default. */
  model: string;
  /** Only used by the custom provider. */
  baseUrl: string;
}

export interface BatchLockState {
  lockSchool: boolean;
  lockSection: boolean;
  lockAdviser: boolean;
  schoolName: string;
  gradeSection: string;
  adviserName: string;
}

export interface AppSettings {
  webAppUrl: string;
  apiSecret: string;
  geminiApiKey: string;
  jwtToken: string;
  jwtExpiresAt: string;
  jwtRole: string;
  encoderName: string;
  autoSyncOnApprove: boolean;
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  visionProviders: Partial<Record<VisionProviderId, VisionProviderConfig>>;
}

export const DEFAULT_SCHOOLS = [
  'BAGONG SILANGAN HIGH SCHOOL',
  'BATASAN HIGH SCHOOL',
  'CULIAT HIGH SCHOOL',
];

export const DEFAULT_SETTINGS: AppSettings = {
  webAppUrl: '',
  apiSecret: '',
  geminiApiKey: '',
  jwtToken: '',
  jwtExpiresAt: '',
  jwtRole: '',
  encoderName: 'ENCODER-01',
  // Test build starts with auto-sync off so test scans don't reach the live Master Sheet.
  autoSyncOnApprove: !IS_TEST_BUILD,
  knownSchools: DEFAULT_SCHOOLS,
  recentAdvisers: [],
  recentSections: [],
  visionProviders: {},
};

export const DEFAULT_BATCH_LOCK: BatchLockState = {
  lockSchool: false,
  lockSection: false,
  lockAdviser: false,
  schoolName: 'BAGONG SILANGAN HIGH SCHOOL',
  gradeSection: '',
  adviserName: '',
};

export function createEmptyReservation(lock?: BatchLockState): ReservationData {
  return {
    consentChecked: true,
    lastName: '',
    firstName: '',
    middleName: '',
    lrn: '',
    age: '',
    sex: '',
    fbName: '',
    email: '',
    studentContact: '',
    guardianName: '',
    guardianContact: '',
    schoolName: lock?.lockSchool ? lock.schoolName : DEFAULT_SCHOOLS[0],
    gradeSection: lock?.lockSection ? lock.gradeSection : '',
    adviserName: lock?.lockAdviser ? lock.adviserName : '',
  };
}

export function normalizeReservation(data: ReservationData): ReservationData {
  const cleanDigits = (v: string) => (v || '').replace(/\D/g, '');
  const normalizePhone = (v: string) => {
    const d = cleanDigits(v);
    if (d.length === 10 && d.startsWith('9')) return '0' + d;
    if (d.length === 12 && d.startsWith('63')) return '0' + d.slice(2);
    return d;
  };
  const sexRaw = (data.sex || '').trim().toUpperCase();
  const sex: SexValue = sexRaw.startsWith('M') ? 'M' : sexRaw.startsWith('F') ? 'F' : '';

  return {
    consentChecked: Boolean(data.consentChecked),
    lastName: (data.lastName || '').trim().toUpperCase(),
    firstName: (data.firstName || '').trim().toUpperCase(),
    middleName: (data.middleName || '').trim().toUpperCase(),
    lrn: cleanDigits(data.lrn).slice(0, 12),
    age: cleanDigits(data.age).slice(0, 2),
    sex,
    fbName: (data.fbName || '').trim().toUpperCase(),
    email: (data.email || '').trim().toLowerCase(),
    studentContact: normalizePhone(data.studentContact),
    guardianName: (data.guardianName || '').trim().toUpperCase(),
    guardianContact: normalizePhone(data.guardianContact),
    schoolName: (data.schoolName || '').trim().toUpperCase(),
    gradeSection: (data.gradeSection || '').trim().toUpperCase(),
    adviserName: (data.adviserName || '').trim().toUpperCase(),
  };
}
