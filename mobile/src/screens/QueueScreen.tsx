import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { buildCsvBackup } from '../services/storage';
import {
  ApprovedRecord,
  normalizeReservation,
  ReservationData,
  SexValue,
  timeAgo,
} from '../types/reservation';

function syncLine(r: ApprovedRecord, now: number): string {
  if (r.syncStatus === 'SYNCED') return r.syncedAt ? `Synced ${timeAgo(r.syncedAt, now)}` : 'Synced';
  if (r.syncStatus === 'DUPLICATE') return r.syncedAt ? `Checked ${timeAgo(r.syncedAt, now)}` : '';
  return `Saved ${timeAgo(r.createdAt, now)} · ${r.syncStatus === 'ERROR' ? 'Error' : 'Pending'}`;
}

interface QueueScreenProps {
  records: ApprovedRecord[];
  syncing: boolean;
  knownSchools: string[];
  recentAdvisers: string[];
  onSyncNow: () => void;
  onSyncSingle: (record: ApprovedRecord) => void;
  onUpdateRecord: (id: string, data: ReservationData, syncAfterSave: boolean) => void;
  onDeleteRecord: (id: string) => void;
  onClearSynced: () => void;
}

const AGE_CHIPS = ['15', '16', '17', '18'];

export function QueueScreen({
  records,
  syncing,
  knownSchools,
  recentAdvisers,
  onSyncNow,
  onSyncSingle,
  onUpdateRecord,
  onDeleteRecord,
  onClearSynced,
}: QueueScreenProps) {
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'SYNCED'>('ALL');
  // Refresh "x mins ago" every 30s; this screen only exists while the Queue tab is open.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<ReservationData | null>(null);

  const selectedRecord = records.find((r) => r.id === selectedId) || null;

  const pendingCount = records.filter(
    (r) => r.syncStatus === 'PENDING' || r.syncStatus === 'ERROR'
  ).length;
  const syncedCount = records.filter(
    (r) => r.syncStatus === 'SYNCED' || r.syncStatus === 'DUPLICATE'
  ).length;

  const filtered = records.filter((r) => {
    if (filter === 'PENDING') return r.syncStatus === 'PENDING' || r.syncStatus === 'ERROR';
    if (filter === 'SYNCED') return r.syncStatus === 'SYNCED' || r.syncStatus === 'DUPLICATE';
    return true;
  });

  const openDetails = (id: string) => {
    setEditing(false);
    setEditForm(null);
    setSelectedId(id);
  };

  const closeDetails = () => {
    setEditing(false);
    setEditForm(null);
    setSelectedId(null);
  };

  const startEditing = (rec: ApprovedRecord) => {
    setEditForm({
      consentChecked: rec.consentChecked,
      lastName: rec.lastName,
      firstName: rec.firstName,
      middleName: rec.middleName,
      lrn: rec.lrn,
      age: rec.age,
      sex: rec.sex,
      fbName: rec.fbName,
      email: rec.email,
      studentContact: rec.studentContact,
      guardianName: rec.guardianName,
      guardianContact: rec.guardianContact,
      schoolName: rec.schoolName,
      gradeSection: rec.gradeSection,
      adviserName: rec.adviserName,
    });
    setEditing(true);
  };

  const updateEditField = <K extends keyof ReservationData>(
    key: K,
    value: ReservationData[K]
  ) => {
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const saveEdit = (syncAfterSave: boolean) => {
    if (!selectedRecord || !editForm) return;
    const cleaned = normalizeReservation(editForm);
    if (!cleaned.lastName || !cleaned.firstName) {
      Alert.alert('Missing Name', 'Last Name and First Name are required.');
      return;
    }
    if (!cleaned.schoolName) {
      Alert.alert('Missing School', 'Name of School is required.');
      return;
    }
    onUpdateRecord(selectedRecord.id, cleaned, syncAfterSave);
    setEditing(false);
    setEditForm(null);
  };

  const handleExportCsv = async () => {
    if (records.length === 0) {
      Alert.alert('Nothing to Export', 'Encode or approve at least one student first.');
      return;
    }
    try {
      setExporting(true);
      const csv = buildCsvBackup(records);
      const file = new File(Paths.cache, `eclaro_backup_${Date.now()}.csv`);
      file.write(csv);

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert('Saved', `CSV written to ${file.uri}`);
        return;
      }
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        dialogTitle: 'Export Eclaro Reservations CSV Backup',
      });
    } catch (err) {
      Alert.alert('Export Error', err instanceof Error ? err.message : 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const getBadgeStyle = (status: ApprovedRecord['syncStatus']) => {
    if (status === 'SYNCED') return styles.badgeSynced;
    if (status === 'DUPLICATE') return styles.badgeDup;
    if (status === 'ERROR') return styles.badgeError;
    return styles.badgePending;
  };

  return (
    <View style={styles.container}>
      {/* Stats Row */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Pending</Text>
          <Text style={[styles.statValue, { color: '#d97706' }]}>{pendingCount}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Synced</Text>
          <Text style={[styles.statValue, { color: '#16a34a' }]}>{syncedCount}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Total</Text>
          <Text style={styles.statValue}>{records.length}</Text>
        </View>
      </View>

      {/* Primary Action Buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.syncBtn, syncing && styles.disabledBtn]}
          disabled={syncing}
          onPress={onSyncNow}
        >
          {syncing ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.syncBtnText}>
              {pendingCount > 0 ? `Sync ${pendingCount} Pending Now` : 'Sync to Google Sheets'}
            </Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.csvBtn}
          disabled={exporting}
          onPress={handleExportCsv}
        >
          <Text style={styles.csvBtnText}>{exporting ? '...' : 'CSV Backup'}</Text>
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterRow}>
        {(['ALL', 'PENDING', 'SYNCED'] as const).map((tab) => {
          const active = filter === tab;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.filterTab, active && styles.filterTabActive]}
              onPress={() => setFilter(tab)}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>{tab}</Text>
            </TouchableOpacity>
          );
        })}
        {syncedCount > 0 && (
          <TouchableOpacity
            style={styles.clearSyncedBtn}
            onPress={() =>
              Alert.alert(
                'Clear Synced History?',
                'This only clears synced entries from your phone. Google Sheets rows stay safe.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Clear', style: 'destructive', onPress: onClearSynced },
                ]
              )
            }
          >
            <Text style={styles.clearSyncedText}>Clear Synced</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Tappable List */}
      <FlatList
        data={filtered}
        extraData={now}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No records in this view yet.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            activeOpacity={0.75}
            style={styles.itemCard}
            onPress={() => openDetails(item.id)}
          >
            <View style={styles.itemMain}>
              <Text style={styles.itemName}>
                {item.lastName}, {item.firstName} {item.middleName}
              </Text>
              <Text style={styles.itemSub}>
                {item.schoolName} {item.gradeSection ? `• ${item.gradeSection}` : ''}
              </Text>
              <Text style={styles.itemMeta}>
                LRN: {item.lrn || '—'} • Tel: {item.studentContact || '—'}
              </Text>
              {item.syncError ? (
                <Text style={styles.errorText}>{item.syncError}</Text>
              ) : null}
            </View>

            <View style={styles.itemRight}>
              <Text style={styles.agoText}>{syncLine(item, now)}</Text>
              <View style={[styles.statusBadge, getBadgeStyle(item.syncStatus)]}>
                <Text style={styles.statusText}>{item.syncStatus}</Text>
              </View>
              <Text style={styles.viewLink}>View ›</Text>
            </View>
          </TouchableOpacity>
        )}
      />

      {/* Full Student Details + Inline Edit Modal */}
      <Modal
        visible={Boolean(selectedRecord)}
        transparent
        animationType="slide"
        onRequestClose={closeDetails}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'ios' ? 20 : 0}
        >
          <View style={styles.modalSheet}>
            {selectedRecord && !editing && (
              <>
                <View style={styles.modalHeader}>
                  <View style={styles.flex1}>
                    <Text style={styles.modalTitle}>
                      {selectedRecord.lastName}, {selectedRecord.firstName}{' '}
                      {selectedRecord.middleName}
                    </Text>
                    <Text style={styles.modalTime}>
                      Encoded: {new Date(selectedRecord.createdAt).toLocaleString()}
                    </Text>
                  </View>
                  <View style={[styles.statusBadge, getBadgeStyle(selectedRecord.syncStatus)]}>
                    <Text style={styles.statusText}>{selectedRecord.syncStatus}</Text>
                  </View>
                </View>

                {selectedRecord.syncError ? (
                  <View style={styles.modalErrorBox}>
                    <Text style={styles.modalErrorText}>{selectedRecord.syncError}</Text>
                  </View>
                ) : null}

                <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
                  <DetailRow label="A • Last Name" value={selectedRecord.lastName} />
                  <DetailRow label="B • First Name" value={selectedRecord.firstName} />
                  <DetailRow label="C • Middle Name" value={selectedRecord.middleName} />
                  <DetailRow label="D • LRN Number" value={selectedRecord.lrn} mono />
                  <DetailRow
                    label="E / F • Age & Sex"
                    value={`${selectedRecord.age || '—'} / ${selectedRecord.sex || '—'}`}
                  />
                  <DetailRow label="G • FB Name" value={selectedRecord.fbName} />
                  <DetailRow label="H • Email Address" value={selectedRecord.email} />
                  <DetailRow
                    label="I • Student's Contact"
                    value={selectedRecord.studentContact}
                    mono
                  />
                  <DetailRow label="J • Name of Guardian" value={selectedRecord.guardianName} />
                  <DetailRow
                    label="K • Guardian's Contact"
                    value={selectedRecord.guardianContact}
                    mono
                  />
                  <DetailRow label="L • Name of School" value={selectedRecord.schoolName} />
                  <DetailRow label="M • Grade / Section" value={selectedRecord.gradeSection} />
                  <DetailRow label="N • Name of Adviser" value={selectedRecord.adviserName} />
                  <DetailRow
                    label="RA 10173 Consent"
                    value={selectedRecord.consentChecked ? 'YES (Consented)' : 'NO'}
                  />
                </ScrollView>

                <View style={styles.modalFooter}>
                  {selectedRecord.syncStatus !== 'SYNCED' && (
                    <TouchableOpacity
                      style={styles.modalDeleteBtn}
                      onPress={() =>
                        Alert.alert('Delete Record?', 'Remove this student from the local queue?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => {
                              const id = selectedRecord.id;
                              closeDetails();
                              onDeleteRecord(id);
                            },
                          },
                        ])
                      }
                    >
                      <Text style={styles.modalDeleteText}>Delete</Text>
                    </TouchableOpacity>
                  )}

                  {selectedRecord.syncStatus !== 'SYNCED' && (
                    <TouchableOpacity
                      style={styles.modalEditBtn}
                      onPress={() => startEditing(selectedRecord)}
                    >
                      <Text style={styles.modalEditText}>Edit</Text>
                    </TouchableOpacity>
                  )}

                  {(selectedRecord.syncStatus === 'PENDING' ||
                    selectedRecord.syncStatus === 'ERROR') && (
                    <TouchableOpacity
                      style={[styles.modalSyncBtn, syncing && styles.disabledBtn]}
                      disabled={syncing}
                      onPress={() => onSyncSingle(selectedRecord)}
                    >
                      <Text style={styles.modalSyncText}>
                        {syncing ? 'Syncing...' : 'Sync'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity style={styles.modalCloseBtn} onPress={closeDetails}>
                    <Text style={styles.modalCloseText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* INLINE EDIT MODE (for unsynced / pending / error records) */}
            {selectedRecord && editing && editForm && (
              <>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Edit Pending Student</Text>
                  <TouchableOpacity onPress={() => setEditing(false)}>
                    <Text style={styles.viewLink}>Cancel</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.modalBody}
                  contentContainerStyle={styles.editFormContent}
                  keyboardShouldPersistTaps="handled"
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.editLabel}>RA 10173 Consent</Text>
                    <Switch
                      value={editForm.consentChecked}
                      onValueChange={(v) => updateEditField('consentChecked', v)}
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Last Name *</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      multiline
                      scrollEnabled={false}
                      value={editForm.lastName}
                      onChangeText={(v) =>
                        updateEditField('lastName', v.replace(/\n/g, ' ').toUpperCase())
                      }
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>First Name *</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      multiline
                      scrollEnabled={false}
                      value={editForm.firstName}
                      onChangeText={(v) =>
                        updateEditField('firstName', v.replace(/\n/g, ' ').toUpperCase())
                      }
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Middle Name / M.I.</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      multiline
                      scrollEnabled={false}
                      value={editForm.middleName}
                      onChangeText={(v) =>
                        updateEditField('middleName', v.replace(/\n/g, ' ').toUpperCase())
                      }
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>LRN (12 digits)</Text>
                    <TextInput
                      style={[styles.editInput, styles.mono]}
                      keyboardType="number-pad"
                      maxLength={12}
                      value={editForm.lrn}
                      onChangeText={(v) =>
                        updateEditField('lrn', v.replace(/\D/g, '').slice(0, 12))
                      }
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Age</Text>
                    <View style={styles.chipRow}>
                      {AGE_CHIPS.map((a) => (
                        <TouchableOpacity
                          key={a}
                          style={[styles.chip, editForm.age === a && styles.chipActive]}
                          onPress={() => updateEditField('age', a)}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              editForm.age === a && styles.chipTextActive,
                            ]}
                          >
                            {a}
                          </Text>
                        </TouchableOpacity>
                      ))}
                      <TextInput
                        style={[styles.editInput, styles.editAgeInput]}
                        keyboardType="number-pad"
                        maxLength={2}
                        placeholder="Age"
                        placeholderTextColor="#94a3b8"
                        value={editForm.age}
                        onChangeText={(v) =>
                          updateEditField('age', v.replace(/\D/g, '').slice(0, 2))
                        }
                      />
                    </View>
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Sex</Text>
                    <View style={styles.chipRow}>
                      {(
                        [
                          { val: 'M' as SexValue, label: 'Male (M)' },
                          { val: 'F' as SexValue, label: 'Female (F)' },
                        ]
                      ).map((item) => (
                        <TouchableOpacity
                          key={item.val}
                          style={[styles.chip, editForm.sex === item.val && styles.chipActive]}
                          onPress={() => updateEditField('sex', item.val)}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              editForm.sex === item.val && styles.chipTextActive,
                            ]}
                          >
                            {item.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View>
                    <Text style={styles.editLabel}>FB Name</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      value={editForm.fbName}
                      onChangeText={(v) => updateEditField('fbName', v.toUpperCase())}
                    />
                  </View>

                  <View>
                    <View style={styles.rowBetween}>
                      <Text style={styles.editLabel}>Email Address</Text>
                      <TouchableOpacity
                        onPress={() => {
                          const base = editForm.email.trim().toLowerCase();
                          if (base && !base.includes('@'))
                            updateEditField('email', `${base}@gmail.com`);
                        }}
                      >
                        <Text style={styles.shortcut}>⚡ +@gmail.com</Text>
                      </TouchableOpacity>
                    </View>
                    <TextInput
                      style={styles.editInput}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      value={editForm.email}
                      onChangeText={(v) => updateEditField('email', v.toLowerCase())}
                    />
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.editLabel}>Student Contact</Text>
                      <TextInput
                        style={[styles.editInput, styles.mono]}
                        keyboardType="phone-pad"
                        maxLength={12}
                        value={editForm.studentContact}
                        onChangeText={(v) => updateEditField('studentContact', v.replace(/\D/g, ''))}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.editLabel}>Guardian Contact</Text>
                        <TouchableOpacity
                          onPress={() =>
                            updateEditField('guardianContact', editForm.studentContact)
                          }
                        >
                          <Text style={styles.shortcut}>⚡ Same</Text>
                        </TouchableOpacity>
                      </View>
                      <TextInput
                        style={[styles.editInput, styles.mono]}
                        keyboardType="phone-pad"
                        maxLength={12}
                        value={editForm.guardianContact}
                        onChangeText={(v) =>
                          updateEditField('guardianContact', v.replace(/\D/g, ''))
                        }
                      />
                    </View>
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Name of Guardian</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      value={editForm.guardianName}
                      onChangeText={(v) => updateEditField('guardianName', v.toUpperCase())}
                    />
                  </View>

                  <View>
                    <View style={styles.rowBetween}>
                      <Text style={styles.editLabel}>Name of School *</Text>
                      {knownSchools.length > 0 && (
                        <TouchableOpacity
                          onPress={() => updateEditField('schoolName', knownSchools[0])}
                        >
                          <Text style={styles.shortcut}>⚡ Recent</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      value={editForm.schoolName}
                      onChangeText={(v) => updateEditField('schoolName', v.toUpperCase())}
                    />
                  </View>

                  <View>
                    <Text style={styles.editLabel}>Grade / Section</Text>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      multiline
                      scrollEnabled={false}
                      value={editForm.gradeSection}
                      onChangeText={(v) =>
                        updateEditField('gradeSection', v.replace(/\n/g, ' ').toUpperCase())
                      }
                    />
                  </View>

                  <View>
                    <View style={styles.rowBetween}>
                      <Text style={styles.editLabel}>Name of Adviser</Text>
                      {recentAdvisers.length > 0 && (
                        <TouchableOpacity
                          onPress={() => updateEditField('adviserName', recentAdvisers[0])}
                        >
                          <Text style={styles.shortcut}>⚡ Recent</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <TextInput
                      style={styles.editInput}
                      autoCapitalize="characters"
                      multiline
                      scrollEnabled={false}
                      value={editForm.adviserName}
                      onChangeText={(v) =>
                        updateEditField('adviserName', v.replace(/\n/g, ' ').toUpperCase())
                      }
                    />
                  </View>
                </ScrollView>

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.modalCloseBtn}
                    onPress={() => saveEdit(false)}
                  >
                    <Text style={styles.modalCloseText}>Save Only</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalSyncBtn}
                    onPress={() => saveEdit(true)}
                  >
                    <Text style={styles.modalSyncText}>Save & Sync</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, mono && styles.mono]}>{value || '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9', padding: 12, gap: 10 },
  flex1: { flex: 1 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  statLabel: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  statValue: { fontSize: 20, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 8 },
  syncBtn: {
    flex: 2,
    backgroundColor: '#1d4ed8',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  syncBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  csvBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  csvBtnText: { color: '#0f172a', fontWeight: '700', fontSize: 13 },
  disabledBtn: { opacity: 0.6 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  filterTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  filterTabActive: { backgroundColor: '#0f172a' },
  filterText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  filterTextActive: { color: '#ffffff' },
  clearSyncedBtn: { marginLeft: 'auto' },
  clearSyncedText: { fontSize: 11, fontWeight: '700', color: '#dc2626' },
  listContent: { gap: 8, paddingBottom: 24 },
  emptyBox: {
    padding: 28,
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyText: { color: '#64748b', fontSize: 13 },
  itemCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  itemMain: { flex: 1, gap: 2 },
  itemName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  itemSub: { fontSize: 11, color: '#475569' },
  itemMeta: { fontSize: 11, color: '#64748b', fontFamily: 'monospace' },
  errorText: { fontSize: 11, color: '#dc2626', marginTop: 2 },
  itemRight: { alignItems: 'flex-end', justifyContent: 'space-between' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  agoText: { fontSize: 10, color: '#64748b', fontWeight: '600', textAlign: 'right' },
  badgeSynced: { backgroundColor: '#dcfce7' },
  badgePending: { backgroundColor: '#fef3c7' },
  badgeDup: { backgroundColor: '#e0e7ff' },
  badgeError: { backgroundColor: '#fee2e2' },
  statusText: { fontSize: 10, fontWeight: '800', color: '#0f172a' },
  viewLink: { fontSize: 11, fontWeight: '700', color: '#1d4ed8', marginTop: 6 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    padding: 16,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  modalTime: { fontSize: 11, color: '#64748b', marginTop: 2 },
  modalErrorBox: {
    backgroundColor: '#fee2e2',
    borderRadius: 8,
    padding: 8,
  },
  modalErrorText: { color: '#991b1b', fontSize: 12, fontWeight: '600' },
  modalBody: { maxHeight: 430 },
  modalBodyContent: { gap: 8, paddingBottom: 8 },
  editFormContent: { gap: 10, paddingBottom: 40 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  twoCol: { flexDirection: 'row', gap: 8 },
  editLabel: { fontSize: 11, fontWeight: '600', color: '#475569', marginBottom: 3 },
  shortcut: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  editInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 15,
    lineHeight: 20,
    color: '#0f172a',
    textAlignVertical: 'center',
  },
  chipRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  chip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  editAgeInput: { flex: 1.2, textAlign: 'center', paddingHorizontal: 4 },
  chipActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#ffffff' },
  detailRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: '#f1f5f9',
  },
  detailLabel: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  detailValue: { fontSize: 13, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  mono: { fontFamily: 'monospace' },
  modalFooter: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalDeleteBtn: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#fee2e2',
  },
  modalDeleteText: { color: '#dc2626', fontWeight: '700', fontSize: 13 },
  modalEditBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
  },
  modalEditText: { color: '#1d4ed8', fontWeight: '700', fontSize: 13 },
  modalSyncBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#1d4ed8',
    alignItems: 'center',
  },
  modalSyncText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  modalCloseBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  modalCloseText: { color: '#0f172a', fontWeight: '700', fontSize: 13 },
});
