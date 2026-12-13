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
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import DocumentScanner, {
  ResponseType,
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';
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
  onClearFailedScans: () => void;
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
  onClearFailedScans,
  onGoVerify,
}: ScanScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [capturing, setCapturing] = useState(false);
  const [scanningDocs, setScanningDocs] = useState(false);
  const [importingGallery, setImportingGallery] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [autoCropFrame, setAutoCropFrame] = useState(true);
  const [showCustomSchool, setShowCustomSchool] = useState(false);
  const [showPinDrawer, setShowPinDrawer] = useState(false);
  const cameraRef = useRef<CameraView | null>(null);

  const pinnedCount =
    (batchLock.lockSchool ? 1 : 0) +
    (batchLock.lockSection ? 1 : 0) +
    (batchLock.lockAdviser ? 1 : 0);

  const readyCount = scanQueue.filter((i) => i.status === 'READY').length;
  const extractingCount = scanQueue.filter(
    (i) => i.status === 'EXTRACTING' || i.status === 'QUEUED'
  ).length;
  const failedItems = scanQueue.filter((i) => i.status === 'FAILED');
  const failedCount = failedItems.length;
  const latestError = failedItems[failedItems.length - 1]?.errorMessage || '';

  /**
   * Standardizes any captured/imported document image to crisp Ultra-HD JPEG (1600px, 85%)
   * so small handwritten digits stay razor-sharp for Gemini Vision while keeping uploads fast.
   */
  const optimizeAndEnqueue = async (
    uri: string,
    cropBounds?: { originX: number; originY: number; width: number; height: number }
  ) => {
    const actions: ImageManipulator.Action[] = [];
    if (cropBounds) {
      actions.push({ crop: cropBounds });
    }
    actions.push({ resize: { width: 1600 } });

    const manipulated = await ImageManipulator.manipulateAsync(uri, actions, {
      compress: 0.85,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });

    if (manipulated.base64) {
      onCapturePhoto(manipulated.uri, manipulated.base64);
    }
  };

  /**
   * Option A: Google ML Kit Auto-Edge Document Scanner
   * Live blue paper frame detection, automatic perspective deskew, shadow cleanup, and multi-page sweep.
   */
  const handleAutoDocumentScan = async () => {
    if (scanningDocs) return;
    try {
      setScanningDocs(true);
      const { scannedImages, status } = await DocumentScanner.scanDocument({
        maxNumDocuments: 25,
        croppedImageQuality: 92,
        responseType: ResponseType.ImageFilePath,
      });

      if (status === ScanDocumentResponseStatus.Cancel) {
        return;
      }

      if (scannedImages && scannedImages.length > 0) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        for (const imgPath of scannedImages) {
          const normalizedUri = imgPath.startsWith('file://') ? imgPath : `file://${imgPath}`;
          await optimizeAndEnqueue(normalizedUri);
        }
      }
    } catch (err) {
      Alert.alert(
        'Auto-Edge Scanner Unavailable',
        err instanceof Error
          ? `${err.message}\n\nTip: Use the built-in Framed HD Camera below or Gallery Import.`
          : 'Could not launch ML Kit Document Scanner. Use the built-in camera below.'
      );
    } finally {
      setScanningDocs(false);
    }
  };

  /**
   * Option B: Gallery Multi-Photo Batch Import (works great with vivo's native Ultra HD Document photos!)
   */
  const handleGalleryImport = async () => {
    if (importingGallery) return;
    try {
      setImportingGallery(true);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Allow photo library access to import form photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 30,
        quality: 0.92,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      for (const asset of result.assets) {
        if (asset.uri) {
          await optimizeAndEnqueue(asset.uri);
        }
      }
    } catch (err) {
      Alert.alert(
        'Gallery Import Error',
        err instanceof Error ? err.message : 'Failed to import selected photos.'
      );
    } finally {
      setImportingGallery(false);
    }
  };

  /**
   * Option C: Built-In Framed HD Camera with optional Auto-Crop to the green guide rectangle
   */
  const handleSnap = async () => {
    if (!cameraRef.current || capturing) return;
    try {
      setCapturing(true);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.92,
        skipProcessing: false,
      });
      if (!photo?.uri) return;

      let cropBounds:
        | { originX: number; originY: number; width: number; height: number }
        | undefined;

      // Auto-crop tightly to the inner green paper guide frame (trims 6% margin around desk)
      if (autoCropFrame && photo.width && photo.height) {
        const padX = Math.round(photo.width * 0.05);
        const padY = Math.round(photo.height * 0.05);
        cropBounds = {
          originX: padX,
          originY: padY,
          width: Math.max(100, photo.width - padX * 2),
          height: Math.max(100, photo.height - padY * 2),
        };
      }

      await optimizeAndEnqueue(photo.uri, cropBounds);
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
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* TOP: Live AI Extraction Queue Bar */}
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

          {failedCount > 0 && (
            <View style={styles.errorDetailBox}>
              <Text style={styles.errorDetailText} numberOfLines={4}>
                ⚠ {latestError || 'AI extraction failed. Check Settings -> Test Connection.'}
              </Text>
              <TouchableOpacity onPress={onClearFailedScans}>
                <Text style={styles.clearFailedLink}>Clear Failed</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* ULTRA-HD DOCUMENT SCANNER & GALLERY BATCH IMPORT BAR */}
        <View style={styles.proScanRow}>
          <TouchableOpacity
            style={[styles.autoDocBtn, scanningDocs && styles.disabledBtn]}
            disabled={scanningDocs}
            onPress={handleAutoDocumentScan}
          >
            {scanningDocs ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <>
                <Ionicons name="scan-outline" size={18} color="#ffffff" />
                <View style={styles.flex1}>
                  <Text style={styles.autoDocTitle}>Auto-Edge Doc Scan (HD)</Text>
                  <Text style={styles.autoDocSub}>Auto-crops form • Multi-page sweep</Text>
                </View>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.galleryBtn, importingGallery && styles.disabledBtn]}
            disabled={importingGallery}
            onPress={handleGalleryImport}
          >
            {importingGallery ? (
              <ActivityIndicator color="#1d4ed8" size="small" />
            ) : (
              <>
                <Ionicons name="images-outline" size={18} color="#1d4ed8" />
                <Text style={styles.galleryBtnText}>Gallery</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Built-in Framed HD Camera Viewfinder */}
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
              <CameraView
                ref={cameraRef}
                style={styles.camera}
                facing="back"
                enableTorch={torchOn}
              />

              {/* Top camera controls: Torch + Auto-Crop */}
              <View style={styles.cameraTopControls}>
                <TouchableOpacity
                  style={[styles.camChip, torchOn && styles.camChipActive]}
                  onPress={() => setTorchOn((v) => !v)}
                >
                  <Ionicons
                    name={torchOn ? 'flash' : 'flash-off-outline'}
                    size={14}
                    color={torchOn ? '#0f172a' : '#ffffff'}
                  />
                  <Text style={[styles.camChipText, torchOn && styles.camChipTextActive]}>
                    {torchOn ? 'Light ON' : 'Light'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.camChip, autoCropFrame && styles.camChipGreen]}
                  onPress={() => setAutoCropFrame((v) => !v)}
                >
                  <Ionicons name="crop-outline" size={14} color="#ffffff" />
                  <Text style={styles.camChipText}>
                    {autoCropFrame ? 'Auto-Crop HD' : 'Full Frame'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Paper Alignment Frame Overlay */}
              <View pointerEvents="none" style={styles.frameOverlay}>
                <Text style={styles.frameHint}>Fit Reservation Form inside green frame</Text>
              </View>
            </View>
          )}
        </View>

        {/* Built-in Camera Shutter Button */}
        <TouchableOpacity
          style={[styles.shutterBtn, (!permission?.granted || capturing) && styles.disabledBtn]}
          disabled={!permission?.granted || capturing}
          onPress={handleSnap}
        >
          {capturing ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <View style={styles.shutterInner}>
              <Ionicons name="camera" size={20} color="#ffffff" />
              <Text style={styles.shutterBtnText}>Quick Snap Framed HD</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Smart Per-Field Pin Card (Collapsible — Default is AI Auto-Read!) */}
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.rowBetween}
            onPress={() => setShowPinDrawer((v) => !v)}
          >
            <View style={styles.flex1}>
              <Text style={styles.cardTitle}>
                {pinnedCount === 0
                  ? '✨ AI Auto-Read Mode (No Fields Pinned)'
                  : `🔒 ${pinnedCount} Field${pinnedCount === 1 ? '' : 's'} Pinned`}
              </Text>
              <Text style={styles.mutedText}>
                {pinnedCount === 0
                  ? 'Reads School, Section & Adviser from each paper (safe for mixed stacks).'
                  : 'Tap to change which fields stay pinned vs. AI auto-read.'}
              </Text>
            </View>
            <Ionicons
              name={showPinDrawer ? 'chevron-up' : 'chevron-down'}
              size={20}
              color="#475569"
            />
          </TouchableOpacity>

          {showPinDrawer && (
            <View style={styles.pinDrawerBody}>
              {/* Field 1: School Pin */}
              <View style={styles.pinBlock}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Name of School</Text>
                  <TouchableOpacity
                    style={[styles.pinToggle, batchLock.lockSchool && styles.pinToggleOn]}
                    onPress={() =>
                      onChangeBatchLock({ ...batchLock, lockSchool: !batchLock.lockSchool })
                    }
                  >
                    <Ionicons
                      name={batchLock.lockSchool ? 'lock-closed' : 'lock-open-outline'}
                      size={13}
                      color={batchLock.lockSchool ? '#ffffff' : '#334155'}
                    />
                    <Text
                      style={[
                        styles.pinToggleText,
                        batchLock.lockSchool && styles.pinToggleTextOn,
                      ]}
                    >
                      {batchLock.lockSchool ? 'Pinned' : 'AI Auto-Read'}
                    </Text>
                  </TouchableOpacity>
                </View>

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
                          onChangeBatchLock({
                            ...batchLock,
                            schoolName: school,
                            lockSchool: true,
                          });
                        }}
                      >
                        <Text style={[styles.pillText, active && styles.pillTextActive]}>
                          {school}
                        </Text>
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
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="characters"
                    multiline
                    scrollEnabled={false}
                    value={batchLock.schoolName}
                    onChangeText={(text) =>
                      onChangeBatchLock({
                        ...batchLock,
                        schoolName: text.replace(/\n/g, ' ').toUpperCase(),
                      })
                    }
                  />
                )}
              </View>

              {/* Field 2: Grade / Section Pin */}
              <View style={styles.pinBlock}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Grade / Section</Text>
                  <TouchableOpacity
                    style={[styles.pinToggle, batchLock.lockSection && styles.pinToggleOn]}
                    onPress={() =>
                      onChangeBatchLock({ ...batchLock, lockSection: !batchLock.lockSection })
                    }
                  >
                    <Ionicons
                      name={batchLock.lockSection ? 'lock-closed' : 'lock-open-outline'}
                      size={13}
                      color={batchLock.lockSection ? '#ffffff' : '#334155'}
                    />
                    <Text
                      style={[
                        styles.pinToggleText,
                        batchLock.lockSection && styles.pinToggleTextOn,
                      ]}
                    >
                      {batchLock.lockSection ? 'Pinned' : 'AI Auto-Read'}
                    </Text>
                  </TouchableOpacity>
                </View>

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
                          onPress={() =>
                            onChangeBatchLock({
                              ...batchLock,
                              gradeSection: sec,
                              lockSection: true,
                            })
                          }
                        >
                          <Text style={[styles.pillText, active && styles.pillTextActive]}>
                            ⚡ {sec}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 10 - DIGNITY"
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="characters"
                  value={batchLock.gradeSection}
                  onChangeText={(text) =>
                    onChangeBatchLock({ ...batchLock, gradeSection: text.toUpperCase() })
                  }
                />
              </View>

              {/* Field 3: Adviser Pin */}
              <View style={styles.pinBlock}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Name of Adviser</Text>
                  <TouchableOpacity
                    style={[styles.pinToggle, batchLock.lockAdviser && styles.pinToggleOn]}
                    onPress={() =>
                      onChangeBatchLock({ ...batchLock, lockAdviser: !batchLock.lockAdviser })
                    }
                  >
                    <Ionicons
                      name={batchLock.lockAdviser ? 'lock-closed' : 'lock-open-outline'}
                      size={13}
                      color={batchLock.lockAdviser ? '#ffffff' : '#334155'}
                    />
                    <Text
                      style={[
                        styles.pinToggleText,
                        batchLock.lockAdviser && styles.pinToggleTextOn,
                      ]}
                    >
                      {batchLock.lockAdviser ? 'Pinned' : 'AI Auto-Read'}
                    </Text>
                  </TouchableOpacity>
                </View>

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
                          onPress={() =>
                            onChangeBatchLock({
                              ...batchLock,
                              adviserName: adv,
                              lockAdviser: true,
                            })
                          }
                        >
                          <Text style={[styles.pillText, active && styles.pillTextActive]}>
                            ⚡ {adv}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
                <TextInput
                  style={styles.input}
                  placeholder="ADVISER NAME"
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="characters"
                  value={batchLock.adviserName}
                  onChangeText={(text) =>
                    onChangeBatchLock({ ...batchLock, adviserName: text.toUpperCase() })
                  }
                />
              </View>

              {pinnedCount > 0 && (
                <TouchableOpacity
                  style={styles.unpinAllBtn}
                  onPress={() =>
                    onChangeBatchLock({
                      ...batchLock,
                      lockSchool: false,
                      lockSection: false,
                      lockAdviser: false,
                    })
                  }
                >
                  <Text style={styles.unpinAllText}>Unlock All (Back to AI Auto-Read)</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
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
  errorDetailBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 8,
    gap: 6,
  },
  errorDetailText: { fontSize: 11, color: '#991b1b', fontWeight: '600', lineHeight: 16 },
  clearFailedLink: { fontSize: 11, color: '#dc2626', fontWeight: '800', alignSelf: 'flex-end' },
  proScanRow: { flexDirection: 'row', gap: 8 },
  autoDocBtn: {
    flex: 1,
    backgroundColor: '#0f766e',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  autoDocTitle: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  autoDocSub: { color: '#ccfbf1', fontSize: 11, marginTop: 1 },
  galleryBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  galleryBtnText: { color: '#1d4ed8', fontSize: 11, fontWeight: '800' },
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
  cardTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  pinDrawerBody: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  pinBlock: { gap: 4 },
  pinToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  pinToggleOn: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  pinToggleText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  pinToggleTextOn: { color: '#ffffff' },
  unpinAllBtn: {
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  unpinAllText: { fontSize: 12, fontWeight: '700', color: '#334155' },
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
    height: 335,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    borderWidth: 2,
    borderColor: '#cbd5e1',
  },
  cameraWrapper: { flex: 1, position: 'relative' },
  camera: { flex: 1 },
  cameraTopControls: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  camChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  camChipActive: { backgroundColor: '#fde047' },
  camChipGreen: { backgroundColor: 'rgba(22, 163, 74, 0.85)' },
  camChipText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  camChipTextActive: { color: '#0f172a' },
  frameOverlay: {
    position: 'absolute',
    top: 42,
    bottom: 14,
    left: 16,
    right: 16,
    borderWidth: 2,
    borderColor: 'rgba(34, 197, 94, 0.9)',
    borderRadius: 12,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 8,
  },
  frameHint: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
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
  shutterInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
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
