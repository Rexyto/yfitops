import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Image, Linking, NativeModules, Platform, View, Text, TouchableOpacity, ActivityIndicator, Modal, StyleSheet, ScrollView } from 'react-native';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as SplashScreen from 'expo-splash-screen';
import MainScreen from './src/screens/MainScreen';
import LoginScreen from './src/screens/LoginScreen';
import { MusicProvider } from './src/context/MusicContext';
import { ThemeProvider, useTheme } from './src/theme';
import { SettingsProvider, useSettings } from './src/context/SettingsContext';
import { useT } from './src/i18n';
import AchievementToast from './src/components/AchievementToast';
import RateLimitWarningToast from './src/components/RateLimitWarningToast';
import AndroidWidgetBridge from './src/components/AndroidWidgetBridge';

SplashScreen.preventAutoHideAsync().catch(() => {});

const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL || 'https://yfitops.duckdns.org';
const APP_VERSION = Constants.expoConfig?.version || '1.6.5';
const APP_VERSION_CODE = Constants.expoConfig?.android?.versionCode || 25;
const updater = NativeModules.YfitopsUpdater;

function getSharedPlaylistToken(value) {
  try {
    const url = new URL(value);
    const validToken = (type, token) => ['song', 'wrapped'].includes(type)
      ? /^[A-Za-z0-9_-]{43}$/.test(token)
      : /^[a-f\d]{64}$/i.test(token);
    if (url.protocol === 'yfitops:' && ['playlist', 'collaborator', 'song', 'wrapped'].includes(url.hostname)) {
      const token = url.pathname.slice(1);
      return validToken(url.hostname, token) ? { type: url.hostname, token } : null;
    }
    if (url.origin !== new URL(SERVER_URL).origin) return null;
    const match = url.pathname.match(/^\/share\/(playlist|collaborator|song|wrapped)\/([A-Za-z0-9_-]+)\/?$/i);
    if (!match) return null;
    const type = match[1].toLowerCase();
    return validToken(type, match[2]) ? { type, token: match[2] } : null;
  } catch {
    return null;
  }
}

function isNewerVersion(candidate, current) {
  const parse = value => {
    const text = String(value || '');
    return /^\d+\.\d+\.\d+$/.test(text) ? text.split('.').map(Number) : [];
  };
  const next = parse(candidate);
  const installed = parse(current);
  if (next.length !== 3 || installed.length !== 3 || [...next, ...installed].some(Number.isNaN)) return false;
  for (let index = 0; index < 3; index++) {
    if (next[index] !== installed[index]) return next[index] > installed[index];
  }
  return false;
}

function isNewerRelease(release) {
  if (isNewerVersion(release?.version, APP_VERSION)) return true;
  return release?.version === APP_VERSION
    && Number.isInteger(Number(release.versionCode))
    && Number(release.versionCode) > APP_VERSION_CODE;
}

function requiresForcedUpdate(candidate, current) {
  const parse = value => {
    const text = String(value || '');
    return /^\d+\.\d+\.\d+$/.test(text) ? text.split('.').map(Number) : null;
  };
  const next = parse(candidate);
  const installed = parse(current);
  if (!next || !installed) return false;
  return next[0] > installed[0] || (next[0] === installed[0] && next[1] > installed[1]);
}

function isValidVersion(value) {
  const parts = String(value || '').split('.');
  return parts.length === 3 && parts.every(part => /^\d+$/.test(part));
}

function isTrustedUpdateUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === new URL(SERVER_URL).origin;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, options, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <SettingsProvider>
        <AppInner />
      </SettingsProvider>
    </ThemeProvider>
  );
}

function OfflineBanner() {
  const t = useT();
  const styles = makeStyles(useTheme().colors);
  return (
    <View style={styles.offlineBanner}>
      <Text style={styles.offlineBannerText}>{t('offline.banner')}</Text>
    </View>
  );
}

