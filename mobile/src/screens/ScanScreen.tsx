import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import { BatchLockState, ScannedFormItem } from '../types/reservation';

interface ScanScreenProps {
  batchLock: BatchLockState;
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  scanQueue: ScannedFormItem[];
  onChangeBatchLock: (next: BatchLockState) => void;
  onCapturePhoto: (photoUri: string, photoBase64: string) => void;
  onRetryPendingExtractions: () => void;
  onGoVerify: () => void;
}

export function ScanScreen({
  batchLock,
  knownSchools,
  recentAdvisers,
  recentSections,
  scanQueue,
  onChangeBatchLock,
  onCapturePhoto,
  onRetryPendingExtractions,
  onGoVerify,
}: ScanScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [capturing, setCapturing] = useState(false);
  const [showCustomSchool, setShowCustomSchool] = useState(false);
  const cameraRef = useRef<CameraView | null>(null);

  const readyCount = scanQueue.filter((i) => i.status === 'READY').length;
  const extractingCount = scanQueue.filter(
    (i) => i.status === 'EXTRACTING' || i.status === 'QUEUED'
  ).length;
  const failedCount = scanQueue.filter((i) => i.status === 'FAILED').length;

  const handleSnap = async () => {
    if (!cameraRef.current || capturing) return;
    try {
      setCapturing(true);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });
      if (!photo?.uri) return;

      // Compress to ~150KB JPEG for fast Gemini Vision upload even on mobile data
      const manipulated = await ImageManipulator.manipulateAsync(
        photo.uri,
        [{ resize: { width: 1200 } }],
        {
          compress: 0.72,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        }
      );

      if (!manipulated.base64) {
        Alert.alert('Capture Error', 'Could not read image data. Please try again.');
        return;
      }

      onCapturePhoto(manipulated.uri, manipulated.base64);
    } catch (err) {
      Alert.alert(
        'Camera Error',
        err instanceof Error ? err.message : 'Failed to capture form photo.'
      );
    } finally {
      setCapturing(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* TOP: Live AI Extraction Queue Bar (always visible while snapping!) */}
        <View style={styles.statusCard}>
          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text style={styles.statusTitle}>AI Extraction Queue</Text>
              <Text style={styles.statusCounts}>
                <Text style={styles.countReady}>{readyCount} ready</Text>
                {'  •  '}
                <Text style={styles.countExtracting}>{extractingCount} extracting</Text>
                {failedCount > 0 ? (
                  <>
                    {'  •  '}
                    <Text style={styles.countFailed}>{failedCount} failed</Text>
                  </>
                ) : null}
              </Text>
            </View>
            <View style={styles.topBtnRow}>
              {(failedCount > 0 || extractingCount > 0) && (
                <TouchableOpacity style={styles.retryBtn} onPress={onRetryPendingExtractions}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.topVerifyBtn} onPress={onGoVerify}>
                <Text style={styles.topVerifyText}>Verify ({readyCount}) →</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Camera Viewfinder */}
        <View style={styles.cameraBox}>
          {!permission ? (
            <View style={styles.permissionBox}>
              <ActivityIndicator size="large" color="#1d4ed8" />
            </View>
          ) : !permission.granted ? (
            <View style={styles.permissionBox}>
              <Text style={styles.permissionTitle}>Camera Permission Needed</Text>
              <Text style={styles.permissionSub}>
                Grant camera access to rapid-scan Eclaro Academy reservation forms.
              </Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
                <Text style={styles.primaryBtnText}>Allow Camera</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.cameraWrapper}>
              <CameraView ref={cameraRef} style={styles.camera} facing="back" />
              <View pointerEvents="none" style={styles.frameOverlay}>
                <Text style={styles.frameHint}>Align full Reservation Form inside frame</Text>
              </View>
            </View>
          )}
        </View>

        {/* Big Snap Shutter Button */}
        <TouchableOpacity
          style={[styles.shutterBtn, (!permission?.granted || capturing) && styles.disabledBtn]}
          disabled={!permission?.granted || capturing}
          onPress={handleSnap}
        >
          {capturing ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.shutterBtnText}>📷 Snap Form</Text>
          )}
        </TouchableOpacity>

        {/* Classroom Batch Lock Card with Recent School / Section / Adviser 1-Tap Chips */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Classroom Batch Lock</Text>
            <View style={styles.switchRow}>
              <Text style={styles.mutedText}>Lock</Text>
              <Switch
                value={batchLock.enabled}
                onValueChange={(enabled) => onChangeBatchLock({ ...batchLock, enabled })}
              />
            </View>
          </View>

          {/* Recent Schools */}
          <Text style={styles.sectionLabel}>Recent Schools (1-Tap)</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.pillRow}
          >
            {knownSchools.map((school) => {
              const active = batchLock.schoolName === school && !showCustomSchool;
              return (
                <TouchableOpacity
                  key={school}
                  style={[styles.pill, active && styles.pillActive]}
                  onPress={() => {
                    setShowCustomSchool(false);
                    onChangeBatchLock({ ...batchLock, schoolName: school });
                  }}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>{school}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[styles.pill, showCustomSchool && styles.pillActive]}
              onPress={() => setShowCustomSchool(true)}
            >
              <Text style={[styles.pillText, showCustomSchool && styles.pillTextActive]}>
                + Custom School
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {showCustomSchool && (
            <TextInput
              style={styles.input}
              placeholder="NEW SCHOOL NAME (AUTO-CREATES TAB)"
              autoCapitalize="characters"
              value={batchLock.schoolName}
              onChangeText={(text) =>
                onChangeBatchLock({ ...batchLock, schoolName: text.toUpperCase() })
              }
            />
          )}

          {/* Grade / Section + Recent Chips */}
          <View>
            <Text style={styles.sectionLabel}>Grade / Section</Text>
            {recentSections.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.pillRow}
              >
                {recentSections.map((sec) => {
                  const active = batchLock.gradeSection === sec;
                  return (
                    <TouchableOpacity
                      key={sec}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => onChangeBatchLock({ ...batchLock, gradeSection: sec })}
                    >
                      <Text style={[styles.pillText, active && styles.pillTextActive]}>⚡ {sec}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TextInput
              style={styles.input}
              placeholder="e.g. 10 - DIGNITY"
              autoCapitalize="characters"
              value={batchLock.gradeSection}
              onChangeText={(text) =>
                onChangeBatchLock({ ...batchLock, gradeSection: text.toUpperCase() })
              }
            />
          </View>

          {/* Adviser + Recent Adviser Chips */}
          <View>
            <Text style={styles.sectionLabel}>Name of Adviser</Text>
            {recentAdvisers.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.pillRow}
              >
                {recentAdvisers.map((adv) => {
                  const active = batchLock.adviserName === adv;
                  return (
                    <TouchableOpacity
                      key={adv}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => onChangeBatchLock({ ...batchLock, adviserName: adv })}
                    >
                      <Text style={[styles.pillText, active && styles.pillTextActive]}>⚡ {adv}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TextInput
              style={styles.input}
              placeholder="ADVISER NAME"
              autoCapitalize="characters"
              value={batchLock.adviserName}
              onChangeText={(text) =>
                onChangeBatchLock({ ...batchLock, adviserName: text.toUpperCase() })
              }
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 12, gap: 10, paddingBottom: 110 },
  statusCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  statusTitle: { fontSize: 12, fontWeight: '800', color: '#0f172a' },
  statusCounts: { fontSize: 12, color: '#64748b', marginTop: 2 },
  countReady: { color: '#16a34a', fontWeight: '700' },
  countExtracting: { color: '#1d4ed8', fontWeight: '700' },
  countFailed: { color: '#dc2626', fontWeight: '700' },
  topBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  topVerifyBtn: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  topVerifyText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  retryBtn: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  retryBtnText: { color: '#92400e', fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#475569', marginBottom: 4 },
  mutedText: { fontSize: 12, color: '#64748b' },
  pillRow: { flexDirection: 'row', marginBottom: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    marginRight: 6,
  },
  pillActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  pillText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  pillTextActive: { color: '#ffffff' },
  flex1: { flex: 1 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    backgroundColor: '#f8fafc',
    color: '#0f172a',
  },
  cameraBox: {
    height: 330,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    borderWidth: 2,
    borderColor: '#cbd5e1',
  },
  cameraWrapper: { flex: 1, position: 'relative' },
  camera: { flex: 1 },
  frameOverlay: {
    position: 'absolute',
    inset: 16,
    borderWidth: 2,
    borderColor: 'rgba(34, 197, 94, 0.85)',
    borderRadius: 12,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 8,
  },
  frameHint: {
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 10,
  },
  permissionTitle: { fontSize: 16, fontWeight: '700', color: '#ffffff' },
  permissionSub: { fontSize: 12, color: '#cbd5e1', textAlign: 'center' },
  shutterBtn: {
    backgroundColor: '#1d4ed8',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  disabledBtn: { opacity: 0.5 },
  primaryBtn: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
});
