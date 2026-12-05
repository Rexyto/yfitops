export async function getPcDeviceName() {
  try {
    const name = await window.electronAPI?.getDeviceName?.();
    if (typeof name === 'string' && name.trim()) return name.trim();
  } catch {
    // Fall back to the platform label when the desktop IPC is unavailable.
  }

  const platform = window.electronAPI?.platform;
  if (platform === 'win32') return 'Windows PC';
  if (platform === 'darwin') return 'macOS';
  if (platform === 'linux') return 'Linux PC';
  return 'YFitops PC';
}
