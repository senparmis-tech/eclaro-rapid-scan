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
  /** ISO time the sheet accepted it. */
  syncedAt?: string;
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

export function createEmptyReservation(schoolName = ''): ReservationData {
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
    schoolName,
    gradeSection: '',
    adviserName: '',
  };
}

const GRADE_ONLY = /^(?:GR(?:ADE)?\.?\s*|G\s*)?\d{1,2}(?!\d)/; // "GR. 10", "GRADE 10", "G10", "10"

/** Maps partial/short school names to the canonical tab name; grade-only text becomes "". Keep in sync with Code.gs. */
export function normalizeSchoolName(raw: string): string {
  const s = (raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (s.includes('BAGONG SILANGAN') || /\bBSHS\b/.test(s)) return 'BAGONG SILANGAN HIGH SCHOOL';
  if (s.includes('BATASAN') || /\b(?:BHNHS|BHNS|BHS)\b/.test(s)) return 'BATASAN HIGH SCHOOL';
  if (s.includes('CULIAT') || /\bCHS\b/.test(s)) return 'CULIAT HIGH SCHOOL';
  if (GRADE_ONLY.test(s)) return '';
  return s;
}

/** "just now", "1 min ago", "3 mins ago", "2 hrs ago", "1 day ago". */
export function timeAgo(iso: string | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  const mins = Math.floor(Math.max(0, now - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * School list = the sheet's real tabs right now (deleted tabs drop out).
 * Skips internal "_" tabs and grade-only tabs; alias tabs like "BSHS 10" fold into their school.
 */
export function schoolsFromSheetTabs(tabs: string[] | undefined): string[] {
  const out = (tabs || [])
    .filter((t) => !String(t).trim().startsWith('_'))
    .map((t) => normalizeSchoolName(String(t)))
    .filter(Boolean);
  return Array.from(new Set(out));
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const HONORIFIC = /^(?:(?:MA['’]?AM|MAM|SIR|MRS|MR|MS)\s+|(?:MRS|MR|MS)\.\s*)/;

/** Problems the encoder should double-check on Verify, on top of the AI's own flags. */
export function fieldWarnings(
  data: Pick<ReservationData, 'lrn' | 'email' | 'studentContact' | 'guardianContact'>
): Partial<Record<'lrn' | 'email' | 'studentContact' | 'guardianContact', string>> {
  const out: Partial<Record<'lrn' | 'email' | 'studentContact' | 'guardianContact', string>> = {};
  for (const key of ['studentContact', 'guardianContact'] as const) {
    const d = (data[key] || '').replace(/\D/g, '');
    if (d && !(d.length === 11 && d.startsWith('09'))) {
      out[key] = `Check phone (${d.length}/11 digits${d.length === 11 ? ', should start with 09' : ''})`;
    }
  }
  const lrn = (data.lrn || '').replace(/\D/g, '');
  if (lrn && lrn.length !== 12) out.lrn = `Check LRN (${lrn.length}/12 digits)`;
  else if (/^[05-9]/.test(lrn)) out.lrn = 'Check LRN: real LRNs start with 1-4 (is a 9 really a 4, or a 6 a 0?)';
  const email = (data.email || '').trim();
  if (email && !isValidEmail(email)) out.email = 'Not a valid email. Clear it if the student wrote something else.';
  return out;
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
    email: ((e) => (isValidEmail(e) ? e : ''))((data.email || '').replace(/\s+/g, '').toLowerCase()),
    studentContact: normalizePhone(data.studentContact),
    guardianName: (data.guardianName || '').trim().toUpperCase(),
    guardianContact: normalizePhone(data.guardianContact),
    schoolName: normalizeSchoolName(data.schoolName),
    gradeSection: (data.gradeSection || '')
      .trim()
      .toUpperCase()
      .replace(/\s*-\s*/g, ' - ')
      .replace(/\s+/g, ' '),
    adviserName: (data.adviserName || '').trim().toUpperCase().replace(HONORIFIC, '').trim(),
  };
}
