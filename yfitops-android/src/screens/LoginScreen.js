import React, { useState } from 'react';
import Icon from '../components/Icon';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, StatusBar, Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Image } from 'react-native';
import { useTheme } from '../theme';
import { useT } from '../i18n';

export default function LoginScreen({ onLogin, serverUrl }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginFailure, setLoginFailure] = useState(null);
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);

  const handleLogin = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert(t('login.errorTitle'), t('login.errorEmpty'));
      return;
    }
    setLoading(true);
    setLoginFailure(null);
    try {
      const response = await fetch(`${serverUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password: password.trim() }),
      });
      if (!response.ok) {
        let data = null;
        try {
          data = await response.json();
        } catch {}
        if (data?.code === 'ACCOUNT_SUSPENDED') {
          setLoginFailure({ code: data.code, contact: data.contact });
          return;
        }
        if (data?.code === 'SERVICE_MAINTENANCE') {
          setLoginFailure({ code: data.code, maintenance: data.maintenance });
          Alert.alert(t('login.errorTitle'), data.maintenance?.reason || data.error || t('login.errorServer', serverUrl, response.status));
          return;
        }
        const message = response.status >= 500
          ? t('login.errorServer', serverUrl, response.status)
          : data?.error || t('login.errorCreds');
        Alert.alert(t('login.errorTitle'), message);
        return;
      }
      const data = await response.json();
      if (data.mustChangePassword) {
        setTemporaryPassword(password);
        setPassword('');
        setMustChangePassword(true);
        return;
      }
      onLogin(data.token, data.username, data.role);
    } catch (e) {
      Alert.alert(t('login.errorConnectionTitle'), t('login.errorConnection', serverUrl, e.message));
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmPassword) {
      Alert.alert(t('login.errorTitle'), t('login.passwordMismatch'));
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${serverUrl}/api/password/change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          currentPassword: temporaryPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        Alert.alert(t('login.errorTitle'), data.error || t('login.errorCreds'));
        return;
      }
      setTemporaryPassword('');
      onLogin(data.token, data.username, data.role);
    } catch (error) {
      Alert.alert(t('login.errorConnectionTitle'), t('login.errorConnection', serverUrl, error.message));
    } finally {
      setLoading(false);
    }
  };

  if (loginFailure?.code === 'ACCOUNT_SUSPENDED') {
    return (
      <View style={styles.suspendedContainer}>
        <StatusBar barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} backgroundColor={colors.bg0} />
        <View style={styles.suspendedCard}>
          <Text style={styles.suspendedMessage}>{t('login.suspendedMessage')}</Text>
          <Text style={styles.suspendedContact}>{loginFailure.contact || t('login.contactUnavailable')}</Text>
          <TouchableOpacity style={styles.loginBtn} onPress={() => setLoginFailure(null)}>
            <Text style={styles.loginBtnText}>{t('login.backToSignIn')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} backgroundColor={colors.bg0} />

      <View style={styles.inner}>
        {/* Logo */}
        <View style={styles.logoWrap}>
          <View style={styles.logoCircle}>
            <Image source={require('../../assets/icon.png')} style={styles.logoImage} />
          </View>
          <Text style={styles.appName}>YFitops</Text>
        </View>

        {/* Form */}
        <View style={styles.form}>
          {mustChangePassword ? (
            <>
              <Text style={styles.passwordNotice}>{t('login.mustChangePassword')}{'\n'}{t('login.passwordRules')}</Text>
              <View style={styles.inputWrap}>
                <Icon name="lock-closed-outline" size={18} color={colors.textDim} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('login.newPassword')}
                  placeholderTextColor={colors.textFaint}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  maxLength={20}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  onSubmitEditing={handleChangePassword}
                />
              </View>
              <View style={styles.inputWrap}>
                <Icon name="lock-closed-outline" size={18} color={colors.textDim} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('login.confirmPassword')}
                  placeholderTextColor={colors.textFaint}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  maxLength={20}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  onSubmitEditing={handleChangePassword}
                />
              </View>
              <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.showPasswordButton}>
                <Text style={styles.showPasswordText}>{showPass ? t('login.hidePassword') : t('login.showPassword')}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={styles.inputWrap}>
                <Icon name="person-outline" size={18} color={colors.textDim} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('login.username')}
                  placeholderTextColor={colors.textFaint}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <View style={styles.inputWrap}>
                <Icon name="lock-closed-outline" size={18} color={colors.textDim} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('login.password')}
                  placeholderTextColor={colors.textFaint}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={handleLogin}
                />
                <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.eyeBtn}>
                  <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.textDim} />
                </TouchableOpacity>
              </View>
            </>
          )}

          <TouchableOpacity
            style={[styles.loginBtn, loading && styles.loginBtnDisabled]}
            onPress={mustChangePassword ? handleChangePassword : handleLogin}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color="#000" />
              : <Text style={styles.loginBtnText}>{mustChangePassword ? t('login.changePassword') : t('login.signIn')}</Text>
            }
          </TouchableOpacity>
        </View>

      </View>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  suspendedContainer: { flex: 1, backgroundColor: c.bg0, justifyContent: 'center', paddingHorizontal: 24 },
  suspendedCard: { backgroundColor: c.bg2, borderWidth: 1, borderColor: c.border, borderRadius: 18, padding: 24, gap: 18, alignItems: 'center' },
  suspendedMessage: { color: c.text, fontSize: 20, fontWeight: '800', lineHeight: 28, textAlign: 'center' },
  suspendedContact: { color: c.textDim, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: 32 },
  logoWrap: { alignItems: 'center', marginBottom: 52 },
  logoCircle: { width: 110, height: 110, borderRadius: 55, overflow: 'hidden', marginBottom: 20, borderWidth: 2, borderColor: '#1ed76066' },
  appName: { fontSize: 34, fontWeight: '800', color: c.text, letterSpacing: -1 },
  logoImage: { width: 110, height: 110 },
  form: { gap: 12 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.bg2, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14 },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: c.text, fontSize: 15, paddingVertical: 16 },
  eyeBtn: { padding: 8 },
  passwordNotice: { color: c.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 4 },
  showPasswordButton: { alignSelf: 'flex-end', paddingVertical: 6, paddingHorizontal: 8 },
  showPasswordText: { color: c.textDim, fontSize: 13 },
  loginBtn: { backgroundColor: '#1ed760', borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  loginBtnDisabled: { opacity: 0.6 },
  loginBtnText: { color: '#000', fontWeight: '800', fontSize: 16, letterSpacing: 0.3 },

});
