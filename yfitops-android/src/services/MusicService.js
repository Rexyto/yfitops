import TrackPlayer, { Event } from 'react-native-track-player';

export default async function MusicService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    TrackPlayer.play().catch(error => console.error('Could not resume from media controls:', error));
  });
  TrackPlayer.addEventListener(Event.RemotePause, () => {
    TrackPlayer.pause().catch(error => console.error('Could not pause from media controls:', error));
  });
  TrackPlayer.addEventListener(Event.RemoteNext, async () => {
    try {
      await TrackPlayer.skipToNext();
      await TrackPlayer.play();
    } catch (error) {
      console.error('Could not skip from media controls:', error);
    }
  });
  TrackPlayer.addEventListener(Event.RemotePrevious, async () => {
    try {
      const [progress, activeIndex] = await Promise.all([
        TrackPlayer.getProgress(),
        TrackPlayer.getActiveTrackIndex(),
      ]);
      if (progress.position > 3 || activeIndex === undefined || activeIndex === 0) {
        await TrackPlayer.seekTo(0);
        return;
      }
      await TrackPlayer.skipToPrevious();
      await TrackPlayer.play();
    } catch (error) {
      console.error('Could not seek backward from media controls:', error);
    }
  });
  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    TrackPlayer.reset().catch(error => console.error('Could not stop playback:', error));
  });
  TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => {
    TrackPlayer.seekTo(position).catch(error => console.error('Could not seek from media controls:', error));
  });

}