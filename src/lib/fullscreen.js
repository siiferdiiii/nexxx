export function isFullscreenSupported() {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

export function isFullscreenActive() {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

export function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  return (
    window.innerWidth <= 1024 ||
    Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
}

// Wajib dipanggil SECARA SINKRON di dalam event klik pengguna agar browser mengizinkan Fullscreen!
export function enterFullscreenSync() {
  if (typeof document === 'undefined') return Promise.resolve(false);
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) {
      return el
        .requestFullscreen({ navigationUI: 'hide' })
        .then(() => true)
        .catch(() => {
          // Coba ulang tanpa opsi navigationUI jika browser lama menolak
          return el
            .requestFullscreen()
            .then(() => true)
            .catch(() => false);
        });
    }
    if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
      return Promise.resolve(true);
    }
  } catch {
    return Promise.resolve(false);
  }
  return Promise.resolve(false);
}

export function exitFullscreenSafe() {
  if (typeof document === 'undefined') return Promise.resolve();
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      return document.exitFullscreen().catch(() => {});
    }
    if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    }
  } catch {
    // abaikan
  }
  return Promise.resolve();
}
