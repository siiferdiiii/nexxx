import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

const FeedbackContext = createContext(null);

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type, message) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast]
  );

  const notify = useMemo(
    () => ({
      success: (msg) => pushToast('success', msg),
      error: (msg) => pushToast('error', msg),
      info: (msg) => pushToast('info', msg),
    }),
    [pushToast]
  );

  const confirm = useCallback(
    ({
      title = 'Konfirmasi Tindakan',
      description = '',
      confirmLabel = 'Lanjutkan',
      cancelLabel = 'Batal',
      tone = 'primary',
    }) =>
      new Promise((resolve) => {
        setDialog({
          title,
          description,
          confirmLabel,
          cancelLabel,
          tone,
          resolve,
        });
      }),
    []
  );

  const closeDialog = useCallback((accepted) => {
    setDialog((cur) => {
      if (cur?.resolve) cur.resolve(Boolean(accepted));
      return null;
    });
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') closeDialog(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, closeDialog]);

  const ctxValue = useMemo(() => ({ notify, confirm }), [notify, confirm]);

  return (
    <FeedbackContext.Provider value={ctxValue}>
      {children}

      {/* Toast Stack */}
      <div className="toast-viewport" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className={`toast-card is-${t.type}`}
              role="status"
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                {t.type === 'success' && (
                  <CheckCircle2 size={18} style={{ color: 'var(--emerald)', flexShrink: 0, marginTop: 1 }} />
                )}
                {t.type === 'error' && (
                  <AlertTriangle size={18} style={{ color: 'var(--crimson)', flexShrink: 0, marginTop: 1 }} />
                )}
                {t.type === 'info' && (
                  <Info size={18} style={{ color: 'var(--cobalt)', flexShrink: 0, marginTop: 1 }} />
                )}
                <span>{t.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Tutup notifikasi"
                style={{
                  background: 'none',
                  border: 0,
                  padding: 2,
                  color: 'var(--ink-muted)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <X size={15} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Accessible Confirm Dialog */}
      <AnimatePresence>
        {dialog && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => closeDialog(false)}
          >
            <motion.div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-labelledby="nx-dialog-title"
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 id="nx-dialog-title" style={{ fontSize: '19px', fontWeight: 800, letterSpacing: '-0.02em' }}>
                {dialog.title}
              </h3>
              {dialog.description && (
                <p style={{ marginTop: '10px', color: 'var(--ink-secondary)', fontSize: '14.5px', whiteSpace: 'pre-line' }}>
                  {dialog.description}
                </p>
              )}
              <div style={{ marginTop: '22px', display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-subtle" onClick={() => closeDialog(false)}>
                  {dialog.cancelLabel}
                </button>
                <button
                  type="button"
                  autoFocus
                  className={`btn ${dialog.tone === 'danger' ? 'btn-danger' : 'btn-accent'}`}
                  onClick={() => closeDialog(true)}
                >
                  {dialog.confirmLabel}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  return useContext(FeedbackContext);
}
