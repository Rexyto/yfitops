import React, { useContext, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MusicContext } from '../context/MusicContext';
import { useSettings } from '../context/SettingsContext';
import { useTheme } from '../theme';
import { resolveMediaUrl } from '../utils/mediaUrl';

export default function ProfileAvatarButton({ onPress, size = 40 }) {
  const { profile, SERVER_URL } = useContext(MusicContext);
  const { profilePicture } = useSettings();
  const { colors } = useTheme();
  const [failedAvatarUris, setFailedAvatarUris] = useState([]);
  const avatarUris = [resolveMediaUrl(SERVER_URL, profile?.avatarUrl), profilePicture]
    .filter((uri, index, urls) => uri && urls.indexOf(uri) === index && !failedAvatarUris.includes(uri));
  const avatar = avatarUris[0] || null;
  const initial = String(profile?.username || 'Y').slice(0, 1).toUpperCase();

  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.button, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.bg3 }]}
      accessibilityRole="button"
      accessibilityLabel={profile?.username || 'Perfil'}
    >
      {avatar ? (
        <Image
          source={{ uri: avatar }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          onError={() => setFailedAvatarUris(current => current.includes(avatar) ? current : [...current, avatar])}
        />
      ) : (
        <View style={[styles.initialWrap, { width: size, height: size }]}>
          <Text style={[styles.initial, { color: colors.text }]}>{initial}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initialWrap: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 17, fontWeight: '800' },
});
