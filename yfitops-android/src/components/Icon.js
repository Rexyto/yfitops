import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

const ICONS = {
  home: <>
    <Path d="m3 10 9-7 9 7" />
    <Path d="M5 9v12h14V9M9 21v-7h6v7" />
  </>,
  search: <><Circle cx="10.8" cy="10.8" r="6.8" /><Path d="m16 16 4.2 4.2" /></>,
  library: <>
    <Path d="M4 5.5h14.5A1.5 1.5 0 0 1 20 7v13H5.5A1.5 1.5 0 0 1 4 18.5z" />
    <Path d="M4 9h16M8 5.5V20" />
  </>,
  person: <><Circle cx="12" cy="8" r="3.5" /><Path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>,
  lock: <><Rect x="4.5" y="10" width="15" height="11" rx="2" /><Path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>,
  eye: <><Path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z" /><Circle cx="12" cy="12" r="2.5" /></>,
  eyeOff: <><Path d="m3 3 18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.2 0 9.5 6 9.5 6a16 16 0 0 1-3.1 3.8M6.2 6.4C3.8 8 2.5 12 2.5 12s3.3 6 9.5 6a10 10 0 0 0 3-.5" /><Path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  heart: <Path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8Z" />,
  note: <><Path d="M9 18V5l12-2v13" /><Circle cx="6" cy="18" r="3" /><Circle cx="18" cy="16" r="3" /></>,
  add: <Path d="M12 5v14M5 12h14" />,
  pin: <><Path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><Circle cx="12" cy="10" r="2.5" /></>,
  grid: <><Rect x="3.5" y="3.5" width="7" height="7" rx="1" /><Rect x="13.5" y="3.5" width="7" height="7" rx="1" /><Rect x="3.5" y="13.5" width="7" height="7" rx="1" /><Rect x="13.5" y="13.5" width="7" height="7" rx="1" /></>,
  list: <><Path d="M9 6h12M9 12h12M9 18h12" /><Circle cx="4.5" cy="6" r=".7" /><Circle cx="4.5" cy="12" r=".7" /><Circle cx="4.5" cy="18" r=".7" /></>,
  swap: <><Path d="M7 3v18m0 0-4-4m4 4 4-4M17 21V3m0 0-4 4m4-4 4 4" /></>,
  play: <Path d="m7 4 13 8-13 8z" />,
  stop: <Rect x="5" y="5" width="14" height="14" rx="1" />,
  pause: <><Rect x="6" y="4" width="4" height="16" rx="1" /><Rect x="14" y="4" width="4" height="16" rx="1" /></>,
  radio: <><Circle cx="12" cy="12" r="9" /><Circle cx="12" cy="12" r="5" /><Circle cx="12" cy="12" r="1" /><Path d="m18.5 5.5 2-2" /></>,
  skipForward: <><Path d="M5 5v14l9-7z" /><Path d="M19 5v14" /></>,
  skipBack: <><Path d="M19 5v14l-9-7z" /><Path d="M5 5v14" /></>,
  repeat: <><Path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" /></>,
  shuffle: <><Path d="m16 3 5 5-5 5M3 7h2c5 0 9 10 14 10h2M16 16l5 5-5-5M3 17h2c1.7 0 3.1-1.6 4.4-3.5M14.2 9.2C15.1 8 16 7 17 7h4" /></>,
  chevronDown: <Path d="m6 9 6 6 6-6" />,
  chevronBack: <Path d="m15 18-6-6 6-6" />,
  chevronForward: <Path d="m9 18 6-6-6-6" />,
  ellipsisHorizontal: <><Circle cx="5" cy="12" r="1" /><Circle cx="12" cy="12" r="1" /><Circle cx="19" cy="12" r="1" /></>,
  ellipsisVertical: <><Circle cx="12" cy="5" r="1" /><Circle cx="12" cy="12" r="1" /><Circle cx="12" cy="19" r="1" /></>,
  close: <Path d="m6 6 12 12M18 6 6 18" />,
  closeCircle: <><Circle cx="12" cy="12" r="9" /><Path d="m9 9 6 6m0-6-6 6" /></>,
  trash: <><Path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6" /></>,
  refresh: <><Path d="M20 7v5h-5M4 17v-5h5" /><Path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3" /></>,
  camera: <><Path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z" /><Circle cx="12" cy="13" r="3.5" /></>,
  cloudUpload: <><Path d="M7 18H6a4 4 0 1 1 .8-7.9A5.5 5.5 0 0 1 17.5 9a4.5 4.5 0 0 1 .5 9h-1" /><Path d="M12 21V12m-4 4 4-4 4 4" /></>,
  checkCircle: <><Circle cx="12" cy="12" r="9" /><Path d="m8 12 2.5 2.5L16.5 9" /></>,
  time: <><Circle cx="12" cy="12" r="9" /><Path d="M12 7v5l3 2" /></>,
  arrowUpCircle: <><Circle cx="12" cy="12" r="9" /><Path d="M12 17V7m-4 4 4-4 4 4" /></>,
  download: <><Path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" /></>,
  share: <><Circle cx="18" cy="5" r="3" /><Circle cx="6" cy="12" r="3" /><Circle cx="18" cy="19" r="3" /><Path d="m8.7 10.7 6.6-4.4m-6.6 7 6.6 4.4" /></>,
  globe: <><Circle cx="12" cy="12" r="9" /><Ellipse cx="12" cy="12" rx="4" ry="9" /><Path d="M3 12h18M5.5 6.5h13M5.5 17.5h13" /></>,
  image: <><Rect x="3" y="4" width="18" height="16" rx="2" /><Circle cx="8.5" cy="9" r="1.5" /><Path d="m21 15-5-5L5 20" /></>,
  people: <><Circle cx="9" cy="8" r="3" /><Path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1" /></>,
  addCircle: <><Circle cx="12" cy="12" r="9" /><Path d="M12 8v8m-4-4h8" /></>,
  removeCircle: <><Circle cx="12" cy="12" r="9" /><Path d="M8 12h8" /></>,
  settings: <><Path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4" /><Circle cx="12" cy="12" r="5" /><Circle cx="12" cy="12" r="1.5" /></>,
  info: <><Circle cx="12" cy="12" r="9" /><Path d="M12 11v5m0-8h.01" /></>,
  volume: <><Path d="M3 9v6h4l5 4V5L7 9H3Z" /><Path d="M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></>,
  logout: <><Path d="M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5m5 14 5-5-5-5m5 5H9" /></>,
  phone: <><Rect x="6" y="2.5" width="12" height="19" rx="2" /><Path d="M10 18.5h4" /></>,
  create: <><Path d="m15 5 4 4M4 20l4-.8L20 7a2.8 2.8 0 0 0-4-4L4 15l-.8 5Z" /></>,
  help: <><Circle cx="12" cy="12" r="9" /><Path d="M9.5 9a2.5 2.5 0 1 1 4.5 1.5c-1.2 1.1-2 1.5-2 3m0 3h.01" /></>,
};

