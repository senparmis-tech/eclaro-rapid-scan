import { AppSettings, ApprovedRecord, ReservationData } from '../types/reservation';
import { splitKeys } from './visionPool';

export interface LoginResult {
  ok: boolean;
  token?: string;
  encoderName?: string;
  role?: string;
  expiresAt?: string;
  error?: string;
}

export interface PingResult {
  ok: boolean;
  spreadsheetName?: string;
  sheets?: string[];
  hasGeminiKey?: boolean;
  usingDeviceKey?: boolean;
  requireDeviceKey?: boolean;
  authMethod?: string;
  authenticatedAs?: string;
  authError?: boolean;
  error?: string;
}

export interface ExtractResult {
  ok: boolean;
  extracted?: ReservationData & {
    flaggedFields?: string[];
    flagReasons?: string[];
  };
  modelUsed?: string;
  escalatedToPro?: boolean;
  authError?: boolean;
  error?: string;
}

export interface SyncResult {
  ok: boolean;
  syncedIds?: string[];
  duplicateIds?: string[];
  createdTabs?: string[];
  authError?: boolean;
  error?: string;
}

async function rawPost<T>(webAppUrl: string, body: Record<string, unknown>): Promise<T> {
  const url = webAppUrl.trim();
  if (!url) {
    throw new Error('Google Apps Script Web App URL is not configured in Settings.');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      'Invalid response from Apps Script. Make sure Web App access is set to "Anyone" and the URL ends with /exec.'
    );
  }
}

async function postAuthenticated<T>(
  settings: AppSettings,
  body: Record<string, unknown>
): Promise<T> {
  return rawPost<T>(settings.webAppUrl, {
    ...body,
    token: (settings.jwtToken || '').trim() || undefined,
    secret: (settings.apiSecret || '').trim() || undefined,
  });
}

export async function loginEncoder(
  webAppUrl: string,
  encoderId: string,
  pin: string
): Promise<LoginResult> {
  return rawPost<LoginResult>(webAppUrl, {
    action: 'login',
    encoderId: encoderId.trim().toUpperCase(),
    pin: pin.trim(),
  });
}

export async function pingBackend(settings: AppSettings): Promise<PingResult> {
  return postAuthenticated<PingResult>(settings, {
    action: 'ping',
    encoderName: settings.encoderName,
    geminiApiKey: splitKeys(settings.geminiApiKey)[0], // the pool may hold several keys; Apps Script takes one
  });
}

export async function extractFormWithAI(
  settings: AppSettings,
  imageBase64: string,
  mimeType = 'image/jpeg'
): Promise<ExtractResult> {
  return postAuthenticated<ExtractResult>(settings, {
    action: 'extract',
    imageBase64,
    mimeType,
    geminiApiKey: splitKeys(settings.geminiApiKey)[0], // the pool may hold several keys; Apps Script takes one
  });
}

export async function syncRecordsBatch(
  settings: AppSettings,
  records: ApprovedRecord[]
): Promise<SyncResult> {
  return postAuthenticated<SyncResult>(settings, {
    action: 'sync',
    encoderName: settings.encoderName,
    records,
  });
}
