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
    if (batchLock.enabled) {
      setForm((prev) => ({
        ...prev,
        schoolName: batchLock.schoolName,
        gradeSection: batchLock.gradeSection,
        adviserName: batchLock.adviserName,
      }));
    }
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
            100% offline fallback. Locked School/Section/Adviser stays filled after each student.
          </Text>

          <View style={styles.rowBetween}>
            <Text style={styles.labelBold}>Yes, I consent to Eclaro Academy (RA 10173)</Text>
            <Switch
              value={form.consentChecked}
              onValueChange={(v) => updateField('consentChecked', v)}
            />
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <Text style={styles.label}>Last Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="DELA CRUZ"
                autoCapitalize="characters"
                value={form.lastName}
                onChangeText={(v) => updateField('lastName', v.toUpperCase())}
              />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.label}>First Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="JUAN"
                autoCapitalize="characters"
                value={form.firstName}
                onChangeText={(v) => updateField('firstName', v.toUpperCase())}
              />
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <Text style={styles.label}>Middle Name / M.I.</Text>
              <TextInput
                style={styles.input}
                placeholder="REYES"
                autoCapitalize="characters"
                value={form.middleName}
                onChangeText={(v) => updateField('middleName', v.toUpperCase())}
              />
            </View>
            <View style={styles.flex1}>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>LRN (12 digits)</Text>
                <Text style={styles.monoCounter}>{form.lrn.length}/12</Text>
              </View>
              <TextInput
                style={[styles.input, styles.mono]}
                placeholder="136515090123"
                keyboardType="number-pad"
                maxLength={12}
                value={form.lrn}
                onChangeText={(v) => updateField('lrn', v.replace(/\D/g, '').slice(0, 12))}
              />
            </View>
          </View>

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
              value={form.fbName}
              onChangeText={(v) => updateField('fbName', v.toUpperCase())}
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
              placeholder="student@gmail.com"
              value={form.email}
              onChangeText={(v) => updateField('email', v.toLowerCase())}
            />
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <Text style={styles.label}>Student Contact</Text>
              <TextInput
                style={[styles.input, styles.mono]}
                keyboardType="phone-pad"
                maxLength={12}
                placeholder="09171234567"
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
                style={[styles.input, styles.mono]}
                keyboardType="phone-pad"
                maxLength={12}
                placeholder="09189876543"
                value={form.guardianContact}
                onChangeText={(v) => updateField('guardianContact', v.replace(/\D/g, ''))}
              />
            </View>
          </View>

          <View>
            <Text style={styles.label}>Name of Guardian</Text>
            <TextInput
              style={styles.input}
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
              placeholder="10 - DIGNITY"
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
              value={form.adviserName}
              onChangeText={(v) => updateField('adviserName', v.toUpperCase())}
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
  content: { padding: 12, paddingBottom: 120 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  title: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 11, fontWeight: '600', color: '#475569', marginBottom: 3 },
  labelBold: { fontSize: 12, fontWeight: '700', color: '#0f172a', flex: 1 },
  monoCounter: { fontSize: 11, fontFamily: 'monospace', color: '#64748b' },
  shortcut: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  twoCol: { flexDirection: 'row', gap: 8 },
  flex1: { flex: 1 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
  },
  mono: { fontFamily: 'monospace' },
  chipRow: { flexDirection: 'row', gap: 5 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  chipActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#ffffff' },
  schoolPills: { flexDirection: 'row', marginBottom: 6 },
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
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  clearBtn: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  clearBtnText: { fontWeight: '700', color: '#334155', fontSize: 13 },
  saveBtn: {
    flex: 1,
    backgroundColor: '#1d4ed8',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
});
