import { useToasts } from './useToasts.js';

/** Copy text, and say so. Falls back to the old way where the clipboard API is refused. */
export function useClipboard() {
  const toasts = useToasts();

  async function copy(text, what = 'Copied') {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) {
        toasts.error('The browser did not allow copying. Select the text and copy it by hand.');
        return false;
      }
    }
    toasts.note(what);
    return true;
  }

  return { copy };
}
