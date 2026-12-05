import React, { useEffect } from 'react';
import { useCampaignStore } from '../store/useCampaignStore';

export function Toast() {
  const toast = useCampaignStore((s) => s.toast);
  const clearToast = useCampaignStore((s) => s.clearToast);
  const undoDelete = useCampaignStore((s) => s.undoDelete);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(clearToast, toast.undoable ? 8000 : 3400);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  return (
    <div
      className={`toast${toast ? ' show' : ''}${toast?.undoable ? ' has-action' : ''}`}
      role="status"
      aria-live="polite"
    >
      {toast?.message}
      {toast?.undoable && (
        <button type="button" className="button toast-undo" onClick={undoDelete}>
          撤销
        </button>
      )}
    </div>
  );
}
