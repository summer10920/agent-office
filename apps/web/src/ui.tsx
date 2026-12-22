import { useEffect, useRef, type ReactNode } from "react";
import { COLOR_HEX } from "@agent-office/shared";
import type { ColorName, Status } from "@agent-office/shared";
import { STATUS_ZH } from "./api";

export function AgentTag({ id, n, color, status }: { id: string; n: number; color: ColorName; status?: Status }) {
  return (
    <span className="agent-tag">
      <span className="dot" style={{ background: COLOR_HEX[color] ?? "#888" }} aria-hidden="true" />
      <strong>{id}</strong>
      <span className="muted">#{n}</span>
      {status && <StatusChip status={status} />}
    </span>
  );
}

export function StatusChip({ status }: { status: Status }) {
  return <span className={`chip st-${status}`}>{STATUS_ZH[status]}</span>;
}

/** Simple modal dialog built on <dialog>. */
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal" aria-label={title} onCancel={(e) => { if (!onClose) e.preventDefault(); else onClose(); }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function Confirm({
  title, message, confirmLabel = "確定", onConfirm, onCancel,
}: { title: string; message: ReactNode; confirmLabel?: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div className="modal-body">{message}</div>
      <div className="row end">
        <button onClick={onCancel}>取消</button>
        <button className="danger" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
