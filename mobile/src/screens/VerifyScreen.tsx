import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  normalizeReservation,
  ReservationData,
  ScannedFormItem,
  SexValue,
  fieldWarnings,
  normalizeSchoolName,
} from '../types/reservation';

interface VerifyScreenProps {
  readyItems: ScannedFormItem[];
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  existingLrns: Set<string>;
  onApprove: (scanId: string, data: ReservationData) => void;
  onSkip: (scanId: string) => void;
  onDiscard: (scanId: string) => void;
  onGoScan: () => void;
}

const AGE_CHIPS = ['15', '16', '17', '18'];
type InputRef = React.ComponentRef<typeof TextInput>;

export function VerifyScreen({
  readyItems,
  knownSchools,
  recentAdvisers,
  recentSections,
  existingLrns,
  onApprove,
  onSkip,
  onDiscard,
  onGoScan,
}: VerifyScreenProps) {
  const { height: screenHeight } = useWindowDimensions();
  const current = readyItems[0];
  const [form, setForm] = useState<ReservationData | null>(current ? current.extracted : null);
  const [zoomVisible, setZoomVisible] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const firstRef = useRef<InputRef>(null);
  const middleRef = useRef<InputRef>(null);
  const lrnRef = useRef<InputRef>(null);
  const ageRef = useRef<InputRef>(null);
  const fbRef = useRef<InputRef>(null);
  const emailRef = useRef<InputRef>(null);
  const studentPhoneRef = useRef<InputRef>(null);
  const guardianRef = useRef<InputRef>(null);
  const guardianPhoneRef = useRef<InputRef>(null);
  const schoolRef = useRef<InputRef>(null);
  const sectionRef = useRef<InputRef>(null);
  const adviserRef = useRef<InputRef>(null);

  const focusNext = (ref?: React.RefObject<InputRef | null>) => {
    if (ref?.current) ref.current.focus();
    else Keyboard.dismiss();
  };

  const handleWrappedTextChange = (
    key: keyof ReservationData,
    raw: string,
    nextRef?: React.RefObject<InputRef | null>,
    transform: 'upper' | 'email' = 'upper'
  ) => {
    const pressedEnter = raw.includes('\n');
    const cleaned =
      transform === 'email'
        ? raw.replace(/\s+/g, '').toLowerCase()
        : raw.replace(/\r?\n/g, '').toUpperCase();
    updateField(key, cleaned as ReservationData[typeof key]);
    if (pressedEnter) focusNext(nextRef);
  };

  const photoHeight = keyboardOpen
    ? 86
    : Math.min(220, Math.max(150, Math.round(screenHeight * 0.24)));

  useEffect(() => {
    setForm(current ? { ...current.extracted } : null);
  }, [current?.id]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (!current || !form) {
    return (
      <View style={styles.emptyBox}>
        <Ionicons name="checkmark-done-circle-outline" size={52} color="#94a3b8" />
        <Text style={styles.emptyTitle}>No Scanned Forms Waiting</Text>
        <Text style={styles.emptySub}>
          Snap paper reservation forms on the Scan tab. Extracted forms will appear here for
          split-screen verification.
        </Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={onGoScan}>
          <Text style={styles.primaryBtnText}>← Go to Scan</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const warnings = fieldWarnings(form);
  const isFlagged = (fieldKey: string) =>
    current.flaggedFields.includes(fieldKey) || fieldKey in warnings;
  const cleanLrnDigits = form.lrn.replace(/\D/g, '');
  const isDuplicateLrn = cleanLrnDigits.length === 12 && existingLrns.has(cleanLrnDigits);
  const typedSchool = form.schoolName.trim().toUpperCase();
  const isNewSchool = Boolean(typedSchool) && !knownSchools.includes(normalizeSchoolName(typedSchool));
  // Paper names a different school than the tab this form will be saved to.
  const paperSchool = current.aiDetected?.schoolName || '';
  const schoolMismatch = Boolean(paperSchool) && paperSchool !== normalizeSchoolName(typedSchool);
  const isQuickApproveReady =
    !schoolMismatch &&
    current.flaggedFields.length === 0 &&
    Object.keys(warnings).length === 0 &&
    !isNewSchool &&
    !isDuplicateLrn &&
    form.consentChecked &&
    Boolean(form.lastName.trim() && form.firstName.trim() && form.schoolName.trim()) &&
    cleanLrnDigits.length === 12;

  const updateField = <K extends keyof ReservationData>(key: K, value: ReservationData[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleApprove = () => {
    const cleaned = normalizeReservation(form);
    if (!cleaned.consentChecked) {
      Alert.alert('Consent Required', 'Please confirm the RA 10173 consent checkbox.');
      return;
    }
    if (!cleaned.lastName || !cleaned.firstName) {
      Alert.alert('Missing Name', 'Last Name and First Name are required.');
      return;
    }
    if (!cleaned.schoolName) {
      Alert.alert('Missing School', 'Name of School is required to route the Google Sheet tab.');
      return;
    }
    Keyboard.dismiss();
    if (schoolMismatch) {
      Alert.alert(
        'Wrong School Tab?',
        `The paper says "${paperSchool}", but you are saving to "${cleaned.schoolName}".`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: `Keep ${cleaned.schoolName}`, onPress: () => onApprove(current.id, cleaned) },
          {
            text: `Save to ${paperSchool}`,
            onPress: () => onApprove(current.id, { ...cleaned, schoolName: paperSchool }),
          },
        ]
      );
      return;
    }
    onApprove(current.id, cleaned);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
    >
      {/* TOP: Responsive Captured Paper Photo */}
      <View style={[styles.photoPane, { height: photoHeight }]}>
        <View style={styles.photoHeader}>
          <Text style={styles.photoTitle} numberOfLines={1}>
            Captured Form ({readyItems.length} left)
          </Text>
          {current.providerUsed ? (
            <Text style={styles.providerBadge} numberOfLines={1}>
              {current.providerUsed}
              {current.durationMs ? ` · ${(current.durationMs / 1000).toFixed(1)}s` : ''}
            </Text>
          ) : null}
          <View
            style={[
              styles.badge,
              schoolMismatch || current.flaggedFields.length > 0 ? styles.badgeWarn : styles.badgeOk,
            ]}
          >
            <Text style={styles.badgeText}>
              {schoolMismatch
                ? '⚠ School Mismatch'
                : current.flaggedFields.length > 0
                  ? `⚠ Check ${current.flaggedFields.length} field(s)`
                  : '✓ High Confidence'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          activeOpacity={0.9}
          style={styles.photoTouch}
          onPress={() => setZoomVisible(true)}
        >
          <Image source={{ uri: current.photoUri }} style={styles.photo} resizeMode="contain" />
          <Text style={styles.zoomHint}>Tap photo to zoom</Text>
        </TouchableOpacity>

        {!keyboardOpen && current.flagReasons.length > 0 && (
          <Text style={styles.flagBanner} numberOfLines={2}>
            ⚠ {current.flagReasons.join(' • ')}
          </Text>
        )}
      </View>

      {/* BOTTOM: Full-Width, Auto-Wrapping Readable Inputs (Zero Left-Right Scrolling!) */}
      <ScrollView
        style={styles.formPane}
        contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* School mismatch: first thing under the photo */}
        {schoolMismatch && (
          <View style={styles.schoolMismatchBanner}>
            <Text style={styles.schoolMismatchText}>
              ⚠ Paper says "{paperSchool}" — Target Tab is "{form.schoolName}"
            </Text>
            <TouchableOpacity
              style={styles.schoolMismatchBtn}
              onPress={() => updateField('schoolName', paperSchool)}
            >
              <Text style={styles.schoolMismatchBtnText}>Use {paperSchool}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Live Duplicate LRN Warning */}
        {isDuplicateLrn && (
          <View style={styles.dupBanner}>
            <Ionicons name="warning" size={18} color="#991b1b" />
            <Text style={styles.dupBannerText}>
              Duplicate LRN ({cleanLrnDigits}) already encoded on this phone! Double-check before approving.
            </Text>
          </View>
        )}

        {/* Green Quick-Approve Card for 100% Clean Scans */}
        {isQuickApproveReady && (
          <TouchableOpacity style={styles.quickApproveCard} onPress={handleApprove}>
            <View style={styles.flex1}>
              <Text style={styles.quickApproveTitle}>✓ Clean Scan — Ready for 1-Tap Approve</Text>
              <Text style={styles.quickApproveSub} numberOfLines={2}>
                {form.lastName}, {form.firstName} • LRN {cleanLrnDigits} • {form.schoolName}
              </Text>
            </View>
            <View style={styles.quickApprovePill}>
              <Text style={styles.quickApprovePillText}>Approve →</Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Section 1: Student Identity */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Student Identity</Text>

          <View style={styles.rowBetween}>
            <Text style={styles.consentLabel}>RA 10173 Data Privacy Consent</Text>
            <Switch
              value={form.consentChecked}
              onValueChange={(v) => updateField('consentChecked', v)}
            />
          </View>

          <View>
            <Text style={styles.label}>Last Name *</Text>
            <TextInput
              style={[styles.input, isFlagged('lastName') && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(firstRef)}
              value={form.lastName}
              onChangeText={(v) => handleWrappedTextChange('lastName', v, firstRef)}
            />
          </View>

          <View>
            <Text style={styles.label}>First Name *</Text>
            <TextInput
              ref={firstRef}
              style={[styles.input, isFlagged('firstName') && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(middleRef)}
              value={form.firstName}
              onChangeText={(v) => handleWrappedTextChange('firstName', v, middleRef)}
            />
          </View>

          <View>
            <Text style={styles.label}>Middle Name / M.I.</Text>
            <TextInput
              ref={middleRef}
              style={[styles.input, isFlagged('middleName') && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(lrnRef)}
              value={form.middleName}
              onChangeText={(v) => handleWrappedTextChange('middleName', v, lrnRef)}
            />
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>LRN Number (12 digits)</Text>
              <Text style={styles.monoCounter}>{form.lrn.replace(/\D/g, '').length}/12</Text>
            </View>
            <TextInput
              ref={lrnRef}
              style={[styles.input, styles.mono, isFlagged('lrn') && styles.flaggedInput]}
              keyboardType="number-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(ageRef)}
              value={form.lrn}
              onChangeText={(v) => updateField('lrn', v.replace(/\D/g, '').slice(0, 12))}
            />
            {warnings.lrn ? <Text style={styles.fieldWarn}>⚠ {warnings.lrn}</Text> : null}
          </View>

          <View>
            <Text style={styles.label}>Age (1-Tap or Type)</Text>
            <View style={styles.chipRow}>
              {AGE_CHIPS.map((age) => {
                const active = form.age === age;
                return (
                  <TouchableOpacity
                    key={age}
                    style={[styles.ageChip, active && styles.chipActive]}
                    onPress={() => updateField('age', age)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{age}</Text>
                  </TouchableOpacity>
                );
              })}
              <TextInput
                ref={ageRef}
                style={[styles.input, styles.ageInput]}
                keyboardType="number-pad"
                maxLength={2}
                placeholder="Age"
                placeholderTextColor="#94a3b8"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => focusNext(fbRef)}
                value={form.age}
                onChangeText={(v) => updateField('age', v.replace(/\D/g, '').slice(0, 2))}
              />
            </View>
          </View>

          <View>
            <Text style={styles.label}>Sex</Text>
            <View style={styles.sexRow}>
              {(
                [
                  { val: 'M' as SexValue, label: 'Male (M)' },
                  { val: 'F' as SexValue, label: 'Female (F)' },
                ]
              ).map((item) => {
                const active = form.sex === item.val;
                return (
                  <TouchableOpacity
                    key={item.val}
                    style={[styles.sexBtn, active && styles.chipActive]}
                    onPress={() => updateField('sex', item.val)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* Section 2: Contact & Online Info */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Contact & Online</Text>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>FB Name</Text>
              <TouchableOpacity
                onPress={() =>
                  updateField('fbName', `${form.firstName} ${form.lastName}`.trim().toUpperCase())
                }
              >
                <Text style={styles.shortcut}>⚡ Same as Full Name</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={fbRef}
              style={[styles.input, isFlagged('fbName') && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(emailRef)}
              value={form.fbName}
              onChangeText={(v) => handleWrappedTextChange('fbName', v, emailRef)}
            />
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Email Address</Text>
              <TouchableOpacity
                onPress={() => {
                  const base = form.email.trim().toLowerCase();
                  if (base && !base.includes('@')) {
                    updateField('email', `${base}@gmail.com`);
                  }
                }}
              >
                <Text style={styles.shortcut}>⚡ +@gmail.com</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={emailRef}
              style={[styles.input, isFlagged('email') && styles.flaggedInput]}
              keyboardType="email-address"
              autoCapitalize="none"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(studentPhoneRef)}
              value={form.email}
              onChangeText={(v) => handleWrappedTextChange('email', v, studentPhoneRef, 'email')}
            />
            {warnings.email ? <Text style={styles.fieldWarn}>⚠ {warnings.email}</Text> : null}
          </View>

          <View>
            <Text style={styles.label}>Student's Contact Number</Text>
            <TextInput
              ref={studentPhoneRef}
              style={[
                styles.input,
                styles.mono,
                isFlagged('studentContact') && styles.flaggedInput,
              ]}
              keyboardType="phone-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(guardianRef)}
              value={form.studentContact}
              onChangeText={(v) => updateField('studentContact', v.replace(/\D/g, ''))}
            />
            {warnings.studentContact ? <Text style={styles.fieldWarn}>⚠ {warnings.studentContact}</Text> : null}
          </View>
        </View>

        {/* Section 3: Guardian Info */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Guardian Information</Text>

          <View>
            <Text style={styles.label}>Name of Guardian</Text>
            <TextInput
              ref={guardianRef}
              style={[styles.input, isFlagged('guardianName') && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(guardianPhoneRef)}
              value={form.guardianName}
              onChangeText={(v) => handleWrappedTextChange('guardianName', v, guardianPhoneRef)}
            />
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Guardian's Contact Number</Text>
              <TouchableOpacity
                onPress={() => updateField('guardianContact', form.studentContact)}
              >
                <Text style={styles.shortcut}>⚡ Same as Student #</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={guardianPhoneRef}
              style={[
                styles.input,
                styles.mono,
                isFlagged('guardianContact') && styles.flaggedInput,
              ]}
              keyboardType="phone-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(schoolRef)}
              value={form.guardianContact}
              onChangeText={(v) => updateField('guardianContact', v.replace(/\D/g, ''))}
            />
            {warnings.guardianContact ? <Text style={styles.fieldWarn}>⚠ {warnings.guardianContact}</Text> : null}
          </View>
        </View>

        {/* Section 4: School & Section */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>School & Classroom</Text>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Name of School (Target Tab) *</Text>
              {knownSchools.length > 0 && (
                <TouchableOpacity onPress={() => updateField('schoolName', knownSchools[0])}>
                  <Text style={styles.shortcut}>⚡ Recent School</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.recentRow}
            >
              {knownSchools.map((s) => {
                const active = form.schoolName === s;
                return (
                  <TouchableOpacity
                    key={s}
                    style={[styles.recentPill, active && styles.recentPillActive]}
                    onPress={() => updateField('schoolName', s)}
                  >
                    <Text style={[styles.recentPillText, active && styles.recentPillTextActive]}>
                      {s}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput
              ref={schoolRef}
              style={[styles.input, (isFlagged('schoolName') || isNewSchool) && styles.flaggedInput]}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(sectionRef)}
              value={form.schoolName}
              onChangeText={(v) => handleWrappedTextChange('schoolName', v, sectionRef)}
            />
            {isNewSchool ? (
              <Text style={styles.newSchoolBanner}>
                ⚠ New school tab will be created — tap a known school pill if this is a typo.
              </Text>
            ) : null}
          </View>

          <View>
            <Text style={styles.label}>Grade / Section</Text>
            {recentSections.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.recentRow}
              >
                {recentSections.map((sec) => {
                  const active = form.gradeSection === sec;
                  return (
                    <TouchableOpacity
                      key={sec}
                      style={[styles.recentPill, active && styles.recentPillActive]}
                      onPress={() => updateField('gradeSection', sec)}
                    >
                      <Text style={[styles.recentPillText, active && styles.recentPillTextActive]}>
                        ⚡ {sec}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TextInput
              ref={sectionRef}
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(adviserRef)}
              value={form.gradeSection}
              onChangeText={(v) => handleWrappedTextChange('gradeSection', v, adviserRef)}
            />
            {current.aiDetected?.gradeSection &&
              current.aiDetected.gradeSection !== form.gradeSection.trim().toUpperCase() && (
                <TouchableOpacity
                  style={styles.mismatchChip}
                  onPress={() => updateField('gradeSection', current.aiDetected!.gradeSection)}
                >
                  <Text style={styles.mismatchText}>
                    📄 Paper says "{current.aiDetected.gradeSection}" — Tap to use
                  </Text>
                </TouchableOpacity>
              )}
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Name of Adviser</Text>
              {recentAdvisers.length > 0 && (
                <TouchableOpacity onPress={() => updateField('adviserName', recentAdvisers[0])}>
                  <Text style={styles.shortcut}>⚡ Recent Adviser</Text>
                </TouchableOpacity>
              )}
            </View>
            {recentAdvisers.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.recentRow}
              >
                {recentAdvisers.map((adv) => {
                  const active = form.adviserName === adv;
                  return (
                    <TouchableOpacity
                      key={adv}
                      style={[styles.recentPill, active && styles.recentPillActive]}
                      onPress={() => updateField('adviserName', adv)}
                    >
                      <Text style={[styles.recentPillText, active && styles.recentPillTextActive]}>
                        ⚡ {adv}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TextInput
              ref={adviserRef}
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onSubmitEditing={() => Keyboard.dismiss()}
              value={form.adviserName}
              onChangeText={(v) => handleWrappedTextChange('adviserName', v)}
            />
            {current.aiDetected?.adviserName &&
              current.aiDetected.adviserName !== form.adviserName.trim().toUpperCase() && (
                <TouchableOpacity
                  style={styles.mismatchChip}
                  onPress={() => updateField('adviserName', current.aiDetected!.adviserName)}
                >
                  <Text style={styles.mismatchText}>
                    📄 Paper says "{current.aiDetected.adviserName}" — Tap to use
                  </Text>
                </TouchableOpacity>
              )}
          </View>
        </View>
      </ScrollView>

      {/* Sticky Approve Bar */}
      <View style={styles.footerBar}>
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() =>
            Alert.alert('Discard Scan?', 'Remove this photo from the verify queue?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Discard', style: 'destructive', onPress: () => onDiscard(current.id) },
            ])
          }
        >
          <Ionicons name="trash-outline" size={18} color="#dc2626" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => onSkip(current.id)}>
          <Text style={styles.secondaryText}>Skip</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.approveBtn} onPress={handleApprove}>
          <Text style={styles.approveText}>✓ Approve & Next →</Text>
        </TouchableOpacity>
      </View>

      {/* Fullscreen Photo Zoom Modal */}
      <Modal visible={zoomVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <Image
            source={{ uri: current.photoUri }}
            style={styles.modalImage}
            resizeMode="contain"
          />
          <TouchableOpacity style={styles.closeModalBtn} onPress={() => setZoomVisible(false)}>
            <Text style={styles.closeModalText}>Close Photo</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
    backgroundColor: '#f1f5f9',
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  photoPane: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
    borderBottomWidth: 2,
    borderBottomColor: '#1d4ed8',
  },
  photoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  photoTitle: { flex: 1, color: '#ffffff', fontSize: 12, fontWeight: '700' },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  badgeWarn: { backgroundColor: '#f59e0b' },
  badgeOk: { backgroundColor: '#16a34a' },
  badgeText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  providerBadge: { flexShrink: 1, color: '#cbd5e1', fontSize: 11, fontWeight: '600' },
  photoTouch: { flex: 1, position: 'relative' },
  photo: { width: '100%', height: '100%', borderRadius: 8 },
  zoomHint: {
    position: 'absolute',
    right: 6,
    bottom: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    color: '#e2e8f0',
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  flagBanner: {
    marginTop: 4,
    backgroundColor: '#fef3c7',
    color: '#92400e',
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  formPane: { flex: 1 },
  formContent: { padding: 12, gap: 12, paddingBottom: 120 },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    gap: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1d4ed8',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  ageSexRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' },
  consentLabel: { fontSize: 13, fontWeight: '700', color: '#0f172a', flex: 1 },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 4 },
  monoCounter: { fontSize: 12, fontFamily: 'monospace', color: '#64748b', fontWeight: '700' },
  shortcut: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },
  flex1: { flex: 1 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 46,
    fontSize: 15,
    lineHeight: 21,
    color: '#0f172a',
    textAlignVertical: 'center',
  },
  fieldWarn: { fontSize: 12, fontWeight: '700', color: '#b45309', marginTop: 4 },
  newSchoolBanner: {
    marginTop: 6,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 8,
    padding: 8,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
  },
  flaggedInput: {
    borderWidth: 2,
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  mono: { fontFamily: 'monospace', letterSpacing: 0.5 },
  chipRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  ageChip: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sexRow: { flexDirection: 'row', gap: 10 },
  sexBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  chipText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#ffffff' },
  ageInput: { flex: 1.2, minHeight: 44, textAlign: 'center', paddingHorizontal: 6 },
  recentRow: { flexDirection: 'row', marginBottom: 6 },
  recentPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    marginRight: 6,
  },
  recentPillActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  recentPillText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  recentPillTextActive: { color: '#ffffff' },
  mismatchChip: {
    marginTop: 6,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  mismatchText: { fontSize: 12, fontWeight: '700', color: '#92400e' },
  schoolMismatchBanner: {
    backgroundColor: '#fef3c7',
    borderWidth: 2,
    borderColor: '#f59e0b',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  schoolMismatchText: { fontSize: 13, fontWeight: '800', color: '#92400e' },
  schoolMismatchBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#f59e0b',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  schoolMismatchBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  dupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fee2e2',
    borderWidth: 1.5,
    borderColor: '#ef4444',
    borderRadius: 12,
    padding: 10,
  },
  dupBannerText: { flex: 1, fontSize: 12, fontWeight: '700', color: '#991b1b' },
  quickApproveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f0fdf4',
    borderWidth: 1.5,
    borderColor: '#22c55e',
    borderRadius: 12,
    padding: 12,
  },
  quickApproveTitle: { fontSize: 13, fontWeight: '800', color: '#14532d' },
  quickApproveSub: { fontSize: 12, color: '#166534', marginTop: 2 },
  quickApprovePill: {
    backgroundColor: '#16a34a',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  quickApprovePillText: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  footerBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  approveBtn: {
    flex: 1,
    backgroundColor: '#16a34a',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalImage: { width: '100%', height: '82%' },
  closeModalBtn: {
    marginTop: 14,
    backgroundColor: '#ffffff',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 999,
  },
  closeModalText: { fontWeight: '700', color: '#0f172a', fontSize: 14 },
});
