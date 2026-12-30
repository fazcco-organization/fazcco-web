"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";
import Icon from "./icon";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  maxWidthClass?: string;
  typography?: "display" | "sans";
};

/** Native <dialog>-backed modal following the FAZCCO square surface and backdrop tokens. */
export function Modal({ open, onClose, title, children, maxWidthClass = "max-w-lg", typography = "display" }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const titleClass =
    typography === "sans"
      ? "font-sans text-lg font-semibold leading-[1.3] tracking-[-0.015em] sm:text-xl"
      : "font-display text-2xl leading-tight";

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={`m-auto w-[calc(100%-2rem)] ${maxWidthClass} max-h-[calc(100dvh-2rem)] overflow-y-auto border border-ink/20 bg-paper p-0 font-sans text-ink backdrop:bg-black/55`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-ink/15 px-5 py-4 sm:px-6">
        <h2 id={titleId} className={titleClass}>{title}</h2>
        <button type="button" className="grid size-11 shrink-0 place-items-center hover:bg-ink/10" aria-label="Close dialog" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </dialog>
  );
}

type ConfirmProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  typography?: "display" | "sans";
};

export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = "Confirm", cancelLabel = "Cancel", busy, typography = "display" }: ConfirmProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-md" typography={typography}>
      <p className="text-sm leading-6">{description}</p>
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
        <Button onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}
