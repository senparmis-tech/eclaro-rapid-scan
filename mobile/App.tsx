import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { File } from 'expo-file-system';
import { extractFormWithAI, pingBackend, syncRecordsBatch } from './src/services/api';
import { buildPool, extractWithPool, poolConcurrency } from './src/services/visionPool';
import {
  loadApprovedQueue,
  loadScanQueue,
  loadSettings,
  saveApprovedQueue,
  saveScanQueue,
  saveSettings,
} from './src/services/storage';
import {
  AppSettings,
  ApprovedRecord,
  createEmptyReservation,
  DEFAULT_SETTINGS,
  IS_TEST_BUILD,
  normalizeReservation,
  normalizeSchoolName,
  schoolsFromSheetTabs,
  ReservationData,
  ScannedFormItem,
} from './src/types/reservation';
import { ScanScreen } from './src/screens/ScanScreen';
import { VerifyScreen } from './src/screens/VerifyScreen';
import { ManualScreen } from './src/screens/ManualScreen';
import { QueueScreen } from './src/screens/QueueScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';

type TabKey = 'scan' | 'verify' | 'manual' | 'queue' | 'settings';

function MainApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('scan');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  // Not saved: every app start asks which school stack is being scanned.
  const [selectedSchool, setSelectedSchool] = useState('');
  const [pickingSchool, setPickingSchool] = useState(false);
  const [scanQueue, setScanQueue] = useState<ScannedFormItem[]>([]);
  const [approvedQueue, setApprovedQueue] = useState<ApprovedRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [hydrated, setHydrated] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2600);
  };

  const settingsRef = useRef(settings);
  const approvedQueueRef = useRef(approvedQueue);
  const syncingRef = useRef(syncing);
  const activeExtractionsRef = useRef(0);
  const pendingJobsRef = useRef<Array<{ id: string; base64?: string; photoUri: string }>>([]);
  settingsRef.current = settings;
  approvedQueueRef.current = approvedQueue;
  syncingRef.current = syncing;

  const safeDeletePhoto = (photoUri?: string) => {
    if (!photoUri) return;
    try {
      const f = new File(photoUri);
      if (f.exists) {
        f.delete();
      }
    } catch {
      // Ignore cleanup errors on already-removed cache files
    }
  };

  useEffect(() => {
    (async () => {
      const [s, sq, aq] = await Promise.all([
        loadSettings(),
        loadScanQueue(),
        loadApprovedQueue(),
      ]);
      setSettings(s);
      setScanQueue(sq);
      setApprovedQueue(aq);
      setHydrated(true);
    })();
  }, []);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    if (hydrated) saveScanQueue(scanQueue);
  }, [scanQueue, hydrated]);

  useEffect(() => {
    if (hydrated) saveApprovedQueue(approvedQueue);
  }, [approvedQueue, hydrated]);

  const runExtraction = async (itemId: string, base64Data: string) => {
    const currentSettings = settingsRef.current;
    const useDirectPool = buildPool(currentSettings).length > 0;

    if (!useDirectPool && !currentSettings.webAppUrl.trim()) {
      setScanQueue((prev) =>
        prev.map((i) =>
          i.id === itemId
            ? {
                ...i,
                status: 'FAILED',
                errorMessage: 'Add an AI key in Settings (or a Web App URL) to run AI extraction.',
              }
            : i
        )
      );
      return;
    }

    setScanQueue((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, status: 'EXTRACTING', errorMessage: undefined } : i))
    );

    try {
      const started = Date.now();
      let ex;
      let providerUsed: string;
      if (useDirectPool) {
        const pooled = await extractWithPool(currentSettings, base64Data);
        ex = pooled.extracted;
        providerUsed = pooled.providerUsed;
      } else {
        // No key on the phone: fall back to the slower Apps Script hop.
        const res = await extractFormWithAI(currentSettings, base64Data);
        if (!res.ok || !res.extracted) {
          throw new Error(res.error || 'AI extraction failed.');
        }
        ex = res.extracted;
        providerUsed = 'Apps Script';
      }
      const durationMs = Date.now() - started;
      const rawSchool = (ex.schoolName || '').trim().toUpperCase();
      // Only for Verify's "Paper says ..." chip; the row always goes to the school picked before scanning.
      const aiSchool = normalizeSchoolName(rawSchool);
      const aiSection = (ex.gradeSection || '').trim().toUpperCase();
      const aiAdviser = (ex.adviserName || '').trim().toUpperCase();

      const merged: ReservationData = normalizeReservation({
        consentChecked: ex.consentChecked ?? true,
        lastName: ex.lastName || '',
        firstName: ex.firstName || '',
        middleName: ex.middleName || '',
        lrn: ex.lrn || '',
        age: ex.age || '',
        sex: ex.sex || '',
        fbName: ex.fbName || '',
        email: ex.email || '',
        studentContact: ex.studentContact || '',
        guardianName: ex.guardianName || '',
        guardianContact: ex.guardianContact || '',
        schoolName: '', // set per item below to the school picked when it was captured
        gradeSection: aiSection,
        adviserName: aiAdviser,
      });

      // Fields the cleanup emptied: tell the encoder what was on the paper.
      const extraFlags: string[] = [];
      const extraReasons: string[] = [];
      const rawEmail = String(ex.email || '').trim();
      if (rawEmail && !merged.email) {
        extraFlags.push('email');
        extraReasons.push(`Email line had "${rawEmail}", not an email, so it was left blank`);
      }

      setScanQueue((prev) =>
        prev.map((i) =>
          i.id === itemId
            ? {
                ...i,
                status: 'READY',
                extracted: { ...merged, schoolName: i.extracted.schoolName },
                aiDetected: {
                  schoolName: aiSchool,
                  gradeSection: aiSection,
                  adviserName: aiAdviser,
                },
                flaggedFields: [...(Array.isArray(ex.flaggedFields) ? ex.flaggedFields : []), ...extraFlags],
                flagReasons: [...(Array.isArray(ex.flagReasons) ? ex.flagReasons : []), ...extraReasons],
                providerUsed,
                durationMs,
              }
            : i
        )
      );
    } catch (err) {
      setScanQueue((prev) =>
        prev.map((i) =>
          i.id === itemId
            ? {
                ...i,
                status: 'FAILED',
                errorMessage: err instanceof Error ? err.message : 'Extraction failed.',
              }
            : i
        )
      );
    }
  };

  const drainExtractionQueue = () => {
    while (
      activeExtractionsRef.current < poolConcurrency(settingsRef.current) &&
      pendingJobsRef.current.length > 0
    ) {
      const job = pendingJobsRef.current.shift();
      if (!job) break;
      activeExtractionsRef.current += 1;
      void (async () => {
        try {
          const base64 = job.base64 || (await new File(job.photoUri).base64());
          await runExtraction(job.id, base64);
        } catch (err) {
          setScanQueue((prev) =>
            prev.map((i) =>
              i.id === job.id
                ? {
                    ...i,
                    status: 'FAILED',
                    errorMessage:
                      err instanceof Error ? err.message : 'Could not read photo file.',
                  }
                : i
            )
          );
        } finally {
          activeExtractionsRef.current -= 1;
          drainExtractionQueue();
        }
      })();
    }
  };

  const handleCapturePhoto = (photoUri: string, photoBase64: string) => {
    const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newItem: ScannedFormItem = {
      id,
      photoUri,
      // base64 lives only in the pending job, not in state: dozens of ~300 KB strings in state waste phone memory.
      capturedAt: new Date().toISOString(),
      status: 'QUEUED',
      extracted: createEmptyReservation(selectedSchool),
      flaggedFields: [],
      flagReasons: [],
    };
    setScanQueue((prev) => [...prev, newItem]);
    pendingJobsRef.current.push({ id, base64: photoBase64, photoUri });
    drainExtractionQueue();
  };

  const handleRetryPendingExtractions = async () => {
    const toRetry = scanQueue.filter((i) => i.status === 'FAILED' || i.status === 'QUEUED');
    const queuedIds = new Set(pendingJobsRef.current.map((j) => j.id));
    for (const item of toRetry) {
      if (!queuedIds.has(item.id)) {
        pendingJobsRef.current.push({ id: item.id, photoUri: item.photoUri });
      }
    }
    drainExtractionQueue();
  };

  const syncRecords = async (recordsToSync: ApprovedRecord[], silent = false) => {
    if (recordsToSync.length === 0 || syncingRef.current) return;
    const currentSettings = settingsRef.current;
    if (!currentSettings.webAppUrl.trim()) {
      if (!silent) {
        Alert.alert('Not Connected', 'Set your Google Apps Script Web App URL in Settings first.');
      }
      return;
    }

    syncingRef.current = true;
    setSyncing(true);
    try {
      const res = await syncRecordsBatch(currentSettings, recordsToSync);
      if (!res.ok) {
        throw new Error(res.error || 'Sync failed.');
      }

      setIsOffline(false);
      const syncedSet = new Set(res.syncedIds || []);
      const dupSet = new Set(res.duplicateIds || []);

      setApprovedQueue((prev) =>
        prev.map((rec) => {
          if (syncedSet.has(rec.id)) {
            return { ...rec, syncStatus: 'SYNCED', syncError: undefined, syncedAt: new Date().toISOString() };
          }
          if (dupSet.has(rec.id))
            return { ...rec, syncStatus: 'DUPLICATE', syncError: 'Already exists in sheet', syncedAt: new Date().toISOString() };
          return rec;
        })
      );

      if (res.createdTabs && res.createdTabs.length > 0) {
        setSettings((prev) => ({
          ...prev,
          knownSchools: Array.from(new Set([...prev.knownSchools, ...(res.createdTabs || [])])),
        }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      if (/network|fetch|timeout|offline/i.test(msg)) {
        setIsOffline(true);
      }
      const targetIds = new Set(recordsToSync.map((r) => r.id));
      setApprovedQueue((prev) =>
        prev.map((rec) =>
          targetIds.has(rec.id) ? { ...rec, syncStatus: 'ERROR', syncError: msg } : rec
        )
      );
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  };

  // Auto-sync pending records when app returns to foreground or every 30s while pending > 0
  useEffect(() => {
    if (!hydrated) return;

    const tryAutoSync = () => {
      const s = settingsRef.current;
      if (!s.autoSyncOnApprove || !s.webAppUrl.trim() || syncingRef.current) return;
      const pending = approvedQueueRef.current.filter(
        (r) => r.syncStatus === 'PENDING' || r.syncStatus === 'ERROR'
      );
      if (pending.length > 0) {
        void syncRecords(pending, true);
      }
    };

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        tryAutoSync();
      }
    });

    const intervalId = setInterval(tryAutoSync, 30000);

    return () => {
      appStateSub.remove();
      clearInterval(intervalId);
    };
  }, [hydrated]);

  const prependUnique = (list: string[], value: string, limit = 12): string[] => {
    const clean = (value || '').trim().toUpperCase();
    if (!clean) return list;
    return [clean, ...list.filter((item) => item !== clean)].slice(0, limit);
  };

  const rememberRecents = (data: {
    schoolName?: string;
    adviserName?: string;
    gradeSection?: string;
  }) => {
    setSettings((prev) => ({
      ...prev,
      knownSchools: prependUnique(prev.knownSchools, data.schoolName || '', 20),
      recentAdvisers: prependUnique(prev.recentAdvisers, data.adviserName || '', 12),
      recentSections: prependUnique(prev.recentSections, data.gradeSection || '', 12),
    }));
  };

  const addApprovedRecord = (data: ReservationData) => {
    rememberRecents(data);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const record: ApprovedRecord = {
      ...data,
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      syncStatus: 'PENDING',
    };
    setApprovedQueue((prev) => [record, ...prev]);
    showToast(`✓ Saved ${data.lastName}, ${data.firstName}`);

    if (settings.autoSyncOnApprove && settings.webAppUrl.trim()) {
      void syncRecords([record]);
    }
  };

  const handleApproveScan = (scanId: string, data: ReservationData) => {
    setScanQueue((prev) => {
      const target = prev.find((i) => i.id === scanId);
      if (target) safeDeletePhoto(target.photoUri);
      return prev.filter((i) => i.id !== scanId);
    });
    addApprovedRecord(data);
  };

  const handleSkipScan = (scanId: string) => {
    setScanQueue((prev) => {
      const idx = prev.findIndex((i) => i.id === scanId);
      if (idx === -1) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.push(item);
      return copy;
    });
  };

  const handleDiscardScan = (scanId: string) => {
    setScanQueue((prev) => {
      const target = prev.find((i) => i.id === scanId);
      if (target) safeDeletePhoto(target.photoUri);
      return prev.filter((i) => i.id !== scanId);
    });
  };

  const handleClearFailedScans = () => {
    setScanQueue((prev) => {
      prev.filter((i) => i.status === 'FAILED').forEach((i) => safeDeletePhoto(i.photoUri));
      return prev.filter((i) => i.status !== 'FAILED');
    });
  };

  const handleUpdateRecord = (id: string, data: ReservationData, syncAfterSave: boolean) => {
    const cleaned = normalizeReservation(data);
    rememberRecents(cleaned);
    // Built outside the state updater: React may run updaters later, so a value set inside one isn't ready here.
    const original = approvedQueueRef.current.find((rec) => rec.id === id);
    if (!original) return;
    const updatedRecord: ApprovedRecord = {
      ...original,
      ...cleaned,
      syncStatus: 'PENDING',
      syncError: undefined,
    };
    setApprovedQueue((prev) => prev.map((rec) => (rec.id === id ? updatedRecord : rec)));
    if (syncAfterSave) {
      void syncRecords([updatedRecord]);
    }
  };

  // Android back: return to Scan instead of closing the app; on Scan, default behavior
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeTab === 'scan') return false;
      setActiveTab('scan');
      return true;
    });
    return () => sub.remove();
  }, [activeTab]);

  const readyScans = useMemo(() => scanQueue.filter((i) => i.status === 'READY'), [scanQueue]);
  const pendingSyncRecords = useMemo(
    () => approvedQueue.filter((r) => r.syncStatus === 'PENDING' || r.syncStatus === 'ERROR'),
    [approvedQueue]
  );
  const existingLrns = useMemo(
    () => new Set(approvedQueue.map((r) => r.lrn).filter(Boolean)),
    [approvedQueue]
  );

  const headerSubtitle = selectedSchool
    ? `Target Tab: ${selectedSchool}`
    : 'Choose a school to start scanning';

  /** Replaces the school list with the sheet's live tabs. Returns a short message for the picker. */
  const refreshSchools = async (): Promise<string> => {
    const current = settingsRef.current;
    if (!current.webAppUrl || !(current.jwtToken || current.apiSecret)) {
      return 'Sign in on the Settings tab first.';
    }
    try {
      const res = await pingBackend(current);
      const live = res.ok ? schoolsFromSheetTabs(res.sheets) : [];
      if (!res.ok) return res.error || 'Could not reach the Google Sheet.';
      if (live.length === 0) return 'The Google Sheet has no school tabs yet; kept the current list.';
      setSettings((prev) => ({ ...prev, knownSchools: live }));
      // The picked school was deleted from the sheet: make the encoder choose again.
      setSelectedSchool((cur) => (cur && !live.includes(cur) ? '' : cur));
      return `Updated: ${live.length} school tab(s) from the Google Sheet.`;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not reach the Google Sheet.';
    }
  };

  // Once per app start, quietly match the school list to the live sheet (offline: keep the saved list).
  useEffect(() => {
    if (hydrated) void refreshSchools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  const handleSelectSchool = (school: string) => {
    setSelectedSchool(school);
    setPickingSchool(false);
    if (!settings.knownSchools.includes(school)) rememberRecents({ schoolName: school });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" />

      {/* App Header */}
      <View style={styles.header}>
        <View style={styles.headerTextBox}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle}>Eclaro Rapid Scan</Text>
            {IS_TEST_BUILD && <Text style={styles.testBadge}>TEST</Text>}
          </View>
          <Text style={styles.headerSub} numberOfLines={1}>
            {headerSubtitle}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.headerPill, isOffline && styles.headerPillOffline]}
          onPress={() => void syncRecords(pendingSyncRecords)}
        >
          <Text style={[styles.headerPillText, isOffline && styles.headerPillTextOffline]}>
            {syncing
              ? 'Syncing...'
              : isOffline
                ? `Offline (${pendingSyncRecords.length})`
                : pendingSyncRecords.length > 0
                  ? `${pendingSyncRecords.length} Pending`
                  : '● Synced'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Non-blocking Toast Banner */}
      {toastMsg ? (
        <View style={styles.toastBar}>
          <Text style={styles.toastText} numberOfLines={1}>
            {toastMsg}
          </Text>
        </View>
      ) : null}

      {/* Active Screen */}
      <View style={styles.body}>
        {activeTab === 'scan' && (
          <ScanScreen
            selectedSchool={selectedSchool}
            pickingSchool={pickingSchool}
            onSetPickingSchool={setPickingSchool}
            onRefreshSchools={refreshSchools}
            knownSchools={settings.knownSchools}
            scanQueue={scanQueue}
            onSelectSchool={handleSelectSchool}
            onCapturePhoto={handleCapturePhoto}
            onRetryPendingExtractions={() => void handleRetryPendingExtractions()}
            onClearFailedScans={handleClearFailedScans}
            onGoVerify={() => setActiveTab('verify')}
          />
        )}
        {activeTab === 'verify' && (
          <VerifyScreen
            readyItems={readyScans}
            knownSchools={settings.knownSchools}
            recentAdvisers={settings.recentAdvisers}
            recentSections={settings.recentSections}
            existingLrns={existingLrns}
            onApprove={handleApproveScan}
            onSkip={handleSkipScan}
            onDiscard={handleDiscardScan}
            onGoScan={() => setActiveTab('scan')}
          />
        )}
        {activeTab === 'manual' && (
          <ManualScreen
            selectedSchool={selectedSchool}
            knownSchools={settings.knownSchools}
            recentAdvisers={settings.recentAdvisers}
            recentSections={settings.recentSections}
            existingLrns={existingLrns}
            onSaveRecord={addApprovedRecord}
            onChangeSchool={() => {
              setPickingSchool(true);
              setActiveTab('scan');
            }}
          />
        )}
        {activeTab === 'queue' && (
          <QueueScreen
            records={approvedQueue}
            syncing={syncing}
            knownSchools={settings.knownSchools}
            recentAdvisers={settings.recentAdvisers}
            onSyncNow={() => void syncRecords(pendingSyncRecords)}
            onSyncSingle={(record) => void syncRecords([record])}
            onUpdateRecord={handleUpdateRecord}
            onDeleteRecord={(id) =>
              setApprovedQueue((prev) => prev.filter((r) => r.id !== id))
            }
            onClearSynced={() =>
              setApprovedQueue((prev) =>
                prev.filter((r) => r.syncStatus !== 'SYNCED' && r.syncStatus !== 'DUPLICATE')
              )
            }
          />
        )}
        {activeTab === 'settings' && (
          <SettingsScreen settings={settings} onUpdateSettings={setSettings} />
        )}
      </View>

      {/* Modern Icon Bottom Navigation Bar */}
      <View style={styles.tabBar}>
        {(
          [
            { key: 'scan', label: 'Scan', icon: 'scan-outline', activeIcon: 'scan', badge: 0 },
            {
              key: 'verify',
              label: 'Verify',
              icon: 'checkmark-done-circle-outline',
              activeIcon: 'checkmark-done-circle',
              badge: readyScans.length,
            },
            {
              key: 'manual',
              label: 'Manual',
              icon: 'create-outline',
              activeIcon: 'create',
              badge: 0,
            },
            {
              key: 'queue',
              label: 'Queue',
              icon: 'layers-outline',
              activeIcon: 'layers',
              badge: pendingSyncRecords.length,
            },
            {
              key: 'settings',
              label: 'Settings',
              icon: 'settings-outline',
              activeIcon: 'settings',
              badge: 0,
            },
          ] as Array<{
            key: TabKey;
            label: string;
            icon: keyof typeof Ionicons.glyphMap;
            activeIcon: keyof typeof Ionicons.glyphMap;
            badge: number;
          }>
        ).map((t) => {
          const active = activeTab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              activeOpacity={0.75}
              style={styles.tabItem}
              onPress={() => setActiveTab(t.key)}
            >
              <View style={[styles.tabIconWrap, active && styles.tabIconWrapActive]}>
                <Ionicons
                  name={active ? t.activeIcon : t.icon}
                  size={21}
                  color={active ? '#1d4ed8' : '#64748b'}
                />
                {t.badge > 0 && (
                  <View
                    style={[
                      styles.tabBadge,
                      t.key === 'verify' ? styles.tabBadgeGreen : styles.tabBadgeAmber,
                    ]}
                  >
                    <Text style={styles.tabBadgeText}>{t.badge > 99 ? '99+' : t.badge}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#1d4ed8' },
  header: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTextBox: { flex: 1 },
  headerTitle: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  testBadge: {
    backgroundColor: '#f97316',
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '900',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  headerSub: { color: '#dbeafe', fontSize: 11, marginTop: 1 },
  headerPill: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  headerPillOffline: {
    backgroundColor: '#fef3c7',
  },
  headerPillText: { color: '#1d4ed8', fontSize: 11, fontWeight: '800' },
  headerPillTextOffline: { color: '#92400e' },
  toastBar: {
    backgroundColor: '#15803d',
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignItems: 'center',
  },
  toastText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  body: { flex: 1, backgroundColor: '#f1f5f9' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
    paddingTop: 6,
    paddingBottom: 6,
    paddingHorizontal: 4,
    elevation: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 54,
  },
  tabIconWrap: {
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tabIconWrapActive: {
    backgroundColor: '#dbeafe',
  },
  tabBadge: {
    position: 'absolute',
    top: -2,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeGreen: { backgroundColor: '#16a34a' },
  tabBadgeAmber: { backgroundColor: '#d97706' },
  tabBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  tabLabel: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  tabLabelActive: { color: '#1d4ed8', fontWeight: '800' },
});
