import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Modal, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import {
  clearCurrentLocation, decideQrRequest, fetchSecuritySessions, inspectQrRequest, revokeSecuritySession, shareCurrentLocation,
} from '../api/security';

function parseQrPayload(value) {
  let payload;
  try {
    payload = JSON.parse(value);
  } catch {
    payload = null;
  }

  if (payload && typeof payload === 'object') {
    const requestId = payload.requestId;
    const requestSecret = payload.requestSecret || payload.secret;
    if (typeof requestId === 'string' && typeof requestSecret === 'string') {
      return { requestId, requestSecret };
    }
  }

  try {
    const url = new URL(value);
    const requestId = url.searchParams.get('requestId') || url.pathname.match(/\/auth\/qr\/requests\/([^/]+)/)?.[1];
    const requestSecret = url.searchParams.get('requestSecret') || url.searchParams.get('secret');
    if (requestId && requestSecret) {
      return { requestId: decodeURIComponent(requestId), requestSecret };
    }
  } catch {}

  return null;
}

function locationLabel(session, unavailableLabel, approximateLabel) {
  const location = session.location;
  if (typeof location === 'string' && location.trim()) {
    const text = location.trim();
    if (!/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(text)) return text;
  }
  if (location && typeof location === 'object') {
    const parts = [location.city, location.region, location.country].filter(value => typeof value === 'string' && value.trim());
    if (parts.length) return parts.join(', ');
    if (typeof location.label === 'string' && location.label.trim()) return location.label.trim();
    if (location.available === true
      && Number.isFinite(location.latitude)
      && Number.isFinite(location.longitude)) {
      return approximateLabel(location.latitude.toFixed(2), location.longitude.toFixed(2));
    }
  }
  if (typeof session.locationName === 'string' && session.locationName.trim()) return session.locationName.trim();
  return unavailableLabel;
}

