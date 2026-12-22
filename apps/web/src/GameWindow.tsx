import { useEffect, useRef, type ReactNode } from "react";

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Pixel-framed window centered over the stage. Traps focus, closes on Escape / backdrop click, restores focus. */
// Stack of open windows: only the top one reacts to Escape / Tab.
const stack: symbol[] = [];

export function GameWindow({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const idRef = useRef(Symbol("win"));
  useEffect(() => {
    const id = idRef.current;
    stack.push(id);
    return () => { const i = stack.indexOf(id); if (i >= 0) stack.splice(i, 1); };
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    // A pointer click on the canvas may steal focus right after mounting; take it back.
    const t = setTimeout(() => { if (!ref.current?.contains(document.activeElement)) closeRef.current?.focus(); }, 50);
    return () => {
      clearTimeout(t);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (stack[stack.length - 1] !== idRef.current) return;
    // A nested <dialog> (confirm / token) handles its own keys.
    if (ref.current?.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !ref.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !ref.current?.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const keyRef = useRef(onKeyDown);
  keyRef.current = onKeyDown;
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  return (
    <div className="win-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`win px${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="win-title">
          <h2>{title}</h2>
          <button ref={closeRef} className="win-close" onClick={onClose} aria-label={`關閉${title}`}>X</button>
        </div>
        <div className="win-body">{children}</div>
      </div>
    </div>
  );
}
