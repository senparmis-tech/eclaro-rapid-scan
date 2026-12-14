import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { loginEncoder, pingBackend } from '../services/api';
import { AppSettings, VisionProviderConfig, VisionProviderId } from '../types/reservation';
import {
  buildPool,
  KeyTestResult,
  PROVIDER_ORDER,
  PROVIDERS,
  splitKeys,
  testAllKeys,
} from '../services/visionPool';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
}

export function SettingsScreen({ settings, onUpdateSettings }: SettingsScreenProps) {
  const [pin, setPin] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [showLegacySecret, setShowLegacySecret] = useState(false);
  const [sharingApk, setSharingApk] = useState(false);

  const handleShareApk = async () => {
    if (sharingApk) return;
    const mod = NativeModules.ApkShareModule;
    if (!mod || typeof mod.shareInstalledApk !== 'function') {
      Alert.alert(
        'Standalone APK Required',
        'Direct APK sharing works inside the installed Android app (not Expo Go).'
      );
      return;
    }
    try {
      setSharingApk(true);
      await mod.shareInstalledApk();
    } catch (err) {
      Alert.alert(
        'Share Error',
        err instanceof Error ? err.message : 'Could not open Android Share sheet.'
      );
    } finally {
      setSharingApk(false);
    }
  };

  const isJwtSignedIn = Boolean(settings.jwtToken);
  const isJwtExpired =
    Boolean(settings.jwtExpiresAt) && new Date(settings.jwtExpiresAt).getTime() < Date.now();

  const handleJwtLogin = async () => {
    if (!settings.webAppUrl.trim()) {
      Alert.alert('Missing URL', 'Paste your Google Apps Script Web App URL first.');
      return;
    }
    if (!settings.encoderName.trim() || !pin.trim()) {
      Alert.alert('Missing Credentials', 'Enter your Encoder ID and PIN to sign in.');
      return;
    }

    try {
      setLoggingIn(true);
      setStatusMsg('');
      const res = await loginEncoder(settings.webAppUrl, settings.encoderName, pin);
      if (!res.ok || !res.token) {
        setStatusMsg(`Sign-In Error: ${res.error || 'Invalid credentials'}`);
        return;
      }

      const updated: AppSettings = {
        ...settings,
        encoderName: res.encoderName || settings.encoderName.trim().toUpperCase(),
        jwtToken: res.token,
        jwtRole: res.role || 'ENCODER',
        jwtExpiresAt: res.expiresAt || '',
      };
      onUpdateSettings(updated);
      setPin('');

      // Immediately load school tabs using the fresh JWT
      const ping = await pingBackend(updated);
      if (ping.ok) {
        const mergedSchools = Array.from(
          new Set([...updated.knownSchools, ...(ping.sheets || [])])
        );
        onUpdateSettings({ ...updated, knownSchools: mergedSchools });
        const aiStatus = ping.hasGeminiKey ? 'Gemini AI: Ready' : 'Gemini AI: Key NOT set';
        setStatusMsg(
          `Signed in via HS256 JWT as ${updated.encoderName} • Connected to "${ping.spreadsheetName}" (${ping.sheets?.length || 0} school tabs) • ${aiStatus}`
        );
      } else {
        setStatusMsg(`Signed in via HS256 JWT as ${updated.encoderName}.`);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Network error during sign-in.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSignOut = () => {
    onUpdateSettings({
      ...settings,
      jwtToken: '',
      jwtExpiresAt: '',
      jwtRole: '',
    });
    setStatusMsg('Signed out. JWT token cleared from this phone.');
  };

  const handleTest = async () => {
    try {
      setTesting(true);
      setStatusMsg('');
      const res = await pingBackend(settings);
      if (!res.ok) {
        setStatusMsg(`Error: ${res.error || 'Connection failed'}`);
        return;
      }

      const mergedSchools = Array.from(
        new Set([...settings.knownSchools, ...(res.sheets || [])])
      );
      onUpdateSettings({ ...settings, knownSchools: mergedSchools });

      const aiStatus = res.usingDeviceKey
        ? 'Gemini AI: Ready (Your Device Key)'
        : res.hasGeminiKey
          ? 'Gemini AI: Ready (Server Key)'
          : 'Gemini AI: Enter Your Own Key Above!';
      const authLabel = res.authMethod === 'JWT' ? `JWT (${res.authenticatedAs})` : 'Shared Secret';
      setStatusMsg(
        `Connected (${authLabel}) to "${res.spreadsheetName}" • ${res.sheets?.length || 0} school tab(s) • ${aiStatus}`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setTesting(false);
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
        {/* Server URL & Staff JWT Sign-In Card */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>Staff Sign-In (HS256 JWT)</Text>
            <View
              style={[
                styles.authPill,
                isJwtSignedIn && !isJwtExpired ? styles.authPillOk : styles.authPillOff,
              ]}
            >
              <Text style={styles.authPillText}>
                {isJwtSignedIn && !isJwtExpired
                  ? '✓ JWT Active'
                  : isJwtExpired
                    ? 'JWT Expired'
                    : 'Not Signed In'}
              </Text>
            </View>
          </View>

          <Text style={styles.subtitle}>
            Sign in with your Encoder ID & PIN (managed in Google Sheets → Eclaro Tools → _ENCODERS).
          </Text>

          <View>
            <Text style={styles.label}>Google Apps Script Web App URL</Text>
            <TextInput
              style={styles.input}
              placeholder="https://script.google.com/macros/s/.../exec"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              autoCorrect={false}
              value={settings.webAppUrl}
              onChangeText={(webAppUrl) => onUpdateSettings({ ...settings, webAppUrl })}
            />
          </View>

          {isJwtSignedIn && !isJwtExpired ? (
            <View style={styles.jwtCard}>
              <Text style={styles.jwtTitle}>
                Signed in as {settings.encoderName} ({settings.jwtRole || 'ENCODER'})
              </Text>
              {settings.jwtExpiresAt ? (
                <Text style={styles.jwtSub}>
                  Token expires: {new Date(settings.jwtExpiresAt).toLocaleString()}
                </Text>
              ) : null}
              <TouchableOpacity style={styles.signOutBtn} onPress={handleSignOut}>
                <Text style={styles.signOutText}>Sign Out / Switch Staff</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.label}>Encoder ID</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="ENCODER-01"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="characters"
                    value={settings.encoderName}
                    onChangeText={(encoderName) =>
                      onUpdateSettings({ ...settings, encoderName: encoderName.toUpperCase() })
                    }
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.label}>Staff PIN</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="1234"
                    placeholderTextColor="#94a3b8"
                    keyboardType="number-pad"
                    secureTextEntry
                    value={pin}
                    onChangeText={setPin}
                  />
                </View>
              </View>

              <TouchableOpacity
                style={[styles.jwtLoginBtn, loggingIn && styles.disabledBtn]}
                disabled={loggingIn}
                onPress={handleJwtLogin}
              >
                {loggingIn ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Sign In & Get 7-Day JWT Token</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {/* Optional Legacy Shared Secret Toggle (for backward compatibility) */}
          <TouchableOpacity onPress={() => setShowLegacySecret((prev) => !prev)}>
            <Text style={styles.toggleLink}>
              {showLegacySecret
                ? '▾ Hide Legacy Shared API Secret'
                : '▸ Optional: Legacy Shared API Secret Fallback'}
            </Text>
          </TouchableOpacity>

          {showLegacySecret && (
            <View>
              <Text style={styles.label}>Legacy Shared API Secret (optional if signed in via JWT)</Text>
              <TextInput
                style={styles.input}
                placeholder="eclaro-shs-2026-sync"
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                value={settings.apiSecret}
                onChangeText={(apiSecret) => onUpdateSettings({ ...settings, apiSecret })}
              />
            </View>
          )}

          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text style={styles.toggleTitle}>Auto-Sync on Approve</Text>
              <Text style={styles.subtitle}>
                Automatically sync verified students when online or returning to app.
              </Text>
            </View>
            <Switch
              value={settings.autoSyncOnApprove}
              onValueChange={(autoSyncOnApprove) =>
                onUpdateSettings({ ...settings, autoSyncOnApprove })
              }
            />
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, testing && styles.disabledBtn]}
            disabled={testing}
            onPress={handleTest}
          >
            {testing ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.primaryBtnText}>Test Connection & Load School Tabs</Text>
            )}
          </TouchableOpacity>

          {statusMsg ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusText}>{statusMsg}</Text>
            </View>
          ) : null}
        </View>

        <VisionKeyPoolCard settings={settings} onUpdateSettings={onUpdateSettings} />

        {/* Share Installed APK via Bluetooth / Quick Share / Nearby */}
        <View style={styles.card}>
          <Text style={styles.title}>Share App With Other Encoders</Text>
          <Text style={styles.subtitle}>
            Send this installed app (.APK) straight to nearby Android phones using Quick Share,
            Bluetooth, Nearby Share, or any Android share app — no internet or USB cable needed!
          </Text>
          <TouchableOpacity
            style={[styles.shareApkBtn, sharingApk && styles.disabledBtn]}
            disabled={sharingApk}
            onPress={handleShareApk}
          >
            {sharingApk ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <View style={styles.shareApkInner}>
                <Ionicons name="share-social-outline" size={18} color="#ffffff" />
                <Text style={styles.shareApkBtnText}>
                  Share App (.APK) via Quick Share / Bluetooth
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>Known School Tabs ({settings.knownSchools.length})</Text>
          <Text style={styles.subtitle}>{settings.knownSchools.join(' • ')}</Text>
          <TouchableOpacity
            style={styles.helpBtn}
            onPress={() =>
              Alert.alert(
                'JWT + Multi-Phone Security',
                'Each staff member signs in with their own Encoder ID & PIN from the hidden _ENCODERS tab in Google Sheets. If a phone is lost, simply set ACTIVE = FALSE on that row in Google Sheets to block it immediately.'
              )
            }
          >
            <Text style={styles.helpBtnText}>How JWT & Instant Revocation Works</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function VisionKeyPoolCard({ settings, onUpdateSettings }: SettingsScreenProps) {
  const [expanded, setExpanded] = useState<VisionProviderId | null>(null);
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState<KeyTestResult[] | null>(null);
  const activeKeys = buildPool(settings).length;

  const cfgOf = (id: VisionProviderId): VisionProviderConfig => ({
    enabled: true,
    keys: '',
    model: '',
    baseUrl: '',
    ...settings.visionProviders?.[id],
  });
  const updateCfg = (id: VisionProviderId, patch: Partial<VisionProviderConfig>) =>
    onUpdateSettings({
      ...settings,
      visionProviders: { ...settings.visionProviders, [id]: { ...cfgOf(id), ...patch } },
    });
  // Gemini keys stay in geminiApiKey so the key saved by older versions is kept.
  const keysOf = (id: VisionProviderId) =>
    id === 'gemini' ? settings.geminiApiKey : cfgOf(id).keys;
  const setKeys = (id: VisionProviderId, keys: string) =>
    id === 'gemini'
      ? onUpdateSettings({ ...settings, geminiApiKey: keys })
      : updateCfg(id, { keys });

  const openLink = (url: string) =>
    Linking.openURL(url).catch(() => Alert.alert('Open Browser', `Please open ${url} in Chrome.`));

  const handleTestKeys = async () => {
    setTesting(true);
    setResults(null);
    try {
      setResults(await testAllKeys(settings));
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>AI Vision Key Pool (Combine Free Keys for Max Speed)</Text>
      <View
        style={[styles.authPill, styles.poolPill, activeKeys ? styles.authPillOk : styles.authPillOff]}
      >
        <Text style={styles.authPillText}>
          {activeKeys
            ? `${activeKeys} active key${activeKeys > 1 ? 's' : ''} · up to ${Math.min(Math.max(2, activeKeys), 5)}x parallel scans`
            : '⚠ Add at least one free key'}
        </Text>
      </View>
      <Text style={styles.subtitle}>
        Forms go straight from this phone to the AI, spread across all your keys. If one key is
        busy or broken, the next one takes over. Keys are saved on this phone only.
      </Text>

      {PROVIDER_ORDER.map((id) => {
        const info = PROVIDERS[id];
        const cfg = cfgOf(id);
        const count = splitKeys(keysOf(id)).length;
        const open = expanded === id;
        return (
          <View key={id} style={styles.providerCard}>
            <View style={styles.rowBetween}>
              <TouchableOpacity style={styles.flex1} onPress={() => setExpanded(open ? null : id)}>
                <Text style={styles.toggleTitle}>
                  {open ? '▾' : '▸'} {info.label}
                </Text>
                <Text style={styles.subtitle}>
                  {count ? `${count} key${count > 1 ? 's' : ''}${cfg.enabled ? '' : ' · turned off'}` : 'No key yet'}
                </Text>
              </TouchableOpacity>
              <Switch value={cfg.enabled} onValueChange={(enabled) => updateCfg(id, { enabled })} />
            </View>

            {open && (
              <View style={styles.providerBody}>
                <Text style={styles.subtitle}>{info.hint}</Text>
                <TouchableOpacity onPress={() => openLink(info.keyUrl)}>
                  <Text style={styles.guideToggleLink}>Get Free Key ↗</Text>
                </TouchableOpacity>

                {id === 'custom' && (
                  <View>
                    <Text style={styles.label}>Base URL</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="https://api.example.com/v1"
                      placeholderTextColor="#94a3b8"
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={cfg.baseUrl}
                      onChangeText={(baseUrl) => updateCfg(id, { baseUrl })}
                    />
                  </View>
                )}

                <View>
                  <Text style={styles.label}>API key(s), one per line</Text>
                  <TextInput
                    style={[styles.input, styles.multiInput]}
                    multiline
                    scrollEnabled={false}
                    placeholder="Paste key here (add more on new lines)"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={keysOf(id)}
                    onChangeText={(keys) => setKeys(id, keys)}
                  />
                </View>

                <View>
                  <Text style={styles.label}>
                    {id === 'custom' ? 'Vision model ID (required)' : 'Model (optional, blank = default)'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder={
                      info.models[0] ||
                      (id === 'openrouter' ? 'auto: a free vision model' : 'vendor/vision-model-id')
                    }
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={cfg.model}
                    onChangeText={(model) => updateCfg(id, { model })}
                  />
                </View>
              </View>
            )}
          </View>
        );
      })}

      <TouchableOpacity
        style={[styles.primaryBtn, (testing || !activeKeys) && styles.disabledBtn]}
        disabled={testing || !activeKeys}
        onPress={handleTestKeys}
      >
        {testing ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Text style={styles.primaryBtnText}>Test All Keys</Text>
        )}
      </TouchableOpacity>

      {results && (
        <View style={styles.statusBox}>
          {results.map((r, i) => (
            <Text key={i} style={styles.statusText}>
              {r.ok ? '✅' : '❌'} {r.label} {r.keyHint} — {r.ok ? `Ready (${r.ms} ms${r.model ? ` · ${r.model}` : ''})` : r.error}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  poolPill: { alignSelf: 'flex-start' },
  providerCard: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 10,
    gap: 8,
    backgroundColor: '#f8fafc',
  },
  providerBody: { gap: 8 },
  multiInput: { minHeight: 60, textAlignVertical: 'top' },
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 12, gap: 12, paddingBottom: 110 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  title: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  toggleTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b' },
  label: { fontSize: 11, fontWeight: '600', color: '#475569', marginBottom: 4 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0f172a',
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  twoCol: { flexDirection: 'row', gap: 8 },
  flex1: { flex: 1 },
  authPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  authPillOk: { backgroundColor: '#dcfce7' },
  authPillOff: { backgroundColor: '#fef3c7' },
  authPillText: { fontSize: 11, fontWeight: '800', color: '#0f172a' },
  jwtCard: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#86efac',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  jwtTitle: { fontSize: 13, fontWeight: '800', color: '#14532d' },
  jwtSub: { fontSize: 11, color: '#166534' },
  signOutBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  signOutText: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  jwtLoginBtn: {
    backgroundColor: '#16a34a',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  toggleLink: { fontSize: 12, fontWeight: '700', color: '#475569' },
  primaryBtn: {
    backgroundColor: '#1d4ed8',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  disabledBtn: { opacity: 0.6 },
  statusBox: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
    borderRadius: 10,
    padding: 10,
  },
  statusText: { fontSize: 12, color: '#1e3a8a', fontWeight: '600' },
  helpBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  helpBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  guideToggleLink: { fontSize: 12, fontWeight: '700', color: '#1d4ed8', marginTop: 2 },
  shareApkBtn: {
    backgroundColor: '#1d4ed8',
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  shareApkInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shareApkBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
});
