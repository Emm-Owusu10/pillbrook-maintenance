import { useEffect, useRef } from "react";

// A confirmation inside the page, used instead of a browser pop-up: it can be styled, read by screen
// readers and tested. Focus moves to it when it opens, so keyboard users land on the question.
export default function ConfirmPanel({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  working = false,
  error = "",
  danger = false,
}) {
  const panel = useRef(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);

  return (
    <div className="confirm" role="group" aria-label={title} tabIndex={-1} ref={panel}>
      <p>
        <strong>{title}</strong>
      </p>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="confirm-buttons">
        <button type="button" className={danger ? "danger" : undefined} onClick={onConfirm} disabled={working}>
          {working ? "Working..." : confirmLabel}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={working}>
          Cancel
        </button>
      </div>
    </div>
  );
}