function AppInner() {
  const [token, setToken]       = useState(null);
  const [sharedLink, setSharedLink] = useState(null);
  const [appReady, setAppReady] = useState(false);
  const [modal, setModal]       = useState(null);
  const [availableUpdate, setAvailableUpdate] = useState(null);
  const [maintenanceStatus, setMaintenanceStatus] = useState(null);
  const [userRole, setUserRole] = useState('user');
  const [downloadTask, setDownloadTask] = useState(null);
  const pendingUpdateRef = React.useRef(null);
  const downloadTaskRef = React.useRef(null);
  const downloadCancelledRef = React.useRef(false);
  const { colors } = useTheme();
  const { isOnline } = useSettings();
  const t = useT();
  const styles = makeStyles(colors);

  useEffect(() => {
    let active = true;
    const receiveUrl = value => {
      const sharedToken = getSharedPlaylistToken(value);
      if (active && sharedToken) setSharedLink(sharedToken);
    };
    Linking.getInitialURL()
      .then(receiveUrl)
      .catch(error => console.error('No se pudo leer el enlace inicial:', error));
    const subscription = Linking.addEventListener('url', event => receiveUrl(event.url));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem('auth_token');
        if (saved) {
          try {
            const res = await fetch(`${SERVER_URL}/api/verify`, {
              headers: { 'Authorization': `Bearer ${saved}` },
            });
            if (res.ok) {
              const verifiedUser = await res.json();
              setUserRole(verifiedUser.role === 'superadmin' ? 'superadmin' : 'user');
              setToken(saved);
              checkVersions(saved);
            } else {
              // El servidor respondió explícitamente que el token no vale
              await AsyncStorage.removeItem('auth_token');
            }
          } catch {
            // No hay red para comprobar el token (sin wifi/datos): lo aceptamos
            // igualmente para poder seguir escuchando lo descargado sin conexión.
            // Si el token fuera inválido de verdad, las llamadas normales de la
            // app irán fallando igual, pero al menos no te deja fuera del todo.
            setToken(saved);
          }
        }
      } catch {}
      setAppReady(true);
      SplashScreen.hideAsync().catch(() => {});
    })();
  }, []);

  useEffect(() => {
    let active = true;
    const loadMaintenanceStatus = async () => {
      try {
        const response = await fetch(`${SERVER_URL}/web/maintenance/status`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = await response.json();
        if (active) setMaintenanceStatus(status);
      } catch (error) {
        console.error('No se pudo consultar el estado de mantenimiento:', error);
      }
    };
    void loadMaintenanceStatus();
    const timer = setInterval(() => { void loadMaintenanceStatus(); }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', async state => {
      const update = pendingUpdateRef.current;
      if (state !== 'active' || !update) return;
      try {
        if (await updater.canRequestInstallPackages()) {
          pendingUpdateRef.current = null;
          await downloadAndInstall(update);
        }
      } catch (error) {
        pendingUpdateRef.current = null;
        setModal({ ...update, type: 'update', error: error.message || t('app.updateError') });
      }
    });
    return () => subscription.remove();
  }, []);

  const checkVersions = async (t) => {
    try {
      const vRes = await fetch(`${SERVER_URL}/api/version?refresh=${Date.now()}`, {
        headers: { 'Authorization': `Bearer ${t}` },
      });
      if (!vRes.ok) return;
      const release = await vRes.json();
      const serverVersion = release.version;

      let changelog = null;
      try {
        const cRes = await fetch(`${SERVER_URL}/api/changelog`, {
          headers: { 'Authorization': `Bearer ${t}` },
        });
        if (cRes.ok) changelog = await cRes.json();
      } catch {}

      const seenNotesKey = `seen_notes_${APP_VERSION}`;
      const alreadySeen = await AsyncStorage.getItem(seenNotesKey);

      if (isNewerRelease(release)) {
        const releaseId = `${serverVersion}_${release.versionCode ?? ''}`;
        const forced = requiresForcedUpdate(serverVersion, APP_VERSION);
        const update = { ...release, version: serverVersion, forced };
        setAvailableUpdate(update);
        const seenUpdate = await AsyncStorage.getItem(`seen_update_${releaseId}`);
        if (forced || !seenUpdate) setModal({ ...update, type: 'update' });
      } else if (!alreadySeen && changelog?.version === APP_VERSION && changelog?.notes) {
        setAvailableUpdate(null);
        setModal({ type: 'whats_new', version: APP_VERSION, notes: changelog.notes });
      } else {
        setAvailableUpdate(null);
      }
    } catch {}
  };

  const checkForUpdates = async () => {
    if (Platform.OS !== 'android') {
      setModal({ type: 'update_error', error: t('app.updateUnsupported') });
      return;
    }
    if (!isOnline) {
      setModal({ type: 'update_error', error: t('app.updateOffline') });
      return;
    }

    setModal({ type: 'checking', version: APP_VERSION });
    try {
      const response = await fetchWithTimeout(`${SERVER_URL}/api/version?refresh=${Date.now()}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(t('app.updateCheckError'));
      const release = await response.json();
      if (!release || typeof release !== 'object' || !isValidVersion(release.version)) {
        throw new Error(t('app.updateCheckError'));
      }

      let changelog = null;
      try {
        const changelogResponse = await fetchWithTimeout(`${SERVER_URL}/api/changelog`, {
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (changelogResponse.ok) changelog = await changelogResponse.json();
      } catch {}

      if (!isNewerRelease(release)) {
        setAvailableUpdate(null);
        setModal({ type: 'up_to_date', version: APP_VERSION });
        return;
      }

      const hasVersionCode = release.versionCode !== undefined && release.versionCode !== null;
      const invalidVersionCode = hasVersionCode &&
        (!Number.isInteger(Number(release.versionCode)) || Number(release.versionCode) <= APP_VERSION_CODE);
      const incompatiblePackage = release.packageName && release.packageName !== 'com.musicapp';
      const sha256 = release.apkSha256;
      const invalidHash = sha256 !== undefined && sha256 !== null && !/^[a-f0-9]{64}$/i.test(sha256);
      const downloadable = Boolean(updater) && isTrustedUpdateUrl(release.apkUrl) &&
        !invalidVersionCode && !incompatiblePackage && !invalidHash;
      const releaseNotes = typeof release.notes === 'string'
        ? release.notes
        : (changelog?.version === release.version && typeof changelog.notes === 'string' ? changelog.notes : '');
      const forced = requiresForcedUpdate(release.version, APP_VERSION);
      const update = { ...release, version: release.version, notes: releaseNotes, canDownload: downloadable, forced };
      setAvailableUpdate(update);

      setModal({
        ...update,
        type: 'update',
      });
    } catch (error) {
      setModal({ type: 'update_error', error: error.message || t('app.updateCheckError') });
    }
  };

  const handleAccept = async () => {
    if (!modal) return;
    if (modal.type === 'whats_new') {
      await AsyncStorage.setItem(`seen_notes_${APP_VERSION}`, '1');
      setModal(null);
    } else if (modal.type === 'update_error' || modal.type === 'up_to_date') {
      await checkForUpdates();
    } else if (modal.status === 'permission') {
      try {
        await updater.requestInstallPermission();
      } catch (error) {
        setModal({ ...modal, error: error.message || t('app.updateError') });
      }
    } else {
      await beginUpdate(modal);
    }
  };

  const downloadAndInstall = async update => {
    if (Platform.OS !== 'android' || !updater) throw new Error(t('app.updateUnsupported'));
    if (!isTrustedUpdateUrl(update.apkUrl) ||
      (update.apkSha256 && !/^[a-f0-9]{64}$/i.test(update.apkSha256))) {
      throw new Error(t('app.updateUnavailable'));
    }
    if (downloadTaskRef.current) return;
    const fileName = `yfitops-${update.version}.apk`;
    if (!FileSystem.cacheDirectory) throw new Error(t('app.updateError'));
    const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
    await FileSystem.deleteAsync(fileUri, { idempotent: true });
    setModal({ ...update, type: 'update', status: 'downloading', progress: 0 });

    const task = FileSystem.createDownloadResumable(
      update.apkUrl,
      fileUri,
      {},
      progress => {
        const total = progress.totalBytesExpectedToWrite;
        const percent = total > 0 ? Math.min(100, Math.floor(progress.totalBytesWritten / total * 100)) : null;
        setModal(current => current?.version === update.version ? { ...current, progress: percent } : current);
      }
    );
    downloadTaskRef.current = task;
    downloadCancelledRef.current = false;
    setDownloadTask(task);
    let installerLaunched = false;
    try {
      const result = await task.downloadAsync();
      if (!result && downloadCancelledRef.current) return;
      if (!result || result.status !== 200) throw new Error(t('app.updateDownloadError'));
      let installUri = result.uri || fileUri;
      const file = await FileSystem.getInfoAsync(installUri);
      if (!file.exists || !file.size) throw new Error(t('app.updateDownloadError'));
      let archive;
      try {
        archive = await updater.validateApk(installUri, update.apkSha256 || null);
      } catch (error) {
        const message = String(error?.message || '');
        if (!/private.{0,30}cache|cache.{0,30}private|privad.{0,30}cach[eé]|cach[eé].{0,30}privad/i.test(message)
          || !installUri.startsWith('file://')) {
          throw error;
        }
        installUri = decodeURIComponent(installUri.slice('file://'.length));
        archive = await updater.validateApk(installUri, update.apkSha256 || null);
      }
      if (archive.packageName !== 'com.musicapp' ||
        archive.versionName !== update.version ||
        archive.versionCode <= APP_VERSION_CODE ||
        (update.versionCode !== undefined && Number(update.versionCode) !== archive.versionCode)) {
        throw new Error(t('app.updateInvalidPackage'));
      }
      setModal({ ...update, type: 'update', status: 'installing', progress: 100 });
      await updater.installApk(installUri, update.apkSha256 || null);
      installerLaunched = true;
    } finally {
      downloadTaskRef.current = null;
      setDownloadTask(null);
      if (!installerLaunched) await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    }
  };

  const beginUpdate = async update => {
    try {
      if (update.canDownload === false || !isTrustedUpdateUrl(update.apkUrl) ||
        (update.apkSha256 && !/^[a-f0-9]{64}$/i.test(update.apkSha256))) {
        throw new Error(t('app.updateUnavailable'));
      }
      if (downloadTaskRef.current) return;
      if (!(await updater.canRequestInstallPackages())) {
        pendingUpdateRef.current = update;
        setModal({ ...update, type: 'update', status: 'permission' });
        return;
      }
      await downloadAndInstall(update);
    } catch (error) {
      pendingUpdateRef.current = null;
      if (!downloadCancelledRef.current) {
        setModal({ ...update, type: 'update', error: error.message || t('app.updateError') });
      }
    }
  };

  const cancelUpdate = async () => {
    pendingUpdateRef.current = null;
    downloadCancelledRef.current = true;
    if (modal?.type === 'update' && !modal.forced) {
      const releaseId = `${modal.version}_${modal.versionCode ?? ''}`;
      await AsyncStorage.setItem(`seen_update_${releaseId}`, '1');
    }
    try {
      await downloadTaskRef.current?.cancelAsync().catch(() => {});
    } finally {
      downloadTaskRef.current = null;
      setDownloadTask(null);
      setModal(current => current?.forced
        ? { ...current, status: null, progress: null }
        : null);
    }
  };

  const handleClose = async () => {
    if (!modal) return;
    if (modal.type === 'update') {
      if (modal.forced) return;
      const releaseId = `${modal.version}_${modal.versionCode ?? ''}`;
      await AsyncStorage.setItem(`seen_update_${releaseId}`, '1');
    }
    if (modal.type === 'whats_new') {
      await AsyncStorage.setItem(`seen_notes_${APP_VERSION}`, '1');
    }
    pendingUpdateRef.current = null;
    setModal(null);
  };

  const statusBarStyle = colors.statusBar;

  if (!appReady) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color="#1ed760" size="large" />
      </View>
    );
  }

  const handleLogin = async (newToken, _username, role) => {
    await AsyncStorage.setItem('auth_token', newToken);
    await AsyncStorage.setItem('auth_role', role === 'superadmin' ? 'superadmin' : 'user');
    setUserRole(role === 'superadmin' ? 'superadmin' : 'user');
    setToken(newToken);
    checkVersions(newToken);
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem('auth_token');
    await AsyncStorage.removeItem('auth_role');
    setUserRole('user');
    setToken(null);
  };

  return (
    <SafeAreaProvider>
      {!maintenanceStatus?.active && maintenanceStatus?.scheduledAt
        && Date.parse(maintenanceStatus.scheduledAt) > Date.now()
        ? <SafeAreaView edges={['top']} style={styles.maintenanceAnnouncementSafeArea}>
          <View style={styles.maintenanceAnnouncement} accessibilityRole="alert">
            <Text style={styles.maintenanceAnnouncementText}>
              {t('maintenance.scheduled', new Date(maintenanceStatus.scheduledAt).toLocaleString())}
            </Text>
            {maintenanceStatus.reason ? <Text style={styles.maintenanceReason}>{maintenanceStatus.reason}</Text> : null}
          </View>
        </SafeAreaView>
        : null}
      {!isOnline && <OfflineBanner />}
      {maintenanceStatus?.active && token && userRole !== 'superadmin' ? (
        <>
          <SafeAreaView style={styles.serviceBlocked} edges={['top', 'bottom']}>
            <Image
              source={require('./assets/icon.png')}
              style={styles.serviceBlockedLogo}
              resizeMode="contain"
              accessible
              accessibilityLabel="YFitops"
            />
            <Text style={styles.serviceBlockedTitle}>{t('maintenance.active')}</Text>
            {maintenanceStatus.reason ? <Text style={styles.serviceBlockedReason}>{maintenanceStatus.reason}</Text> : null}
          </SafeAreaView>
          <StatusBar style={statusBarStyle} backgroundColor={colors.bg0} />
        </>
      ) : token ? (
        <MusicProvider token={token} onLogout={handleLogout}>
          <AndroidWidgetBridge online={isOnline} />
          <MainScreen
            onLogout={handleLogout}
            onCheckUpdates={checkForUpdates}
            availableUpdate={availableUpdate}
            sharedLink={sharedLink}
            onSharedLinkHandled={setSharedLink}
          />
          <AchievementToast />
          <RateLimitWarningToast />
          <StatusBar style={statusBarStyle} backgroundColor={colors.bg0} />
        </MusicProvider>
      ) : (
        <>
          {maintenanceStatus?.active && <SafeAreaView edges={['top']} style={styles.maintenanceAnnouncementSafeArea}>
            <View style={styles.maintenanceAnnouncement} accessibilityRole="alert">
              <Text style={styles.maintenanceAnnouncementText}>{t('maintenance.active')}</Text>
              {maintenanceStatus.reason ? <Text style={styles.maintenanceReason}>{maintenanceStatus.reason}</Text> : null}
            </View>
          </SafeAreaView>}
          <LoginScreen onLogin={handleLogin} serverUrl={SERVER_URL} />
          <StatusBar style={statusBarStyle} backgroundColor={colors.bg0} />
        </>
      )}
      {(!maintenanceStatus?.active || userRole === 'superadmin') && modal && <AppModal modal={modal} onAccept={handleAccept} onClose={handleClose} onRetryCheck={checkForUpdates} onCancelDownload={cancelUpdate} downloading={Boolean(downloadTask)} />}
    </SafeAreaProvider>
  );
}

function AppModal({ modal, onAccept, onClose, onRetryCheck, onCancelDownload, downloading }) {
  const isWhatsNew = modal.type === 'whats_new';
  const isChecking = modal.type === 'checking';
  const isUpToDate = modal.type === 'up_to_date';
  const isCheckError = modal.type === 'update_error';
  const isDownloading = modal.status === 'downloading';
  const isInstalling = modal.status === 'installing';
  const needsPermission = modal.status === 'permission';
  const isForced = modal.type === 'update' && modal.forced === true;
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const handleRequestClose = () => {
    if (isDownloading) onCancelDownload();
    else if (!isForced && !isChecking && !isInstalling) onClose();
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleRequestClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.emojiWrap}>
            <Text style={styles.emoji}>{isWhatsNew ? '🎉' : '🚀'}</Text>
          </View>
          <Text style={styles.title}>
            {isWhatsNew ? t('app.whatsNew', modal.version) : isChecking ? t('app.updateChecking') : isUpToDate ? t('app.upToDate') : isCheckError ? t('app.updateCheckFailed') : t('app.updateAvailable')}
          </Text>
          {!isChecking && !isCheckError && <View style={styles.badge}>
            <Text style={styles.badgeText}>v{modal.version}</Text>
          </View>}
          {isWhatsNew && modal.notes ? (
            <View style={styles.notesBox}>
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 200 }}>
                {modal.notes.split('\n').map((line, i) => (
                  <View key={i} style={styles.noteLine}>
                    <Text style={styles.noteText}>{line}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : !isWhatsNew ? (
            <Text style={styles.desc}>
              {modal.error || (isForced && modal.canDownload !== false
                ? t('app.updateForced')
                : needsPermission
                ? t('app.updatePermission')
                : isDownloading
                  ? t('app.updateDownloading', modal.progress ?? 0)
                  : isInstalling
                    ? t('app.updateInstalling')
                    : isChecking
                      ? t('app.updateCheckingDesc')
                      : isUpToDate
                        ? t('app.upToDateDesc')
                        : isCheckError
                          ? t('app.updateCheckError')
                          : modal.canDownload === false
                            ? t('app.updateUnavailable')
                            : t('app.updateDesc'))}
            </Text>
          ) : null}
          {!isWhatsNew && modal.notes && !isChecking && !isUpToDate && !isCheckError && (
            <View style={styles.notesBox}>
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 140 }}>
                {modal.notes.split('\n').map((line, i) => (
                  <View key={i} style={styles.noteLine}>
                    <Text style={styles.noteText}>{line}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
          {isChecking && <ActivityIndicator color="#1ed760" size="large" />}
          {isDownloading && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${modal.progress ?? 4}%` }]} />
            </View>
          )}
          {isWhatsNew || (!isChecking && !isDownloading && !isInstalling && modal.canDownload !== false && !isUpToDate && !isCheckError) ? (
            <TouchableOpacity style={styles.btnPrimary} onPress={onAccept} activeOpacity={0.85}>
              <Text style={styles.btnPrimaryText}>{isWhatsNew ? t('app.great') : needsPermission ? t('app.updatePermissionButton') : modal.error ? t('app.updateRetry') : t('app.updateNow')}</Text>
            </TouchableOpacity>
          ) : null}
          {isCheckError && (
            <TouchableOpacity style={styles.btnPrimary} onPress={onRetryCheck} activeOpacity={0.85}>
              <Text style={styles.btnPrimaryText}>{t('app.updateRetry')}</Text>
            </TouchableOpacity>
          )}
          {(isDownloading || !isForced) && (
            <TouchableOpacity
              style={styles.btnSecondary}
              onPress={isDownloading ? onCancelDownload : onClose}
              activeOpacity={0.7}
              disabled={isInstalling || isChecking}
            >
              <Text style={styles.btnSecondaryText}>{isDownloading ? t('app.updateCancel') : t('app.close')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (c) => StyleSheet.create({
  splash: { flex: 1, backgroundColor: c.bg0, justifyContent: 'center', alignItems: 'center' },
  serviceBlocked: { flex: 1, backgroundColor: c.bg0, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28, gap: 14 },
  serviceBlockedLogo: { width: 220, height: 180, marginBottom: 8 },
  serviceBlockedTitle: { color: c.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  serviceBlockedReason: { color: c.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
  maintenanceAnnouncementSafeArea: { backgroundColor: '#222b18', borderBottomWidth: 1, borderBottomColor: '#526b3e' },
  maintenanceAnnouncement: { paddingHorizontal: 16, paddingVertical: 10 },
  maintenanceAnnouncementText: { color: '#e7f2dc', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  maintenanceReason: { color: '#c4d2b8', fontSize: 12, textAlign: 'center', marginTop: 3 },
  offlineBanner: { paddingTop: 48, paddingBottom: 10, paddingHorizontal: 20, backgroundColor: '#ff555518', borderBottomWidth: 1, borderBottomColor: '#ff555540' },
  offlineBannerText: { color: '#ff8080', fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
  overlay: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  card: { backgroundColor: c.bg2, borderRadius: 28, padding: 28, alignItems: 'center', width: '100%', borderWidth: 1, borderColor: '#1ed76030' },
  emojiWrap: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#1ed76015', borderWidth: 1, borderColor: '#1ed76035', justifyContent: 'center', alignItems: 'center', marginBottom: 18 },
  emoji: { fontSize: 36 },
  title: { fontSize: 21, fontWeight: '800', color: c.text, textAlign: 'center', letterSpacing: -0.3, marginBottom: 10 },
  badge: { backgroundColor: '#1ed76020', borderWidth: 1, borderColor: '#1ed76050', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5, marginBottom: 18 },
  badgeText: { color: '#1ed760', fontWeight: '700', fontSize: 13 },
  desc: { color: c.textDim, fontSize: 14, textAlign: 'center', lineHeight: 22, marginBottom: 24 },
  notesBox: { width: '100%', backgroundColor: c.bg1, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 14, marginBottom: 24 },
  noteLine: { paddingVertical: 3 },
  noteText: { color: c.textMuted, fontSize: 14, lineHeight: 22 },
  btnPrimary: { backgroundColor: '#1ed760', borderRadius: 14, paddingVertical: 15, width: '100%', alignItems: 'center', marginBottom: 8 },
  btnPrimaryText: { color: '#000', fontWeight: '800', fontSize: 16 },
  btnSecondary: { paddingVertical: 11, width: '100%', alignItems: 'center' },
  btnSecondaryText: { color: c.textFaint, fontWeight: '600', fontSize: 14 },
  progressTrack: { width: '100%', height: 9, borderRadius: 5, backgroundColor: c.bg1, overflow: 'hidden', marginBottom: 16 },
  progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#1ed760' },
});