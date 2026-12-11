let activeListener = null;

export function registerConfirmListener(listener) {
  activeListener = listener;
  return () => {
    if (activeListener === listener) {
      activeListener = null;
    }
  };
}

/**
 * Opens the app's custom confirmation modal and resolves to `true` (confirmed)
 * or `false` (cancelled).
 *
 * @param {string | {
 *   title?: string,
 *   message: string,
 *   confirmLabel?: string,
 *   cancelLabel?: string,
 *   tone?: 'primary' | 'emerald' | 'amber' | 'danger',
 * }} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog(options) {
  const normalized =
    typeof options === 'string'
      ? { message: options }
      : { ...(options || {}) };

  if (!activeListener) {
    return Promise.resolve(
      typeof window !== 'undefined' ? window.confirm(normalized.message || '') : false
    );
  }

  return new Promise((resolve) => {
    activeListener({
      title: normalized.title || 'Please Confirm',
      message: normalized.message || '',
      confirmLabel: normalized.confirmLabel || 'Confirm',
      cancelLabel: normalized.cancelLabel || 'Cancel',
      tone: normalized.tone || 'primary',
      landscapeOnMobile: Boolean(normalized.landscapeOnMobile),
      resolve,
    });
  });
}
