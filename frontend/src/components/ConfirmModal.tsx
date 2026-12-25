import type { ReactNode } from "react";
import Modal from "./Modal";
import "./ConfirmModal.css";

interface ConfirmModalProps {
  title: string;
  message: string;
  /** Drawn between the message and the buttons: a way to read more about
   *  the consequence, such as a help link. Never a second message. */
  children?: ReactNode;
  /** The bare verb of the action, never "OK" and never a second copy of the
   *  title (documentation.md §11): "Delete", "Stop", "Move". It has
   *  no default for that reason — the button the reader pressed to get here is
   *  what says the whole thing. */
  confirmLabel: string;
  /** Paints the confirm button as destructive (delete, replace, stop). */
  danger?: boolean;
  /** Not to be confirmed for a moment: the button ignores a press and says so
   *  in `aria-disabled`, and keeps the focus `disabled` would drop. */
  held?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** The app's only confirmation dialog — `window.confirm` is never used. */
export default function ConfirmModal({
  title,
  message,
  children,
  confirmLabel,
  danger,
  held = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="confirm-message">{message}</p>
      {children}
      <div className="confirm-actions">
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? "button button-danger" : "button button-primary"}
          aria-disabled={held || undefined}
          onClick={() => {
            if (!held) onConfirm();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
