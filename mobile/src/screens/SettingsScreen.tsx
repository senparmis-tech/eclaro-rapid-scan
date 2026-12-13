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
import { AppSettings } from '../types/reservation';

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
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showApiGuide, setShowApiGuide] = useState(!settings.geminiApiKey);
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

  const openAiStudio = () => {
    Linking.openURL('https://aistudio.google.com/apikey').catch(() => {
      Alert.alert(
        'Open Browser',
        'Please open https://aistudio.google.com/apikey in Chrome to create your free Gemini API key.'
      );
    });
  };

  const isJwtSignedIn = Boolean(settings.jwtToken);
  const hasDeviceGeminiKey = Boolean((settings.geminiApiKey || '').trim());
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

        {/* Per-Device Personal Gemini API Key Card (BYOK) */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>Your Personal Gemini API Key</Text>
            <View
              style={[
                styles.authPill,
                hasDeviceGeminiKey ? styles.authPillOk : styles.authPillOff,
              ]}
            >
              <Text style={styles.authPillText}>
                {hasDeviceGeminiKey ? '✓ Device Key Set' : '⚠ Key Needed'}
              </Text>
            </View>
          </View>

          <Text style={styles.subtitle}>
            Each phone uses its own Gemini API key (free at aistudio.google.com/apikey) so nobody
            uses up another encoder's quota. Saved locally on this phone only.
          </Text>

          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Gemini API Key (AIza...)</Text>
              <TouchableOpacity onPress={() => setShowGeminiKey((v) => !v)}>
                <Text style={styles.toggleLink}>{showGeminiKey ? 'Hide' : 'Show'}</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Paste your AIza... key here"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showGeminiKey}
              value={settings.geminiApiKey}
              onChangeText={(geminiApiKey) => onUpdateSettings({ ...settings, geminiApiKey })}
            />
          </View>

          <TouchableOpacity onPress={() => setShowApiGuide((v) => !v)}>
            <Text style={styles.guideToggleLink}>
              {showApiGuide
                ? '▾ Hide Step-by-Step API Key Guide'
                : '▸ Need a key? Tap for 1-Minute Setup Guide'}
            </Text>
          </TouchableOpacity>

          {showApiGuide && (
            <View style={styles.guideBox}>
              <Text style={styles.guideTitle}>How to Get Your Free Gemini API Key (1 Min)</Text>
              <Text style={styles.guideStep}>
                1. Tap the button below to open <Text style={styles.bold}>Google AI Studio</Text> and
                sign in with your Gmail.
              </Text>
              <Text style={styles.guideStep}>
                2. Tap <Text style={styles.bold}>"Create API key"</Text> (accept terms if asked).
              </Text>
              <Text style={styles.guideStep}>
                3. Tap <Text style={styles.bold}>Copy</Text> on the key (starts with{' '}
                <Text style={styles.mono}>AIza...</Text>).
              </Text>
              <Text style={styles.guideStep}>
                4. Come back here, paste it into the box above, and tap{' '}
                <Text style={styles.bold}>Test Connection</Text>.
              </Text>

              <TouchableOpacity style={styles.openStudioBtn} onPress={openAiStudio}>
                <Text style={styles.openStudioBtnText}>Open Google AI Studio (Get Key) ↗</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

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

const styles = StyleSheet.create({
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
  guideBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  guideTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 2 },
  guideStep: { fontSize: 12, color: '#334155', lineHeight: 18 },
  bold: { fontWeight: '700', color: '#0f172a' },
  mono: { fontFamily: 'monospace', fontWeight: '700', color: '#1d4ed8' },
  openStudioBtn: {
    marginTop: 6,
    backgroundColor: '#0f766e',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  openStudioBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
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
