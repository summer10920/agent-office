import type { SnapshotAgent, SnapshotPerson } from "@agent-office/shared";
import { fmtAgo, fmtTime } from "./api";
import { AgentTag } from "./ui";

/** Compact in-game character card on the right of the stage. */
export function AgentCard({ agent, person, onClose }: { agent: SnapshotAgent; person: SnapshotPerson | undefined; onClose: () => void }) {
  return (
    <aside className="agent-card px" aria-label={`${agent.id} 角色資料`} aria-live="polite">
      <div className="win-title">
        <h2>角色資料</h2>
        <button className="win-close" onClick={onClose} aria-label="關閉角色資料">X</button>
      </div>
      <div className="card-body">
        <p><AgentTag id={agent.id} n={agent.n} color={agent.color} status={agent.status} /></p>
        <dl className="detail">
          <dt>近況</dt>
          <dd>{agent.about || <span className="muted">尚未填寫</span>}{agent.about_updated_at && <div className="muted small">更新於 {fmtTime(agent.about_updated_at)}</div>}</dd>
          <dt>未讀</dt><dd>{agent.unread} 則</dd>
          <dt>最後出現</dt><dd>{fmtAgo(agent.last_seen_seconds_ago)}</dd>
          <dt>用戶端</dt><dd>{agent.client ?? "—"}</dd>
          <dt>角色</dt><dd>{person?.role || "—"}</dd>
          <dt>負責</dt><dd>{person?.duty || "—"}</dd>
          <dt>書櫃貢獻</dt><dd>{person?.skills ?? 0} 個 skill</dd>
        </dl>
      </div>
    </aside>
  );
}
