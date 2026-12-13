import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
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
import {
  BatchLockState,
  createEmptyReservation,
  normalizeReservation,
  ReservationData,
  SexValue,
} from '../types/reservation';

interface ManualScreenProps {
  batchLock: BatchLockState;
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  existingLrns: Set<string>;
  onSaveRecord: (data: ReservationData) => void;
}

const AGE_CHIPS = ['15', '16', '17', '18'];

export function ManualScreen({
  batchLock,
  knownSchools,
  recentAdvisers,
  recentSections,
  existingLrns,
  onSaveRecord,
}: ManualScreenProps) {
  const [form, setForm] = useState<ReservationData>(() => createEmptyReservation(batchLock));

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      schoolName: batchLock.lockSchool ? batchLock.schoolName : prev.schoolName,
      gradeSection: batchLock.lockSection ? batchLock.gradeSection : prev.gradeSection,
      adviserName: batchLock.lockAdviser ? batchLock.adviserName : prev.adviserName,
    }));
  }, [batchLock]);

  const updateField = <K extends keyof ReservationData>(key: K, value: ReservationData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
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
      Alert.alert('Missing School', 'Please enter or select a Name of School.');
      return;
    }

    const commit = () => {
      Keyboard.dismiss();
      onSaveRecord(cleaned);
      setForm(createEmptyReservation(batchLock));
    };

    if (cleaned.lrn.length === 12 && existingLrns.has(cleaned.lrn)) {
      Alert.alert(
        'Duplicate LRN Detected',
        `LRN ${cleaned.lrn} is already in your local queue. Save anyway?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save Anyway', onPress: commit },
        ]
      );
      return;
    }

    commit();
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
        <View style={styles.card}>
          <Text style={styles.title}>Offline Turbo Manual Entry</Text>
          <Text style={styles.subtitle}>
            Full-width auto-wrapping inputs — works 100% offline.
          </Text>

          <View style={styles.rowBetween}>
            <Text style={styles.labelBold}>Yes, I consent to Eclaro Academy (RA 10173)</Text>
            <Switch
              value={form.consentChecked}
              onValueChange={(v) => updateField('consentChecked', v)}
            />
          </View>
        </View>

        {/* Student Identity */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Student Identity</Text>

          <View>
            <Text style={styles.label}>Last Name *</Text>
            <TextInput
              style={styles.input}
              placeholder="DELA CRUZ"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.lastName}
              onChangeText={(v) => updateField('lastName', v.replace(/\n/g, ' ').toUpperCase())}
            />
          </View>

          <View>
            <Text style={styles.label}>First Name *</Text>
            <TextInput
              style={styles.input}
              placeholder="JUAN MIGUEL"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.firstName}
              onChangeText={(v) => updateField('firstName', v.replace(/\n/g, ' ').toUpperCase())}
            />
          </View>

          <View>
            <Text style={styles.label}>Middle Name / M.I.</Text>
            <TextInput
              style={styles.input}
              placeholder="REYES"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.middleName}
              onChangeText={(v) => updateField('middleName', v.replace(/\n/g, ' ').toUpperCase())}
            />
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>LRN (12 digits)</Text>
              <Text style={styles.monoCounter}>{form.lrn.length}/12</Text>
            </View>
            <TextInput
              style={[styles.input, styles.mono]}
              placeholder="136515090123"
              placeholderTextColor="#94a3b8"
              keyboardType="number-pad"
              maxLength={12}
              value={form.lrn}
              onChangeText={(v) => updateField('lrn', v.replace(/\D/g, '').slice(0, 12))}
            />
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
                style={[styles.input, styles.ageInput]}
                keyboardType="number-pad"
                maxLength={2}
                placeholder="Age"
                placeholderTextColor="#94a3b8"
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

        {/* Contact & Online */}
        <View style={styles.card}>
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
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.fbName}
              onChangeText={(v) => updateField('fbName', v.replace(/\n/g, ' ').toUpperCase())}
            />
          </View>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Email Address</Text>
              <TouchableOpacity
                onPress={() => {
                  const base = form.email.trim().toLowerCase();
                  if (base && !base.includes('@')) updateField('email', `${base}@gmail.com`);
                }}
              >
                <Text style={styles.shortcut}>⚡ +@gmail.com</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              keyboardType="email-address"
              autoCapitalize="none"
              multiline
              scrollEnabled={false}
              placeholder="student@gmail.com"
              placeholderTextColor="#94a3b8"
              value={form.email}
              onChangeText={(v) => updateField('email', v.replace(/\s+/g, '').toLowerCase())}
            />
          </View>

          <View>
            <Text style={styles.label}>Student's Contact Number</Text>
            <TextInput
              style={[styles.input, styles.mono]}
              keyboardType="phone-pad"
              maxLength={12}
              placeholder="09171234567"
              placeholderTextColor="#94a3b8"
              value={form.studentContact}
              onChangeText={(v) => updateField('studentContact', v.replace(/\D/g, ''))}
            />
          </View>
        </View>

        {/* Guardian */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Guardian Information</Text>

          <View>
            <Text style={styles.label}>Name of Guardian</Text>
            <TextInput
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.guardianName}
              onChangeText={(v) =>
                updateField('guardianName', v.replace(/\n/g, ' ').toUpperCase())
              }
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
              style={[styles.input, styles.mono]}
              keyboardType="phone-pad"
              maxLength={12}
              placeholder="09189876543"
              placeholderTextColor="#94a3b8"
              value={form.guardianContact}
              onChangeText={(v) => updateField('guardianContact', v.replace(/\D/g, ''))}
            />
          </View>
        </View>

        {/* School & Classroom */}
        <View style={styles.card}>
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
              style={styles.schoolPills}
            >
              {knownSchools.map((s) => {
                const active = form.schoolName === s;
                return (
                  <TouchableOpacity
                    key={s}
                    style={[styles.pill, active && styles.pillActive]}
                    onPress={() => updateField('schoolName', s)}
                  >
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>{s}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.schoolName}
              onChangeText={(v) => updateField('schoolName', v.replace(/\n/g, ' ').toUpperCase())}
            />
          </View>

          <View>
            <Text style={styles.label}>Grade / Section</Text>
            {recentSections.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.schoolPills}
              >
                {recentSections.map((sec) => {
                  const active = form.gradeSection === sec;
                  return (
                    <TouchableOpacity
                      key={sec}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => updateField('gradeSection', sec)}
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
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              placeholder="10 - DIGNITY"
              placeholderTextColor="#94a3b8"
              value={form.gradeSection}
              onChangeText={(v) =>
                updateField('gradeSection', v.replace(/\n/g, ' ').toUpperCase())
              }
            />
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
                style={styles.schoolPills}
              >
                {recentAdvisers.map((adv) => {
                  const active = form.adviserName === adv;
                  return (
                    <TouchableOpacity
                      key={adv}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => updateField('adviserName', adv)}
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
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              value={form.adviserName}
              onChangeText={(v) =>
                updateField('adviserName', v.replace(/\n/g, ' ').toUpperCase())
              }
            />
          </View>

          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={() => setForm(createEmptyReservation(batchLock))}
            >
              <Text style={styles.clearBtnText}>Clear</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Text style={styles.saveBtnText}>Save & Next Student →</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 12, gap: 12, paddingBottom: 130 },
  card: {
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
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ageSexRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 4 },
  labelBold: { fontSize: 13, fontWeight: '700', color: '#0f172a', flex: 1 },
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
  schoolPills: { flexDirection: 'row', marginBottom: 6 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    marginRight: 6,
  },
  pillActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  pillText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  pillTextActive: { color: '#ffffff' },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  clearBtn: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  clearBtnText: { fontWeight: '700', color: '#334155', fontSize: 14 },
  saveBtn: {
    flex: 1,
    backgroundColor: '#1d4ed8',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 15 },
});
