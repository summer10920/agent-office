import { useCallback, useEffect, useRef, useState } from "react";
import type { Snapshot } from "@agent-office/shared";
import { errMsg } from "./api";
import { notifier, notifyState } from "./notify";
import { watchState } from "./watch";
import { useApp } from "./ctx";
import { COLOR_HEX } from "@agent-office/shared";
import { Office2D } from "./office2d/engine";
import { GameWindow } from "./GameWindow";
import { AgentCard } from "./AgentCard";
import { AgentsView } from "./AgentsView";
import { SkillsView } from "./SkillsView";
import { AdminView } from "./AdminView";
import { TeamView } from "./TeamView";
import { RulesView } from "./RulesView";
import { ArchiveView, ExportView } from "./ExportView";

type WinId = "skills" | "agents" | "team" | "admin" | "rules" | "export" | "archive";
const TITLES: Record<WinId, string> = { skills: "書櫃", agents: "我的 agent", team: "團隊", admin: "管理（伺服器機櫃）", rules: "辦公室說明", export: "影印機：匯出對話紀錄", archive: "檔案櫃：全站匯出" };
const HINT_KEY = "ao-hint-dismissed";

export function OfficeView({ onLogout }: { onLogout: () => void }) {
  const { me, toast } = useApp();
  const user = me.user;
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Office2D | null>(null);
  const snapRef = useRef<Snapshot | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [win, setWin] = useState<WinId | null>(null);
  const [hint, setHint] = useState(() => localStorage.getItem(HINT_KEY) !== "1");

  const openWin = useCallback((id: WinId) => {
    if ((id === "admin" || id === "archive") && !user.is_admin) return;
    setWin(id);
  }, [user.is_admin]);
  const openRef = useRef(openWin);
  openRef.current = openWin;

  // Engine lifecycle + letterboxed 8:5 canvas sizing.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const stage = stageRef.current!;
    const engine = new Office2D(canvas, {
      onSelect: (id) => setSelected(id),
      ...hotspotOptions((id) => openRef.current(id)),
    });
    engine.exactFit = true;
    engineRef.current = engine;
    const sc = scrollRef.current!;
    let centered = false;
    const updateEdges = () => {
      const max = sc.scrollWidth - sc.clientWidth;
      setEdges((p) => {
        const n = { left: sc.scrollLeft > 2, right: sc.scrollLeft < max - 2 };
        return p.left === n.left && p.right === n.right ? p : n;
      });
    };
    sc.addEventListener("scroll", updateEdges, { passive: true });
    const resize = () => {
      // The scene always fills the full height; when it is wider than the screen the stage scrolls sideways.
      const ch = Math.max(1, stage.clientHeight);
      const cssH = ch;
      const cssW = Math.round((ch * 8) / 5);
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        if (snapRef.current) engine.update(snapRef.current);
      }
      if (!centered && sc.scrollWidth > sc.clientWidth) {
        sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) / 2;
        centered = true;
      }
      updateEdges();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    if (snapRef.current) engine.update(snapRef.current);
    return () => {
      sc.removeEventListener("scroll", updateEdges);
      ro.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Hotspot labels follow the user and the shelf contents.
  useEffect(() => {
    applyHotspots(engineRef.current, user.is_admin, snap?.skills.filter((s) => !s.reviewed).length ?? 0);
  }, [user.is_admin, snap?.skills]);

  // Live state: pushed over a WebSocket, polled while that is down.
  // With notifications on it keeps running in a hidden tab, which is when they are needed.
  useEffect(() => {
    const notify = notifier(user.user_name!);
    return watchState((s) => {
      notify(s);
      snapRef.current = s;
      setSnap(s);
      engineRef.current?.update(s);
    }, (e) => toast(errMsg(e)), () => notifyState() === "on");
  }, [toast, user.user_name]);

  // Escape closes the character card when no window is open.
  useEffect(() => {
    if (win) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected) choose(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const choose = (id: string | null) => {
    setSelected(id);
    engineRef.current?.select(id);
  };

  const dismissHint = () => {
    localStorage.setItem(HINT_KEY, "1");
    setHint(false);
  };

  const agent = snap?.agents.find((a) => a.id === selected) ?? null;
  const person = agent ? snap?.people.find((p) => p.user === agent.user) : undefined;

  const entries: { id: WinId; key: string; label: string }[] = [
    { id: "skills", key: "B", label: "書櫃（B）" },
    { id: "agents", key: "P", label: "打卡機：我的 agent（P）" },
    { id: "team", key: "M", label: "黑板：團隊（M）" },
    { id: "export", key: "E", label: "影印機：匯出對話紀錄（E）" },
    ...(user.is_admin ? [{ id: "admin" as WinId, key: "S", label: "機房：管理（S）" }, { id: "archive" as WinId, key: "A", label: "檔案櫃：全站匯出（A）" }] : []),
  ];
  const [badgeOpen, setBadgeOpen] = useState(false);
  const avatar = COLOR_HEX[me.agents[0]?.color ?? "gray"] ?? "#888";

  // Move the mouse to the left/right border of the screen to pan the office (arrow keys work too).
  const winOpenRef = useRef(false);
  winOpenRef.current = win !== null;
  useEffect(() => {
    const stage = stageRef.current!;
    const sc = scrollRef.current!;
    const EDGE = 90; // px from the border that starts scrolling
    const MAX_SPEED = 900; // px per second at the very border
    let vx = 0;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (vx !== 0) sc.scrollLeft += vx * dt;
      raf = vx !== 0 ? requestAnimationFrame(loop) : 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || winOpenRef.current) { vx = 0; return; }
      const r = stage.getBoundingClientRect();
      const x = e.clientX - r.left;
      let v = 0;
      if (x < EDGE) v = -MAX_SPEED * Math.pow(Math.max(0, 1 - x / EDGE), 1.5);
      else if (x > r.width - EDGE) v = MAX_SPEED * Math.pow(Math.max(0, 1 - (r.width - x) / EDGE), 1.5);
      vx = v;
      if (v !== 0 && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    };
    const stop = () => { vx = 0; };
    const onKey = (e: KeyboardEvent) => {
      if (winOpenRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)) return;
      sc.scrollBy({ left: e.key === "ArrowLeft" ? -160 : 160, behavior: "smooth" });
    };
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerleave", stop);
    window.addEventListener("blur", stop);
    document.addEventListener("keydown", onKey);
    return () => {
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", stop);
      window.removeEventListener("blur", stop);
      document.removeEventListener("keydown", onKey);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Stage keyboard shortcuts.
  useEffect(() => {
    if (win) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "?") { e.preventDefault(); openWin("rules"); return; }
      if (e.shiftKey) return;
      const hit = entries.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (hit) { e.preventDefault(); openWin(hit.id); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div className="stage" ref={stageRef}>
      <div className="stage-scroll" ref={scrollRef}>
        <div className="stage-world">
          <canvas ref={canvasRef} className="stage-canvas" aria-label="2D 辦公室畫面。可用 Tab 鍵叫出功能按鈕，或按 B、P、M、E、S；左右方向鍵或滑鼠移到畫面邊緣可平移。" />
        </div>
      </div>
      {edges.left && <div className="edge-hint edge-left" aria-hidden="true"><span>◀</span></div>}
      {edges.right && <div className="edge-hint edge-right" aria-hidden="true"><span>▶</span></div>}

      <button className="hud hud-left px plate" onClick={() => openWin("rules")} aria-label="AGENT OFFICE：開啟辦公室說明（快捷鍵 ?）"><span className="logo" aria-hidden="true">■</span> AGENT OFFICE <span className="plate-hint" aria-hidden="true">?</span></button>
      <ul className="sr-nav px" aria-label="辦公室功能">
        {entries.map((d) => (
          <li key={d.id}><button onClick={() => openWin(d.id)}>{d.label}</button></li>
        ))}
      </ul>

      <div className="hud hud-right">
        <button className="px badge-id" aria-expanded={badgeOpen} aria-haspopup="true" onClick={() => setBadgeOpen((v) => !v)}>
          <span className="avatar" style={{ background: avatar }} aria-hidden="true" />
          <span className="badge-text"><strong>{user.user_name}</strong><small>{user.role || "成員"}</small></span>
        </button>
        {badgeOpen && (
          <div className="px badge-pop" role="menu">
            <button role="menuitem" onClick={onLogout}>登出</button>
          </div>
        )}
      </div>

      {agent && <AgentCard agent={agent} person={person} onClose={() => choose(null)} />}

      {hint && (
        <div className="hud-bottom">
          <div className="hint px" role="note">
            <span>點選場景裡的書櫃、打卡機、黑板、影印機或角色（鍵盤：B / P / M / E / S，? 看說明）</span>
            <button className="btn-px" onClick={dismissHint} aria-label="關閉提示">X</button>
          </div>
        </div>
      )}

      {win && (
        <GameWindow title={TITLES[win]} wide={win === "skills"} onClose={() => setWin(null)}>
          {win === "skills" && <SkillsView />}
          {win === "agents" && <AgentsView />}
          {win === "admin" && user.is_admin && <AdminView />}
          {win === "rules" && <RulesView />}
          {win === "export" && <ExportView />}
          {win === "archive" && user.is_admin && <ArchiveView />}
          {win === "team" && <TeamView snap={snap} selected={selected} onPick={(id) => { setWin(null); choose(id); }} />}
        </GameWindow>
      )}
    </div>
  );
}

// ---- hotspot wiring (engine contract) ----
type Hot = "shelf" | "kiosk" | "server" | "meeting" | "printer" | "archive";
const HOT_WIN: Record<Hot, WinId> = { shelf: "skills", kiosk: "agents", meeting: "team", server: "admin", printer: "export", archive: "archive" };

function hotspotOptions(open: (id: WinId) => void) {
  return { onHotspot: (id: string) => { const w = HOT_WIN[id as Hot]; if (w) open(w); } };
}

function applyHotspots(engine: Office2D | null, admin: boolean, unreviewed: number) {
  (engine as unknown as { setHotspots(s: Partial<Record<Hot, { label: string; enabled: boolean; badge?: number }>>): void } | null)?.setHotspots({
    shelf: { label: "書櫃", enabled: true, badge: unreviewed || undefined },
    kiosk: { label: "打卡機（我的 agent）", enabled: true },
    meeting: { label: "團隊（黑板）", enabled: true },
    server: { label: "機房（管理）", enabled: admin },
    printer: { label: "影印機（匯出對話紀錄）", enabled: true },
    archive: { label: "檔案櫃（全站匯出）", enabled: admin },
  });
}
