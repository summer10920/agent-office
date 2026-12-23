import { useCallback, useEffect, useRef, useState } from "react";
import { COLOR_HEX, type Snapshot } from "@agent-office/shared";
import { errMsg } from "./api";
import { notifier, notifyState } from "./notify";
import { watchState } from "./watch";
import { useApp } from "./ctx";
import { useEdgePan } from "./useEdgePan";
import { PLACES, windowTitle, type WinId } from "./places";
import { Office2D } from "./office2d/engine";
import { GameWindow } from "./GameWindow";
import { AgentCard } from "./AgentCard";
import { AgentsView } from "./AgentsView";
import { SkillsView } from "./SkillsView";
import { AdminView } from "./AdminView";
import { TeamView } from "./TeamView";
import { RulesView } from "./RulesView";
import { ArchiveView, ExportView } from "./ExportView";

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
    if (!user.is_admin && PLACES.find((p) => p.win === id)?.adminOnly) return;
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
      onHotspot: (hot) => {
        const place = PLACES.find((p) => p.hot === hot);
        if (place) openRef.current(place.win);
      },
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
    const unreviewed = snap?.skills.filter((s) => !s.reviewed).length ?? 0;
    for (const p of PLACES) {
      engineRef.current?.setHotspot(p.hot, {
        label: `${p.name}（${p.purpose}）`,
        enabled: user.is_admin || !p.adminOnly,
        badge: p.win === "skills" && unreviewed > 0 ? unreviewed : undefined,
      });
    }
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

  const places = PLACES.filter((p) => user.is_admin || !p.adminOnly);
  const keys = places.map((p) => p.key).join("、");
  const [badgeOpen, setBadgeOpen] = useState(false);
  const avatar = COLOR_HEX[me.agents[0]?.color ?? "gray"];

  useEdgePan(stageRef, scrollRef, win !== null);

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
      const hit = places.find((p) => p.key.toLowerCase() === e.key.toLowerCase());
      if (hit) { e.preventDefault(); openWin(hit.win); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div className="stage" ref={stageRef}>
      <div className="stage-scroll" ref={scrollRef}>
        <div className="stage-world">
          <canvas ref={canvasRef} className="stage-canvas" aria-label={`2D 辦公室畫面。可用 Tab 鍵叫出功能按鈕，或按 ${keys}；左右方向鍵或滑鼠移到畫面邊緣可平移。`} />
        </div>
      </div>
      {edges.left && <div className="edge-hint edge-left" aria-hidden="true"><span>◀</span></div>}
      {edges.right && <div className="edge-hint edge-right" aria-hidden="true"><span>▶</span></div>}

      <button className="hud hud-left px plate" onClick={() => openWin("rules")} aria-label="AGENT OFFICE：開啟辦公室說明（快捷鍵 ?）"><span className="logo" aria-hidden="true">■</span> AGENT OFFICE <span className="plate-hint" aria-hidden="true">?</span></button>
      <ul className="sr-nav px" aria-label="辦公室功能">
        {places.map((p) => (
          <li key={p.win}><button onClick={() => openWin(p.win)}>{windowTitle(p.win)}（{p.key}）</button></li>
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
            <span>點選場景裡的{places.map((p) => p.name).join("、")}或角色（鍵盤：{keys}，? 看說明）</span>
            <button className="btn-px" onClick={dismissHint} aria-label="關閉提示">X</button>
          </div>
        </div>
      )}

      {win && (
        <GameWindow title={windowTitle(win)} wide={win === "skills"} onClose={() => setWin(null)}>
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
