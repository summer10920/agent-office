import { useMemo } from "react";
import type { Snapshot, SnapshotAgent } from "@agent-office/shared";
import { AgentTag } from "./ui";

export function TeamView({ snap, selected, onPick }: { snap: Snapshot | null; selected: string | null; onPick: (id: string) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, SnapshotAgent[]>();
    for (const a of snap?.agents ?? []) m.set(a.user, [...(m.get(a.user) ?? []), a]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [snap]);

  if (!snap) return <p className="muted">載入中…</p>;
  if (groups.length === 0) return <p className="muted">目前沒有 agent。到「我的 agent」建立一個吧。</p>;
  return (
    <div className="team">
      <p className="muted small">點選角色，會在辦公室裡選取他。離線的人以淡色顯示。</p>
      {groups.map(([user, list]) => {
        const p = snap.people.find((x) => x.user === user);
        return (
          <section key={user} className="team-group">
            <h3>{user} <span className="muted small">{p?.role}{p?.duty ? `・${p.duty}` : ""}</span></h3>
            <ul>
              {list.map((a) => (
                <li key={a.id} className={a.status === "offline" ? "dim" : ""}>
                  <button className={`link-row ${a.id === selected ? "active" : ""}`} onClick={() => onPick(a.id)}>
                    <AgentTag id={a.id} n={a.n} color={a.color} status={a.status} />
                    {a.about && <span className="muted small"> {a.about}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
