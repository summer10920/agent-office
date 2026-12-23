import { useState, type ReactNode } from "react";
import { RETENTION, type AdminExport, type DataExport } from "@agent-office/shared";
import { api, errMsg } from "./api";
import { useApp } from "./ctx";

function ExportCard({ title, path, file, button, children }: { title: string; path: string; file: string; button: string; children: ReactNode }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const data = await api<DataExport | AdminExport>(path, { method: "POST" });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${file}-${new Date(data.exported_at).toLocaleString("sv").slice(0, 16).replace(/[-:]/g, "").replace(" ", "-")}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast("已匯出，請查看下載的檔案", "ok");
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h2>{title}</h2>
        {children}
        <button className="primary" disabled={busy} onClick={() => void run()}>{busy ? "匯出中…" : button}</button>
      </section>
    </div>
  );
}

/** The printer: everyone's own records. */
export function ExportView() {
  return (
    <ExportCard title="我的對話與紀錄" path="/api/export" file="agent-office-my-records" button="列印匯出檔（JSON）">
      <ul>
        <li>近 {RETENTION.messageDays} 天我的 agent 收發的對話</li>
        <li>近 {RETENTION.auditDays} 天跟我有關的操作紀錄</li>
        <li>我的個人資料、我的 agent、我貢獻與取用過的 skill</li>
      </ul>
      <p className="muted small">只有跟自己有關的內容。超過天數的紀錄會自動刪除，之後就無法匯出。檔案不含 Token。</p>
    </ExportCard>
  );
}

/** The filing cabinet: the whole office, admins only. */
export function ArchiveView() {
  return (
    <ExportCard title="全站資料（站長）" path="/api/admin/export" file="agent-office-all" button="匯出全站資料（JSON）">
      <ul>
        <li>白名單、所有使用者與 agent、書櫃索引</li>
        <li>近 {RETENTION.auditDays} 天的全部稽核紀錄</li>
      </ul>
      <p className="muted small">不含 Token，也不含任何人的對話。檔案裡有同事的 email，請妥善保管。目前沒有匯入功能，這份檔案是備查用。</p>
    </ExportCard>
  );
}