export default function QrSecurityScreen({ serverUrl, token }) {
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [pendingRequest, setPendingRequest] = useState(null);
  const [deviceInfo, setDeviceInfo] = useState(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionStatus, setDecisionStatus] = useState(null);
  const [sessionToRevoke, setSessionToRevoke] = useState(null);
  const [revokingId, setRevokingId] = useState(null);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');
  const scannedRef = useRef(false);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    setSessionError('');
    try {
      const result = await fetchSecuritySessions(serverUrl, token);
      const loadedSessions = Array.isArray(result) ? result : Array.isArray(result.sessions) ? result.sessions : [];
      setSessions(loadedSessions.filter(session => session.active !== false));
    } catch (error) {
      setSessionError(error.message || t('security.loadError'));
    } finally {
      setLoadingSessions(false);
    }
  }, [serverUrl, token]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const startScanning = async () => {
    setScanError('');
    setPendingRequest(null);
    setDeviceInfo(null);
    setDecisionStatus(null);
    scannedRef.current = false;
    if (cameraPermission?.granted) {
      setScanning(true);
      return;
    }
    const permission = await requestCameraPermission();
    if (permission.granted) setScanning(true);
    else setScanError(t('security.cameraPermission'));
  };

  const handleBarcodeScanned = async ({ data }) => {
    if (scannedRef.current) return;
    scannedRef.current = true;
    setScanning(false);
    const request = parseQrPayload(data);
    if (!request) {
      setScanError(t('security.invalidQr'));
      return;
    }

    setScanBusy(true);
    setScanError('');
    setDecisionStatus(null);
    try {
      const inspected = await inspectQrRequest(serverUrl, token, request);
      setPendingRequest(request);
      const device = inspected.device || inspected.request || inspected;
      setDeviceInfo({
        name: device.deviceName || inspected.deviceName || t('security.unknownDevice'),
        type: device.deviceType || inspected.deviceType || t('security.unknownType'),
      });
    } catch (error) {
      setScanError(error.message || t('security.inspectError'));
    } finally {
      setScanBusy(false);
    }
  };

  const handleDecision = async (decision) => {
    if (!pendingRequest || decisionBusy) return;
    setDecisionBusy(true);
    setDecisionStatus(decision === 'approve' ? 'approving' : 'rejecting');
    setScanError('');
    try {
      await decideQrRequest(serverUrl, token, decision, pendingRequest);
      setDecisionStatus(decision === 'approve' ? 'approved' : 'rejected');
      if (decision === 'approve') await loadSessions();
    } catch (error) {
      setDecisionStatus(null);
      setScanError(error.message || t('security.decisionError'));
    } finally {
      setDecisionBusy(false);
    }
  };

  const dismissDecisionResult = () => {
    setPendingRequest(null);
    setDeviceInfo(null);
    setDecisionStatus(null);
    scannedRef.current = false;
  };

  const confirmRevoke = (session) => {
    const sessionId = session.sessionId || session.id;
    if (!sessionId || session.isCurrent || session.active === false) return;
    setSessionError('');
    setSessionToRevoke(session);
  };

  const revokeSession = async () => {
    const sessionId = sessionToRevoke?.sessionId || sessionToRevoke?.id;
    if (!sessionId || revokingId) return;
    setRevokingId(String(sessionId));
    setSessionError('');
    try {
      await revokeSecuritySession(serverUrl, token, sessionId);
      await loadSessions();
      setSessionToRevoke(null);
    } catch (error) {
      setSessionError(error.message || t('security.revokeError'));
    } finally {
      setRevokingId(null);
    }
  };

  const setLocationSharing = async (enabled) => {
    if (!enabled) {
      setLocationBusy(true);
      setLocationError('');
      try {
        await clearCurrentLocation(serverUrl, token);
        setSharingLocation(false);
        await loadSessions();
      } catch (error) {
        setLocationError(error.message || t('security.locationError'));
      } finally {
        setLocationBusy(false);
      }
      return;
    }
    setLocationBusy(true);
    setLocationError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error(t('security.locationPermission'));
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await shareCurrentLocation(serverUrl, token, position.coords.latitude, position.coords.longitude);
      setSharingLocation(true);
    } catch (error) {
      setSharingLocation(false);
      setLocationError(error.message || t('security.locationError'));
    } finally {
      setLocationBusy(false);
    }
  };

  const rows = sessions.map(session => {
    const sessionId = session.sessionId || session.id;
    const busy = String(sessionId) === revokingId;
    return (
      <View key={String(sessionId || `${session.deviceName}-${session.lastActiveAt || ''}`)} style={styles.session}>
        <View style={styles.sessionDetails}>
          <Text style={styles.deviceName}>
            {session.isCurrent ? t('security.thisDevice') : session.deviceName || t('security.unknownDevice')}
          </Text>
          <Text style={styles.deviceMeta}>{session.deviceType || t('security.unknownType')}</Text>
          <Text style={styles.deviceLocation}>
            {t('security.locationLabel', locationLabel(session, t('security.locationUnavailable'), (latitude, longitude) => t('security.locationApprox', latitude, longitude)))}
          </Text>
        </View>
        {session.isCurrent
          ? <Text style={styles.currentBadge}>{t('security.current')}</Text>
          : <TouchableOpacity
                style={[styles.revokeButton, (busy || !sessionId) && styles.disabledButton]}
                onPress={() => confirmRevoke(session)}
                disabled={busy || !sessionId}
                accessibilityRole="button"
              >
                {busy ? <ActivityIndicator size="small" color="#ff8d8d" /> : <Text style={styles.revokeText}>{t('security.revoke')}</Text>}
              </TouchableOpacity>}
      </View>
    );
  });

  return (
    <>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        <Text style={styles.title}>{t('security.title')}</Text>
        <Text style={styles.subtitle}>{t('security.description')}</Text>
        <View style={styles.locationRow}>
          <View style={styles.locationCopy}>
            <Text style={styles.deviceName}>{t('security.locationSharing')}</Text>
            <Text style={styles.deviceLocation}>{t('security.locationPrivacy')}</Text>
          </View>
          {locationBusy
            ? <ActivityIndicator color="#1ed760" />
            : <Switch
              value={sharingLocation}
              onValueChange={setLocationSharing}
              trackColor={{ false: colors.borderStrong, true: '#1ed76088' }}
              thumbColor={sharingLocation ? '#1ed760' : colors.textDim}
              accessibilityLabel={t('security.locationSharing')}
            />}
        </View>
        {!!locationError && <Text style={styles.error}>{locationError}</Text>}
        <Text style={styles.note}>{t('security.locationOffNote')}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>{t('security.scanTitle')}</Text>
        <Text style={styles.subtitle}>{t('security.scanDescription')}</Text>
        {!scanning && (
          <TouchableOpacity style={styles.primaryButton} onPress={startScanning} disabled={scanBusy}>
            <Text style={styles.primaryText}>{t('security.startScan')}</Text>
          </TouchableOpacity>
        )}
        {scanning && (
          <View style={styles.cameraFrame}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
            <View style={styles.cameraGuide} pointerEvents="none" />
            <TouchableOpacity style={styles.cameraCancel} onPress={() => setScanning(false)}>
              <Text style={styles.secondaryText}>{t('security.cancelScan')}</Text>
            </TouchableOpacity>
          </View>
        )}
        {scanBusy && <ActivityIndicator style={styles.spinner} color="#1ed760" />}
        {!!scanError && <Text style={styles.error}>{scanError}</Text>}
        {pendingRequest && deviceInfo && (
          <View style={styles.confirmCard}>
            {decisionStatus === 'approved' || decisionStatus === 'rejected'
              ? <>
                  <Text style={styles.confirmTitle}>
                    {t(decisionStatus === 'approved' ? 'security.approved' : 'security.rejected')}
                  </Text>
                  <TouchableOpacity style={styles.primaryButton} onPress={dismissDecisionResult} accessibilityRole="button">
                    <Text style={styles.primaryText}>{t('security.ok')}</Text>
                  </TouchableOpacity>
                </>
              : decisionStatus === 'approving' || decisionStatus === 'rejecting'
                ? <View style={styles.decisionProgress}>
                    <ActivityIndicator color="#1ed760" size="large" />
                    <Text style={styles.confirmTitle}>
                      {t(decisionStatus === 'approving' ? 'security.approving' : 'security.rejecting')}
                    </Text>
                    <Text style={styles.deviceName}>{deviceInfo.name}</Text>
                  </View>
                : <>
                    <Text style={styles.confirmTitle}>{t('security.confirmTitle')}</Text>
                    <Text style={styles.deviceName}>{deviceInfo.name}</Text>
                    <Text style={styles.deviceMeta}>{t('security.deviceType', deviceInfo.type)}</Text>
                    <View style={styles.decisionRow}>
                      <TouchableOpacity style={styles.secondaryButton} onPress={() => handleDecision('reject')} disabled={decisionBusy}>
                        <Text style={styles.secondaryText}>{t('security.reject')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.primaryButton} onPress={() => handleDecision('approve')} disabled={decisionBusy}>
                        <Text style={styles.primaryText}>{t('security.approve')}</Text>
                      </TouchableOpacity>
                    </View>
                  </>}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.sessionsHeader}>
          <View style={styles.locationCopy}>
            <Text style={styles.title}>{t('security.sessionsTitle')}</Text>
            <Text style={styles.subtitle}>{t('security.sessionsDescription')}</Text>
          </View>
          <TouchableOpacity onPress={loadSessions} disabled={loadingSessions} accessibilityRole="button">
            {loadingSessions ? <ActivityIndicator color="#1ed760" /> : <Text style={styles.refreshText}>{t('security.refresh')}</Text>}
          </TouchableOpacity>
        </View>
        {!!sessionError && <Text style={styles.error}>{sessionError}</Text>}
        {loadingSessions && sessions.length === 0
          ? <ActivityIndicator style={styles.spinner} color="#1ed760" />
          : sessions.length
            ? rows
            : <Text style={styles.deviceLocation}>{t('security.noSessions')}</Text>}
      </View>
    </ScrollView>
    <Modal
      visible={Boolean(sessionToRevoke)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => !revokingId && setSessionToRevoke(null)}
    >
      <View style={styles.revokeOverlay}>
        <View style={styles.revokeDialog} accessibilityViewIsModal>
          <Text style={styles.confirmTitle}>{t('security.revokeTitle')}</Text>
          <Text style={styles.subtitle}>
            {t('security.revokeConfirm', sessionToRevoke?.deviceName || t('security.unknownDevice'))}
          </Text>
          {!!sessionError && <Text style={styles.error}>{sessionError}</Text>}
          <View style={styles.decisionRow}>
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => setSessionToRevoke(null)}
              disabled={Boolean(revokingId)}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>{t('security.keepSession')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dangerButton}
              onPress={revokeSession}
              disabled={Boolean(revokingId)}
              accessibilityRole="button"
            >
              {revokingId
                ? <View style={styles.decisionProgressInline}><ActivityIndicator color="#fff" size="small" /><Text style={styles.dangerText}>{t('security.revoking')}</Text></View>
                : <Text style={styles.dangerText}>{t('security.revoke')}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
    </>
  );
}

