import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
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
import { DEFAULT_SCHOOLS, normalizeSchoolName, ScannedFormItem } from '../types/reservation';

interface ScanScreenProps {
  selectedSchool: string;
  pickingSchool: boolean;
  onSetPickingSchool: (v: boolean) => void;
  onRefreshSchools: () => Promise<string>;
  knownSchools: string[];
  scanQueue: ScannedFormItem[];
  onSelectSchool: (school: string) => void;
  onCapturePhoto: (photoUri: string, photoBase64: string) => void;
  onRetryPendingExtractions: () => void;
  onClearFailedScans: () => void;
  onGoVerify: () => void;
}

export function ScanScreen({
  selectedSchool,
  pickingSchool: picking,
  onSetPickingSchool: setPicking,
  onRefreshSchools,
  knownSchools,
  scanQueue,
  onSelectSchool,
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
  const [showQueue, setShowQueue] = useState(false);
  const [zoomUri, setZoomUri] = useState('');
  const [now, setNow] = useState(Date.now());
  const [customSchool, setCustomSchool] = useState('');
  const cameraRef = useRef<CameraView | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState('');
  // knownSchools starts as the 3 defaults and is replaced by the sheet's live tabs once connected.
  const schoolChoices = knownSchools.length ? knownSchools : DEFAULT_SCHOOLS;

  const handleRefreshSchools = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshMsg('');
    setRefreshMsg(await onRefreshSchools());
    setRefreshing(false);
  };

  const readyCount = scanQueue.filter((i) => i.status === 'READY').length;
  const extractingCount = scanQueue.filter(
    (i) => i.status === 'EXTRACTING' || i.status === 'QUEUED'
  ).length;
  const failedItems = scanQueue.filter((i) => i.status === 'FAILED');
  const failedCount = failedItems.length;
  const latestError = failedItems[failedItems.length - 1]?.errorMessage || '';

  // 1s timer only while the queue viewer is open; it reads local state and photos, never the AI.
  useEffect(() => {
    if (!showQueue) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [showQueue]);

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

  const chooseSchool = (school: string) => {
    void Haptics.selectionAsync();
    setPicking(false);
    setCustomSchool('');
    onSelectSchool(school);
  };

  const handleAddSchool = () => {
    const typed = customSchool.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!typed) return;
    // Same cleanup as the Google Sheet, so "BSHS" or "Batasan HS" can't start a second tab.
    const name = normalizeSchoolName(typed).replace(/[[\]*?/\\:]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!name) {
      Alert.alert('That looks like a grade', `"${typed}" is a grade or section, not a school name.`);
      return;
    }
    const known = schoolChoices.find((s) => s === name);
    if (known) {
      chooseSchool(known);
      return;
    }
    Alert.alert(
      'Create a new school tab?',
      `"${name}" is not in the list. Scanned forms will go to a NEW Google Sheet tab with this exact name.\n\nCheck the spelling first.`,
      [
        { text: 'Fix spelling', style: 'cancel' },
        { text: 'Yes, use it', onPress: () => chooseSchool(name) },
      ]
    );
  };

  if (!selectedSchool || picking) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
      >
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.pickerContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.pickerTop}>
            <Text style={[styles.pickerTitle, styles.flex1]}>Scanning Reservation Forms for Which School?</Text>
            <TouchableOpacity
              style={[styles.refreshBtn, refreshing && styles.disabledBtn]}
              disabled={refreshing}
              onPress={handleRefreshSchools}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color="#1d4ed8" />
              ) : (
                <Text style={styles.refreshBtnText}>↻ Refresh</Text>
              )}
            </TouchableOpacity>
          </View>
          <Text style={styles.pickerSub}>Every scanned form will land in this exact Google Sheet tab.</Text>
          {refreshMsg ? <Text style={styles.refreshMsg}>{refreshMsg}</Text> : null}

          {schoolChoices.map((school) => {
            const active = school === selectedSchool;
            return (
              <TouchableOpacity
                key={school}
                style={[styles.schoolBtn, active && styles.schoolBtnActive]}
                onPress={() => chooseSchool(school)}
              >
                <Ionicons name="school-outline" size={22} color={active ? '#ffffff' : '#1d4ed8'} />
                <Text style={[styles.schoolBtnText, active && styles.schoolBtnTextActive]}>{school}</Text>
                <Ionicons name="chevron-forward" size={20} color={active ? '#ffffff' : '#94a3b8'} />
              </TouchableOpacity>
            );
          })}

          <View style={styles.addSchoolBox}>
            <Text style={styles.sectionLabel}>+ Add Another School</Text>
            <TextInput
              style={styles.input}
              placeholder="FULL SCHOOL NAME, e.g. COMMONWEALTH HIGH SCHOOL"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={handleAddSchool}
              value={customSchool}
              onChangeText={(t) => setCustomSchool(t.toUpperCase())}
            />
            <TouchableOpacity
              style={[styles.addSchoolBtn, !customSchool.trim() && styles.disabledBtn]}
              disabled={!customSchool.trim()}
              onPress={handleAddSchool}
            >
              <Text style={styles.addSchoolBtnText}>Use This School</Text>
            </TouchableOpacity>
          </View>

          {selectedSchool ? (
            <TouchableOpacity style={styles.cancelPick} onPress={() => setPicking(false)}>
              <Text style={styles.cancelPickText}>Keep scanning for {selectedSchool}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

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
        {/* Target school: every scan from here goes to this tab */}
        <View style={styles.targetBar}>
          <Ionicons name="school" size={18} color="#1d4ed8" />
          <View style={styles.flex1}>
            <Text style={styles.targetLabel}>Scanning for:</Text>
            <Text style={styles.targetName} numberOfLines={2}>{selectedSchool}</Text>
          </View>
          <TouchableOpacity style={styles.changeBtn} onPress={() => setPicking(true)}>
            <Text style={styles.changeBtnText}>Change School</Text>
          </TouchableOpacity>
        </View>

        {/* TOP: Live AI Extraction Queue Bar (tap to see each form) */}
        <TouchableOpacity
          activeOpacity={0.8}
          style={styles.statusCard}
          onPress={() => setShowQueue(true)}
        >
          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text style={styles.statusTitle}>AI Extraction Queue  ›</Text>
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
        </TouchableOpacity>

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
                <Ionicons name="scan-outline" size={34} color="#ffffff" />
                <View style={styles.flex1}>
                  <Text style={styles.autoDocTitle}>Auto-Edge Doc Scan (HD)</Text>
                  <Text style={styles.autoDocSub}>Fastest & sharpest • Auto-crops • Multi-page sweep</Text>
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
                <Ionicons name="images-outline" size={26} color="#1d4ed8" />
                <Text style={styles.galleryBtnText}>Gallery</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.fallbackLabel}>Or use the built-in camera</Text>

        {/* Built-in Framed HD Camera Viewfinder (fallback) */}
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

      </ScrollView>

      {/* Queue viewer: local photos and status only */}
      <Modal visible={showQueue} animationType="slide" onRequestClose={() => setShowQueue(false)}>
        <View style={styles.queueModal}>
          <View style={styles.queueHeader}>
            <Text style={styles.queueTitle}>Forms in AI Queue ({scanQueue.length})</Text>
            <TouchableOpacity onPress={() => setShowQueue(false)}>
              <Ionicons name="close" size={26} color="#0f172a" />
            </TouchableOpacity>
          </View>
          <FlatList
            data={[...scanQueue].reverse()}
            extraData={now}
            keyExtractor={(i) => i.id}
            contentContainerStyle={styles.queueList}
            ListEmptyComponent={<Text style={styles.queueEmpty}>No forms in the queue.</Text>}
            renderItem={({ item }) => {
              const secs = Math.max(0, Math.floor((now - Date.parse(item.capturedAt)) / 1000));
              const name = [item.extracted.lastName, item.extracted.firstName].filter(Boolean).join(', ');
              return (
                <View style={styles.queueRow}>
                  <TouchableOpacity onPress={() => setZoomUri(item.photoUri)}>
                    <Image source={{ uri: item.photoUri }} style={styles.thumb} />
                  </TouchableOpacity>
                  <View style={styles.flex1}>
                    <View style={[styles.badge, styles[`badge${item.status}`]]}>
                      <Text style={styles.badgeText}>{item.status}</Text>
                    </View>
                    {item.status === 'QUEUED' || item.status === 'EXTRACTING' ? (
                      <Text style={styles.queueMeta}>{secs}s...</Text>
                    ) : item.status === 'READY' ? (
                      <Text style={styles.queueMeta} numberOfLines={1}>
                        {name || 'Read'}{item.durationMs ? ` • ${(item.durationMs / 1000).toFixed(1)}s` : ''}
                      </Text>
                    ) : (
                      <Text style={styles.queueError} numberOfLines={2}>{item.errorMessage || 'Failed'}</Text>
                    )}
                    <Text style={styles.queueSchool} numberOfLines={1}>{item.extracted.schoolName}</Text>
                  </View>
                </View>
              );
            }}
          />
        </View>
      </Modal>

      <Modal visible={Boolean(zoomUri)} transparent animationType="fade" onRequestClose={() => setZoomUri('')}>
        <TouchableOpacity activeOpacity={1} style={styles.zoomBg} onPress={() => setZoomUri('')}>
          {zoomUri ? <Image source={{ uri: zoomUri }} style={styles.zoomImg} resizeMode="contain" /> : null}
          <Text style={styles.zoomHint}>Tap anywhere to close</Text>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 12, gap: 10, paddingBottom: 110 },
  pickerContent: { padding: 16, gap: 10, paddingBottom: 110 },
  pickerTitle: { fontSize: 20, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  pickerSub: { fontSize: 13, color: '#475569', marginBottom: 6 },
  pickerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  refreshBtn: {
    borderWidth: 1,
    borderColor: '#1d4ed8',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    minWidth: 84,
    alignItems: 'center',
    marginTop: 4,
  },
  refreshBtnText: { color: '#1d4ed8', fontSize: 12, fontWeight: '800' },
  refreshMsg: { fontSize: 12, color: '#0f766e', fontWeight: '700' },
  schoolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#bfdbfe',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 18,
  },
  schoolBtnActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  schoolBtnText: { flex: 1, fontSize: 16, fontWeight: '800', color: '#0f172a' },
  schoolBtnTextActive: { color: '#ffffff' },
  addSchoolBox: {
    marginTop: 10,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  addSchoolBtn: {
    backgroundColor: '#0f172a',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  addSchoolBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  cancelPick: { alignItems: 'center', paddingVertical: 12 },
  cancelPickText: { color: '#1d4ed8', fontSize: 13, fontWeight: '700' },
  targetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  targetLabel: { fontSize: 11, fontWeight: '700', color: '#475569' },
  targetName: { fontSize: 14, fontWeight: '800', color: '#1e3a8a' },
  changeBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#1d4ed8',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  changeBtnText: { color: '#1d4ed8', fontSize: 12, fontWeight: '800' },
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
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  autoDocTitle: { color: '#ffffff', fontSize: 17, fontWeight: '800' },
  autoDocSub: { color: '#ccfbf1', fontSize: 12, marginTop: 3 },
  fallbackLabel: { fontSize: 12, fontWeight: '700', color: '#64748b', marginTop: 6 },
  queueModal: { flex: 1, backgroundColor: '#f1f5f9' },
  queueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  queueTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  queueList: { padding: 12, gap: 8 },
  queueEmpty: { textAlign: 'center', color: '#64748b', marginTop: 30 },
  queueRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  thumb: { width: 60, height: 80, borderRadius: 6, backgroundColor: '#e2e8f0' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeQUEUED: { backgroundColor: '#e2e8f0' },
  badgeEXTRACTING: { backgroundColor: '#dbeafe' },
  badgeREADY: { backgroundColor: '#dcfce7' },
  badgeFAILED: { backgroundColor: '#fee2e2' },
  badgeText: { fontSize: 10, fontWeight: '800', color: '#0f172a' },
  queueMeta: { fontSize: 13, fontWeight: '700', color: '#1d4ed8', marginTop: 4 },
  queueError: { fontSize: 12, color: '#b91c1c', marginTop: 4 },
  queueSchool: { fontSize: 11, color: '#64748b', marginTop: 2 },
  zoomBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center' },
  zoomImg: { width: '100%', height: '90%' },
  zoomHint: { color: '#cbd5e1', textAlign: 'center', fontSize: 12 },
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
  galleryBtnText: { color: '#1d4ed8', fontSize: 13, fontWeight: '800' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#475569', marginBottom: 4 },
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
    height: 280,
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
