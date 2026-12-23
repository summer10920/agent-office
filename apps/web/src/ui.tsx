import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { COLOR_HEX, type ColorName, type Status } from "@agent-office/shared";
import { STATUS_ZH } from "./api";

export function AgentTag({ id, n, color, status }: { id: string; n: number; color: ColorName; status?: Status }) {
  return (
    <span className="agent-tag">
      <span className="dot" style={{ background: COLOR_HEX[color] }} aria-hidden="true" />
      <strong>{id}</strong>
      <span className="muted">#{n}</span>
      {status && <StatusChip status={status} />}
    </span>
  );
}

function StatusChip({ status }: { status: Status }) {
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

/** Copies `text`. When the browser refuses, it selects the text in `source` so the user can copy it by hand. */
export function CopyButton({ text, label = "複製", source, small = false }: { text: string; label?: string; source: RefObject<HTMLElement | null>; small?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setState("copied"),
      () => {
        const el = source.current;
        if (el instanceof HTMLInputElement) el.select();
        else if (el) getSelection()?.selectAllChildren(el);
        setState("failed");
      },
    );
  return (
    <>
      <button className={small ? "small-btn" : ""} onClick={() => void copy()}>{state === "copied" ? "已複製" : state === "failed" ? "已選取，請手動複製" : label}</button>
      <span className="sr-only" role="status">{state === "copied" ? "已複製" : state === "failed" ? "無法自動複製，已選取文字" : ""}</span>
    </>
  );
}

/** One sentence to paste to an agent. Only for text that works as it is. */
export function CopyLine({ text }: { text: string }) {
  const ref = useRef<HTMLElement>(null);
  return <div className="copy-line"><code ref={ref}>{text}</code><CopyButton small text={text} source={ref} /></div>;
}

/** A command or a config file to paste somewhere. */
export function CopyBlock({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLPreElement>(null);
  return <><pre ref={ref} className="mono snippet">{text}</pre><CopyButton text={text} label={label} source={ref} /></>;
}