const makeStyles = c => StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  card: { backgroundColor: c.bg2, borderWidth: 1, borderColor: c.border, borderRadius: 18, padding: 18, gap: 12 },
  title: { color: c.text, fontSize: 16, fontWeight: '800' },
  subtitle: { color: c.textDim, fontSize: 12, lineHeight: 18 },
  locationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
  locationCopy: { flex: 1 },
  note: { color: c.textFaint, fontSize: 11, lineHeight: 16 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.border },
  sessionDetails: { flex: 1, gap: 4 },
  deviceName: { color: c.text, fontWeight: '700', fontSize: 14 },
  deviceMeta: { color: c.textDim, fontSize: 12 },
  deviceLocation: { color: c.textMuted, fontSize: 11, lineHeight: 15 },
  revokeButton: { minWidth: 76, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#ff555566', borderRadius: 10, paddingHorizontal: 10 },
  revokeText: { color: '#ff8d8d', fontSize: 12, fontWeight: '700' },
  disabledButton: { opacity: 0.55 },
  currentBadge: { color: '#1ed760', fontSize: 11, fontWeight: '800', textAlign: 'right' },
  primaryButton: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 14, backgroundColor: '#1ed760' },
  primaryText: { color: '#000', fontSize: 13, fontWeight: '800' },
  secondaryButton: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.borderStrong, borderRadius: 11, paddingHorizontal: 14 },
  secondaryText: { color: c.text, fontSize: 13, fontWeight: '700' },
  cameraFrame: { height: 270, overflow: 'hidden', borderRadius: 14, backgroundColor: '#000' },
  cameraGuide: { position: 'absolute', top: '18%', left: '18%', width: '64%', height: '64%', borderWidth: 2, borderColor: '#1ed760', borderRadius: 20 },
  cameraCancel: { position: 'absolute', bottom: 12, alignSelf: 'center', borderRadius: 18, paddingHorizontal: 18, paddingVertical: 9, backgroundColor: '#000a' },
  confirmCard: { gap: 9, borderRadius: 12, padding: 14, backgroundColor: c.bg3, borderWidth: 1, borderColor: c.border },
  confirmTitle: { color: c.text, fontSize: 14, fontWeight: '800' },
  decisionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  decisionProgress: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 14 },
  decisionProgressInline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  revokeOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#000b' },
  revokeDialog: { width: '100%', maxWidth: 420, gap: 14, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.bg2 },
  dangerButton: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 14, backgroundColor: '#d83c4a' },
  dangerText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  error: { color: '#ff7373', fontSize: 12, lineHeight: 17 },
  spinner: { marginVertical: 8 },
  sessionsHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  refreshText: { color: '#1ed760', fontSize: 12, fontWeight: '800', padding: 8 },
});
