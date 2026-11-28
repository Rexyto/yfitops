import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const ICONS = {
  home: 'home',
  'home-outline': 'home-outline',
  search: 'search',
  'search-outline': 'search-outline',
  library: 'library',
  'library-outline': 'library-outline',
  person: 'person',
  'person-outline': 'person-outline',
  'lock-closed-outline': 'lock-closed-outline',
  'eye-outline': 'eye-outline',
  'eye-off-outline': 'eye-off-outline',
  heart: 'heart',
  'heart-outline': 'heart-outline',
  albums: 'albums',
  'musical-note': 'musical-note',
  'musical-notes': 'musical-notes',
  add: 'add',
  pin: 'pin',
  'grid-outline': 'grid-outline',
  'list': 'list',
  'list-outline': 'list-outline',
  'swap-vertical-outline': 'swap-vertical-outline',
  play: 'play',
  stop: 'stop',
  pause: 'pause',
  'radio-outline': 'radio-outline',
  'play-skip-forward': 'play-skip-forward',
  'play-skip-back': 'play-skip-back',
  repeat: 'repeat',
  shuffle: 'shuffle',
  'chevron-down': 'chevron-down',
  'chevron-back': 'chevron-back',
  'chevron-forward': 'chevron-forward',
  'ellipsis-horizontal': 'ellipsis-horizontal',
  'ellipsis-vertical': 'ellipsis-vertical',
  'close-outline': 'close-outline',
  'close-circle': 'close-circle',
  'trash-outline': 'trash-outline',
  'refresh-outline': 'refresh-outline',
  reload: 'reload',
  sync: 'sync',
  camera: 'camera',
  'cloud-upload-outline': 'cloud-upload-outline',
  'checkmark-circle': 'checkmark-circle',
  'time-outline': 'time-outline',
  'arrow-up-circle': 'arrow-up-circle',
  'download-outline': 'download-outline',
  'share-outline': 'share-outline',
  'globe-outline': 'globe-outline',
  'image-outline': 'image-outline',
  'people-outline': 'people-outline',
  'add-circle-outline': 'add-circle-outline',
  'remove-circle-outline': 'remove-circle-outline',
  'settings-outline': 'settings-outline',
  'information-circle-outline': 'information-circle-outline',
  'volume-high': 'volume-high',
  'log-out-outline': 'log-out-outline',
};

function SpotifyMark({ size, style }) {
  const arc = (width, height, top, borderWidth) => ({
    position: 'absolute',
    left: size * (1 - width) / 2,
    top: size * top,
    width: size * width,
    height: size * height,
    borderTopWidth: size * borderWidth,
    borderTopColor: '#07110a',
    borderTopLeftRadius: size,
    borderTopRightRadius: size,
  });
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#1ed760', overflow: 'hidden' }, style]} accessible={false}>
      <View style={arc(0.7, 0.26, 0.27, 0.075)} />
      <View style={arc(0.56, 0.22, 0.46, 0.07)} />
      <View style={arc(0.42, 0.18, 0.64, 0.065)} />
    </View>
  );
}

export default function Icon({ name, size = 24, color = '#fff', style }) {
  if (name === 'spotify') return <SpotifyMark size={size} style={style} />;
  const iconName = ICONS[name] || 'help-circle-outline';
  const glyph = Ionicons.glyphMap[iconName];
  return (
    <Text
      allowFontScaling={false}
      style={[
        {
          color,
          fontFamily: 'ionicons',
          fontSize: size,
          includeFontPadding: false,
          lineHeight: size + 4,
          textAlign: 'center',
          textAlignVertical: 'center',
        },
        style,
      ]}
    >
      {String.fromCodePoint(glyph)}
    </Text>
  );
}
