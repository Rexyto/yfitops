export async function writeClipboardText(text) {
  const value = String(text ?? '');
  const electronWriteText = window.electronAPI?.writeClipboardText;
  if (typeof electronWriteText === 'function') {
    await electronWriteText(value);
    return;
  }

  let clipboardError = null;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch (error) {
      clipboardError = error;
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  let copied = false;
  try {
    textarea.select();
    copied = typeof document.execCommand === 'function' && document.execCommand('copy');
  } finally {
    textarea.remove();
  }
  if (!copied) {
    throw clipboardError || new Error('No se pudo copiar el texto al portapapeles');
  }
}
