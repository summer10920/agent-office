import { useEffect, useRef, type RefObject } from "react";

const EDGE = 90; // px from the border that starts scrolling
const MAX_SPEED = 900; // px per second at the very border
const KEY_STEP = 160;

/** Pans `scroll` sideways while the mouse is near the left/right border of `stage`; the arrow keys work too. */
export function useEdgePan(stage: RefObject<HTMLElement | null>, scroll: RefObject<HTMLElement | null>, paused: boolean): void {
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    const el = stage.current!;
    const sc = scroll.current!;
    let vx = 0;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (vx !== 0) sc.scrollLeft += vx * dt;
      raf = vx !== 0 ? requestAnimationFrame(loop) : 0;
    };
    const speed = (distance: number) => MAX_SPEED * Math.pow(Math.max(0, 1 - distance / EDGE), 1.5);
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || pausedRef.current) { vx = 0; return; }
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      vx = x < EDGE ? -speed(x) : x > r.width - EDGE ? speed(r.width - x) : 0;
      if (vx !== 0 && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    };
    const stop = () => { vx = 0; };
    const onKey = (e: KeyboardEvent) => {
      if (pausedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)) return;
      sc.scrollBy({ left: e.key === "ArrowLeft" ? -KEY_STEP : KEY_STEP, behavior: "smooth" });
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", stop);
    window.addEventListener("blur", stop);
    document.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", stop);
      window.removeEventListener("blur", stop);
      document.removeEventListener("keydown", onKey);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [stage, scroll]);
}
