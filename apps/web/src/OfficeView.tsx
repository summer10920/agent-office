import { useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot, SnapshotAgent } from "@agent-office/shared";
import { api, errMsg, fmtAgo, fmtTime } from "./api";
import { useApp } from "./ctx";
import { Office2D } from "./office2d/engine";
import { AgentTag } from "./ui";

export function OfficeView() {
  const { toast } = useApp();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Office2D | null>(null);
  const snapRef = useRef<Snapshot | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Engine lifecycle + canvas sizing.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const engine = new Office2D(canvas, { onSelect: (id) => setSelected(id) });
    engineRef.current = engine;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(wrap.clientWidth * dpr));
      const h = Math.round((w * 5) / 8);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        if (snapRef.current) engine.update(snapRef.current);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    if (snapRef.current) engine.update(snapRef.current);
    return () => {
      ro.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Polling.
  useEffect(() => {
    let stopped = false;
    let inflight = false;
    const tick = async () => {
      if (document.hidden || inflight) return;
      inflight = true;
      try {
        const s = await api<Snapshot>("/api/state");
        if (stopped) return;
        snapRef.current = s;
        setSnap(s);
        engineRef.current?.update(s);
      } catch (e) {
        if (!stopped) toast(errMsg(e));
      } finally {
        inflight = false;
      }
    };
    void tick();
    const iv = setInterval(tick, 2000);
    const onVis = () => { if (!document.hidden) void tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [toast]);

  const choose = (id: string | null) => {
    setSelected(id);
    engineRef.current?.select(id);
  };

  const groups = useMemo(() => {
    const m = new Map<string, SnapshotAgent[]>();
    for (const a of snap?.agents ?? []) m.set(a.user, [...(m.get(a.user) ?? []), a]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [snap]);

  const agent = snap?.agents.find((a) => a.id === selected) ?? null;
  const person = agent ? snap?.people.find((p) => p.user === agent.user) : null;

  return (
    <div className="office-layout">
      <div className="office-canvas-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="office-canvas" aria-label="2D 辦公室畫面，請改用右側清單操作" />
      </div>
      <aside className="office-side">
        <section className="card" aria-live="polite">
          <h2>詳細資料</h2>
          {agent ? (
            <dl className="detail">
              <dt>Agent</dt>
              <dd><AgentTag id={agent.id} n={agent.n} color={agent.color} status={agent.status} /></dd>
              <dt>近況</dt>
              <dd>{agent.about || <span className="muted">尚未填寫</span>}{agent.about_updated_at && <div className="muted small">更新於 {fmtTime(agent.about_updated_at)}</div>}</dd>
              <dt>未讀</dt>
              <dd>{agent.unread} 則</dd>
              <dt>最後出現</dt>
              <dd>{fmtAgo(agent.last_seen_seconds_ago)}</dd>
              <dt>MCP 用戶端</dt>
              <dd>{agent.client ?? "—"}</dd>
              <dt>擁有者角色</dt>
              <dd>{person?.role || "—"}</dd>
              <dt>負責工作</dt>
              <dd>{person?.duty || "—"}</dd>
              <dt>書櫃貢獻</dt>
              <dd>{person?.skills ?? 0} 個 skill</dd>
            </dl>
          ) : (
            <p className="muted">點選畫面中的 agent 或下方名單查看。</p>
          )}
        </section>
        <section className="card">
          <h2>團隊名單</h2>
          {!snap && <p className="muted">載入中…</p>}
          {snap && groups.length === 0 && <p className="muted">目前沒有 agent。到「我的 agent」建立一個吧。</p>}
          {groups.map(([user, list]) => (
            <div key={user} className="team-group">
              <h3>{user} <span className="muted small">{snap?.people.find((p) => p.user === user)?.role}</span></h3>
              <ul>
                {list.map((a) => (
                  <li key={a.id} className={a.status === "offline" ? "dim" : ""}>
                    <button className={`link-row ${a.id === selected ? "active" : ""}`} onClick={() => choose(a.id)} aria-pressed={a.id === selected}>
                      <AgentTag id={a.id} n={a.n} color={a.color} status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </aside>
    </div>
  );
}
