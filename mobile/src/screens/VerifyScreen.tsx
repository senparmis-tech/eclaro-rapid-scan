import React, { useEffect, useState } from 'react';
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
  View,
} from 'react-native';
import {
  normalizeReservation,
  ReservationData,
  ScannedFormItem,
  SexValue,
} from '../types/reservation';

interface VerifyScreenProps {
  readyItems: ScannedFormItem[];
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  onApprove: (scanId: string, data: ReservationData) => void;
  onSkip: (scanId: string) => void;
  onDiscard: (scanId: string) => void;
  onGoScan: () => void;
}

const AGE_CHIPS = ['15', '16', '17', '18'];

export function VerifyScreen({
  readyItems,
  knownSchools,
  recentAdvisers,
  recentSections,
  onApprove,
  onSkip,
  onDiscard,
  onGoScan,
}: VerifyScreenProps) {
  const current = readyItems[0];
  const [form, setForm] = useState<ReservationData | null>(current ? current.extracted : null);
  const [zoomVisible, setZoomVisible] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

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
        <Text style={styles.emptyTitle}>No Scanned Forms Waiting</Text>
        <Text style={styles.emptySub}>
          Snap paper reservation forms on the Rapid Scan tab. Extracted forms will appear here
          for 1-tap Split-Screen Verification.
        </Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={onGoScan}>
          <Text style={styles.primaryBtnText}>← Go to Rapid Scan</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isFlagged = (fieldKey: string) => current.flaggedFields.includes(fieldKey);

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
    onApprove(current.id, cleaned);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
    >
      {/* TOP HALF: Captured Paper Photo (auto-compacts while typing so keyboard never blocks inputs!) */}
      <View style={[styles.photoPane, keyboardOpen && styles.photoPaneCompact]}>
        <View style={styles.photoHeader}>
          <Text style={styles.photoTitle}>
            Captured Form ({readyItems.length} left)
          </Text>
          <View
            style={[
              styles.badge,
              current.flaggedFields.length > 0 ? styles.badgeWarn : styles.badgeOk,
            ]}
          >
            <Text style={styles.badgeText}>
              {current.flaggedFields.length > 0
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

      {/* BOTTOM HALF: Pre-filled Extracted Fields + Turbo Shortcuts */}
      <ScrollView
        style={styles.formPane}
        contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.rowBetween}>
          <Text style={styles.consentLabel}>RA 10173 Data Privacy Consent</Text>
          <Switch
            value={form.consentChecked}
            onValueChange={(v) => updateField('consentChecked', v)}
          />
        </View>

        <View style={styles.threeCol}>
          <View style={styles.flex1}>
            <Text style={styles.label}>Last Name *</Text>
            <TextInput
              style={[styles.input, isFlagged('lastName') && styles.flaggedInput]}
              autoCapitalize="characters"
              value={form.lastName}
              onChangeText={(v) => updateField('lastName', v.toUpperCase())}
            />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.label}>First Name *</Text>
            <TextInput
              style={[styles.input, isFlagged('firstName') && styles.flaggedInput]}
              autoCapitalize="characters"
              value={form.firstName}
              onChangeText={(v) => updateField('firstName', v.toUpperCase())}
            />
          </View>
          <View style={styles.flexSmall}>
            <Text style={styles.label}>Middle</Text>
            <TextInput
              style={[styles.input, isFlagged('middleName') && styles.flaggedInput]}
              autoCapitalize="characters"
              value={form.middleName}
              onChangeText={(v) => updateField('middleName', v.toUpperCase())}
            />
          </View>
        </View>

        {/* LRN */}
        <View>
          <View style={styles.rowBetween}>
            <Text style={styles.label}>LRN Number (12 digits)</Text>
            <Text style={styles.monoCounter}>{form.lrn.replace(/\D/g, '').length}/12</Text>
          </View>
          <TextInput
            style={[styles.input, styles.mono, isFlagged('lrn') && styles.flaggedInput]}
            keyboardType="number-pad"
            maxLength={12}
            value={form.lrn}
            onChangeText={(v) => updateField('lrn', v.replace(/\D/g, '').slice(0, 12))}
          />
        </View>

        {/* 1-Tap Age Pills + Sex */}
        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <Text style={styles.label}>Age (1-Tap)</Text>
            <View style={styles.chipRow}>
              {AGE_CHIPS.map((age) => {
                const active = form.age === age;
                return (
                  <TouchableOpacity
                    key={age}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => updateField('age', age)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{age}</Text>
                  </TouchableOpacity>
                );
              })}
              <TextInput
                style={[styles.input, styles.ageInput]}
                keyboardType="number-pad"
                maxLength={2}
                placeholder=".."
                value={form.age}
                onChangeText={(v) => updateField('age', v.replace(/\D/g, '').slice(0, 2))}
              />
            </View>
          </View>

          <View>
            <Text style={styles.label}>Sex</Text>
            <View style={styles.chipRow}>
              {(['M', 'F'] as SexValue[]).map((sx) => {
                const active = form.sex === sx;
                return (
                  <TouchableOpacity
                    key={sx}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => updateField('sex', sx)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{sx}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* FB Name + Same as Full Name */}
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
            style={[styles.input, isFlagged('fbName') && styles.flaggedInput]}
            autoCapitalize="characters"
            value={form.fbName}
            onChangeText={(v) => updateField('fbName', v.toUpperCase())}
          />
        </View>

        {/* Email + @gmail.com shortcut */}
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
            style={[styles.input, isFlagged('email') && styles.flaggedInput]}
            keyboardType="email-address"
            autoCapitalize="none"
            value={form.email}
            onChangeText={(v) => updateField('email', v.toLowerCase())}
          />
        </View>

        {/* Student & Guardian Contacts */}
        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <Text style={styles.label}>Student Contact</Text>
            <TextInput
              style={[
                styles.input,
                styles.mono,
                isFlagged('studentContact') && styles.flaggedInput,
              ]}
              keyboardType="phone-pad"
              maxLength={12}
              value={form.studentContact}
              onChangeText={(v) => updateField('studentContact', v.replace(/\D/g, ''))}
            />
          </View>
          <View style={styles.flex1}>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Guardian Contact</Text>
              <TouchableOpacity
                onPress={() => updateField('guardianContact', form.studentContact)}
              >
                <Text style={styles.shortcut}>⚡ Same</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.input,
                styles.mono,
                isFlagged('guardianContact') && styles.flaggedInput,
              ]}
              keyboardType="phone-pad"
              maxLength={12}
              value={form.guardianContact}
              onChangeText={(v) => updateField('guardianContact', v.replace(/\D/g, ''))}
            />
          </View>
        </View>

        <View>
          <Text style={styles.label}>Name of Guardian</Text>
          <TextInput
            style={[styles.input, isFlagged('guardianName') && styles.flaggedInput]}
            autoCapitalize="characters"
            value={form.guardianName}
            onChangeText={(v) => updateField('guardianName', v.toUpperCase())}
          />
        </View>

        {/* School + 1-Tap Recent Schools */}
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
            style={styles.input}
            autoCapitalize="characters"
            value={form.schoolName}
            onChangeText={(v) => updateField('schoolName', v.toUpperCase())}
          />
        </View>

        {/* Grade / Section + Recent Chips */}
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
            style={styles.input}
            autoCapitalize="characters"
            value={form.gradeSection}
            onChangeText={(v) => updateField('gradeSection', v.toUpperCase())}
          />
        </View>

        {/* Adviser + 1-Tap Recent Advisers */}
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
            style={styles.input}
            autoCapitalize="characters"
            value={form.adviserName}
            onChangeText={(v) => updateField('adviserName', v.toUpperCase())}
          />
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
          <Text style={styles.discardText}>Delete</Text>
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
    padding: 24,
    gap: 12,
    backgroundColor: '#f1f5f9',
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center' },
  primaryBtn: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  photoPane: {
    height: 205,
    backgroundColor: '#0f172a',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
    borderBottomWidth: 2,
    borderBottomColor: '#1d4ed8',
  },
  photoPaneCompact: {
    height: 92,
  },
  photoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  photoTitle: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeWarn: { backgroundColor: '#f59e0b' },
  badgeOk: { backgroundColor: '#16a34a' },
  badgeText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  photoTouch: { flex: 1, position: 'relative' },
  photo: { width: '100%', height: '100%', borderRadius: 8 },
  zoomHint: {
    position: 'absolute',
    right: 6,
    bottom: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    color: '#e2e8f0',
    fontSize: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  flagBanner: {
    marginTop: 4,
    backgroundColor: '#fef3c7',
    color: '#92400e',
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  formPane: { flex: 1 },
  formContent: { padding: 12, gap: 10, paddingBottom: 110 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  consentLabel: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  label: { fontSize: 11, fontWeight: '600', color: '#475569', marginBottom: 3 },
  monoCounter: { fontSize: 11, fontFamily: 'monospace', color: '#64748b' },
  shortcut: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  threeCol: { flexDirection: 'row', gap: 6 },
  twoCol: { flexDirection: 'row', gap: 8 },
  flex1: { flex: 1 },
  flexSmall: { flex: 0.7 },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
  },
  flaggedInput: {
    borderWidth: 2,
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  mono: { fontFamily: 'monospace' },
  chipRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  chipActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#ffffff' },
  ageInput: { width: 44, textAlign: 'center', paddingHorizontal: 4 },
  recentRow: { flexDirection: 'row', marginBottom: 6 },
  recentPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    marginRight: 6,
  },
  recentPillActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  recentPillText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  recentPillTextActive: { color: '#ffffff' },
  footerBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
  },
  secondaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  secondaryText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  discardText: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  approveBtn: {
    flex: 1,
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  approveText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalImage: { width: '100%', height: '82%' },
  closeModalBtn: {
    marginTop: 14,
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
  },
  closeModalText: { fontWeight: '700', color: '#0f172a' },
});
