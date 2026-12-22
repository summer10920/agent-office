import { useCallback, useEffect, useState } from "react";
import type { ConfigResponse, MeResponse } from "@agent-office/shared";
import { api, ApiError, errMsg, setUnauthorizedHandler } from "./api";
import { Ctx } from "./ctx";
import { Login } from "./Login";
import { Onboarding } from "./Onboarding";
import { OfficeView } from "./OfficeView";
import { AgentsView } from "./AgentsView";
import { SkillsView } from "./SkillsView";
import { AdminView } from "./AdminView";

type Tab = "office" | "agents" | "skills" | "admin";
interface Toast { id: number; msg: string; kind: "error" | "ok" }

export function App() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>("office");
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((msg: string, kind: "error" | "ok" = "error") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const reloadMe = useCallback(async () => {
    setMe(await api<MeResponse>("/api/me"));
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      setLoggedOut(true);
    });
    (async () => {
      try {
        setConfig(await api<ConfigResponse>("/api/config"));
        await reloadMe();
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) toast(errMsg(e));
        setLoggedOut(true);
      } finally {
        setBooting(false);
      }
    })();
  }, [reloadMe, toast]);

  const toastArea = (
    <div className="toasts" role="alert" aria-live="assertive">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>{t.kind === "error" ? "錯誤：" : ""}{t.msg}</div>
      ))}
    </div>
  );

  if (booting) return <div className="center-screen"><p>載入中…</p>{toastArea}</div>;
  if (!me || loggedOut) return <><Login config={config} />{toastArea}</>;

  const ctx = { me, reloadMe, toast };
  if (me.needs_onboarding) return <Ctx.Provider value={ctx}><Onboarding />{toastArea}</Ctx.Provider>;

  const user = me.user;
  const tabs: { id: Tab; label: string }[] = [
    { id: "office", label: "辦公室" },
    { id: "agents", label: "我的 agent" },
    { id: "skills", label: "書櫃" },
    ...(user.is_admin ? [{ id: "admin" as Tab, label: "管理" }] : []),
  ];

  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch { /* ignore */ }
    location.reload();
  };

  return (
    <Ctx.Provider value={ctx}>
      <header className="app-header">
        <h1>Agent Office</h1>
        <nav aria-label="主要功能">
          {tabs.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="who">
          <span>{user.user_name}</span>
          <button onClick={logout}>登出</button>
        </div>
      </header>
      <main className="app-main">
        {tab === "office" && <OfficeView />}
        {tab === "agents" && <AgentsView />}
        {tab === "skills" && <SkillsView />}
        {tab === "admin" && user.is_admin && <AdminView />}
      </main>
      {toastArea}
    </Ctx.Provider>
  );
}