const ICON_ALIASES = {
  'home-outline': 'home',
  'search-outline': 'search',
  'library-outline': 'library',
  albums: 'library',
  'person-outline': 'person',
  'lock-closed-outline': 'lock',
  'eye-outline': 'eye',
  'eye-off-outline': 'eyeOff',
  'heart-outline': 'heart',
  'musical-note': 'note',
  'musical-notes': 'note',
  'grid-outline': 'grid',
  'list-outline': 'list',
  'swap-vertical-outline': 'swap',
  'radio-outline': 'radio',
  'play-skip-forward': 'skipForward',
  'play-skip-back': 'skipBack',
  'chevron-down': 'chevronDown',
  'chevron-back': 'chevronBack',
  'chevron-forward': 'chevronForward',
  'ellipsis-horizontal': 'ellipsisHorizontal',
  'ellipsis-vertical': 'ellipsisVertical',
  'close-outline': 'close',
  'close-circle': 'closeCircle',
  'trash-outline': 'trash',
  'refresh-outline': 'refresh',
  reload: 'refresh',
  sync: 'refresh',
  'cloud-upload-outline': 'cloudUpload',
  'checkmark-circle': 'checkCircle',
  'time-outline': 'time',
  'arrow-up-circle': 'arrowUpCircle',
  'download-outline': 'download',
  'share-outline': 'share',
  'globe-outline': 'globe',
  'image-outline': 'image',
  'people-outline': 'people',
  'add-circle-outline': 'addCircle',
  'remove-circle-outline': 'removeCircle',
  'settings-outline': 'settings',
  'information-circle-outline': 'info',
  'volume-high': 'volume',
  'log-out-outline': 'logout',
  'phone-portrait-outline': 'phone',
  'create-outline': 'create',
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
  const resolvedName = ICON_ALIASES[name] || name;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      accessible={false}
    >
      {ICONS[resolvedName] || ICONS.help}
    </Svg>
  );
}
