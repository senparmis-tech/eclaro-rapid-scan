import React, { useEffect, useRef, useState } from 'react';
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
  createEmptyReservation,
  normalizeReservation,
  ReservationData,
  SexValue,
} from '../types/reservation';

interface ManualScreenProps {
  selectedSchool: string;
  knownSchools: string[];
  recentAdvisers: string[];
  recentSections: string[];
  existingLrns: Set<string>;
  onSaveRecord: (data: ReservationData) => void;
  onChangeSchool: () => void;
}

const AGE_CHIPS = ['15', '16', '17', '18'];
type InputRef = React.ComponentRef<typeof TextInput>;

// Half-typed form survives switching tabs (cleared only when the app is closed).
let savedDraft: ReservationData | null = null;

export function ManualScreen({
  selectedSchool,
  knownSchools,
  recentAdvisers,
  recentSections,
  existingLrns,
  onSaveRecord,
  onChangeSchool,
}: ManualScreenProps) {
  const [form, setForm] = useState<ReservationData>(
    () => savedDraft ?? createEmptyReservation(selectedSchool)
  );
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    savedDraft = form;
  }, [form]);

  // Ordered input refs for seamless keyboard Next -> field jump
  const lastRef = useRef<InputRef>(null);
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

  // Follow the school picked on the Scan tab, so Manual and Scan target the same tab.
  const [schoolUnlocked, setSchoolUnlocked] = useState(false);
  useEffect(() => {
    if (selectedSchool) setForm((prev) => ({ ...prev, schoolName: selectedSchool }));
    setSchoolUnlocked(false);
  }, [selectedSchool]);
  const schoolLocked = Boolean(selectedSchool) && !schoolUnlocked && form.schoolName === selectedSchool;
  const afterGuardianRef = schoolLocked ? sectionRef : schoolRef;

  const updateField = <K extends keyof ReservationData>(key: K, value: ReservationData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  /**
   * Handles multiline auto-wrapping text inputs while guaranteeing that pressing
   * Next/Done/Enter on ANY Android keyboard immediately advances to the next field.
   */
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
    if (pressedEnter) {
      if (nextRef?.current) {
        nextRef.current.focus();
      } else {
        Keyboard.dismiss();
      }
    }
  };

  const focusNext = (ref?: React.RefObject<InputRef | null>) => {
    if (ref?.current) {
      ref.current.focus();
    } else {
      Keyboard.dismiss();
    }
  };

  /** Moves to the next field once a number field is complete (only while typing forward). */
  const handleDigits = (
    key: 'lrn' | 'age' | 'studentContact' | 'guardianContact',
    raw: string,
    maxLen: number,
    nextRef: React.RefObject<InputRef | null>,
    isComplete: (digits: string) => boolean
  ) => {
    const digits = raw.replace(/\D/g, '').slice(0, maxLen);
    const grew = digits.length > form[key].length;
    updateField(key, digits);
    if (grew && isComplete(digits)) focusNext(nextRef);
  };
  const isPhPhone = (d: string) => d.length === 11 && d.startsWith('09');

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
      onSaveRecord(cleaned);
      // Next form is usually from the same class: keep school, section and adviser.
      setForm({
        ...createEmptyReservation(selectedSchool),
        schoolName: cleaned.schoolName,
        gradeSection: cleaned.gradeSection,
        adviserName: cleaned.adviserName,
      });
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      setTimeout(() => lastRef.current?.focus(), 120);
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

  const isDuplicateLrn = form.lrn.length === 12 && existingLrns.has(form.lrn);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 80}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {selectedSchool ? (
          <View style={styles.targetBar}>
            <View style={styles.flex1}>
              <Text style={styles.targetLabel}>Encoding & Scanning for:</Text>
              <Text style={styles.targetName} numberOfLines={2}>{selectedSchool}</Text>
            </View>
            <TouchableOpacity style={styles.changeBtn} onPress={onChangeSchool}>
              <Text style={styles.changeBtnText}>Change School</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.title}>Offline Turbo Manual Entry</Text>
          <Text style={styles.subtitle}>
            Tap Next to move between fields. LRN, age and phone numbers jump ahead on their own. School, section and adviser stay filled for the next student.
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
              ref={lastRef}
              autoFocus
              style={styles.input}
              placeholder="DELA CRUZ"
              placeholderTextColor="#94a3b8"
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
              style={styles.input}
              placeholder="JUAN MIGUEL"
              placeholderTextColor="#94a3b8"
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
              style={styles.input}
              placeholder="REYES"
              placeholderTextColor="#94a3b8"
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
              <Text style={styles.label}>LRN (12 digits)</Text>
              <Text style={styles.monoCounter}>{form.lrn.length}/12</Text>
            </View>
            <TextInput
              ref={lrnRef}
              style={[styles.input, styles.mono]}
              placeholder="136515090123"
              placeholderTextColor="#94a3b8"
              keyboardType="number-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(ageRef)}
              value={form.lrn}
              onChangeText={(v) => handleDigits('lrn', v, 12, ageRef, (d) => d.length === 12)}
            />
            {isDuplicateLrn && (
              <Text style={styles.dupText}>This LRN is already saved on this phone.</Text>
            )}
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
                onChangeText={(v) => handleDigits('age', v, 2, fbRef, (d) => d.length === 2)}
              />
            </View>
          </View>

          <View>
            <Text style={styles.label}>Sex</Text>
            <View style={styles.sexRow}>
              {[
                { val: 'M' as SexValue, label: 'Male (M)' },
                { val: 'F' as SexValue, label: 'Female (F)' },
              ].map((item) => {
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
                onPress={() => {
                  updateField('fbName', `${form.firstName} ${form.lastName}`.trim().toUpperCase());
                  focusNext(emailRef);
                }}
              >
                <Text style={styles.shortcut}>⚡ Same as Full Name</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={fbRef}
              style={styles.input}
              placeholder="JUAN MIGUEL DELA CRUZ"
              placeholderTextColor="#94a3b8"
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
                  if (base && !base.includes('@')) updateField('email', `${base}@gmail.com`);
                  focusNext(studentPhoneRef);
                }}
              >
                <Text style={styles.shortcut}>⚡ +@gmail.com</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={emailRef}
              style={styles.input}
              keyboardType="email-address"
              autoCapitalize="none"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(studentPhoneRef)}
              placeholder="student@gmail.com"
              placeholderTextColor="#94a3b8"
              value={form.email}
              onChangeText={(v) =>
                handleWrappedTextChange('email', v, studentPhoneRef, 'email')
              }
            />
          </View>

          <View>
            <Text style={styles.label}>Student's Contact Number</Text>
            <TextInput
              ref={studentPhoneRef}
              style={[styles.input, styles.mono]}
              keyboardType="phone-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(guardianRef)}
              placeholder="09171234567"
              placeholderTextColor="#94a3b8"
              value={form.studentContact}
              onChangeText={(v) => handleDigits('studentContact', v, 12, guardianRef, isPhPhone)}
            />
          </View>
        </View>

        {/* Guardian */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Guardian Information</Text>

          <View>
            <Text style={styles.label}>Name of Guardian</Text>
            <TextInput
              ref={guardianRef}
              style={styles.input}
              placeholder="MARIA REYES DELA CRUZ"
              placeholderTextColor="#94a3b8"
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
                onPress={() => {
                  updateField('guardianContact', form.studentContact);
                  focusNext(afterGuardianRef);
                }}
              >
                <Text style={styles.shortcut}>⚡ Same as Student #</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={guardianPhoneRef}
              style={[styles.input, styles.mono]}
              keyboardType="phone-pad"
              maxLength={12}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(afterGuardianRef)}
              placeholder="09189876543"
              placeholderTextColor="#94a3b8"
              value={form.guardianContact}
              onChangeText={(v) => handleDigits('guardianContact', v, 12, afterGuardianRef, isPhPhone)}
            />
          </View>
        </View>

        {/* School & Classroom */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>School & Classroom</Text>

          {schoolLocked ? (
            <View>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>Name of School (Target Tab) *</Text>
                <TouchableOpacity onPress={() => setSchoolUnlocked(true)}>
                  <Text style={styles.shortcut}>Change</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.lockedSchool}>
                <Text style={styles.lockedSchoolText}>🔒 {form.schoolName}</Text>
              </View>
            </View>
          ) : (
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
              ref={schoolRef}
              style={styles.input}
              placeholder="BAGONG SILANGAN HIGH SCHOOL"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(sectionRef)}
              value={form.schoolName}
              onChangeText={(v) => handleWrappedTextChange('schoolName', v, sectionRef)}
            />
          </View>
          )}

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
              ref={sectionRef}
              style={styles.input}
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusNext(adviserRef)}
              placeholder="10 - DIGNITY"
              placeholderTextColor="#94a3b8"
              value={form.gradeSection}
              onChangeText={(v) => handleWrappedTextChange('gradeSection', v, adviserRef)}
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
              ref={adviserRef}
              style={styles.input}
              placeholder="MARIA SANTOS"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              multiline
              scrollEnabled={false}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onSubmitEditing={() => Keyboard.dismiss()}
              value={form.adviserName}
              onChangeText={(v) => handleWrappedTextChange('adviserName', v)}
            />
          </View>
        </View>
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity
          style={styles.clearBtn}
          onPress={() => setForm(createEmptyReservation(selectedSchool))}
        >
          <Text style={styles.clearBtnText}>Clear</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
          <Text style={styles.saveBtnText}>Save & Next Student →</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 12, gap: 12, paddingBottom: 24 },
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
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 4 },
  labelBold: { fontSize: 13, fontWeight: '700', color: '#0f172a', flex: 1 },
  monoCounter: { fontSize: 12, fontFamily: 'monospace', color: '#64748b', fontWeight: '700' },
  shortcut: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },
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
  flex1: { flex: 1 },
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
  lockedSchool: {
    borderWidth: 1,
    borderColor: '#93c5fd',
    backgroundColor: '#eff6ff',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  lockedSchoolText: { fontSize: 14, fontWeight: '800', color: '#1e3a8a' },
  pillText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  pillTextActive: { color: '#ffffff' },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 10,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
  },
  dupText: { fontSize: 12, fontWeight: '700', color: '#dc2626', marginTop: 4 },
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
