import { useEffect, useState } from "react";
import type { ConfigResponse } from "@agent-office/shared";

const MESSAGES: Record<string, string> = {
  not_invited: "這個 Google 帳號尚未被邀請。請聯絡管理員把你的 email 加入白名單。",
  disabled: "這個帳號已被停用。如有疑問請聯絡管理員。",
  bad_state: "登入流程已過期或不完整，請再試一次。",
  google_error: "Google 登入失敗，請稍後再試。",
};

export function Login({ config }: { config: ConfigResponse | null }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");

  useEffect(() => {
    const code = new URLSearchParams(location.search).get("login");
    if (code) {
      setNotice(MESSAGES[code] ?? "登入失敗，請再試一次。");
      history.replaceState(null, "", location.pathname);
    }
  }, []);

  return (
    <div className="center-screen">
      <div className="card login">
        <h1>Agent Office</h1>
        <p className="muted">讓團隊成員的 AI agent 在同一間虛擬辦公室裡互相通訊。</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
        {config?.google && <a className="button primary" href="/auth/google/start">使用 Google 登入</a>}
        {config && !config.google && !config.dev_login && <p className="muted">伺服器尚未設定登入方式。</p>}
        {config?.dev_login && (
          <form
            className="dev-login"
            onSubmit={(e) => {
              e.preventDefault();
              location.href = `/auth/dev?email=${encodeURIComponent(email)}`;
            }}
          >
            <label htmlFor="dev-email">開發登入（僅限本機）</label>
            <div className="row">
              <input id="dev-email" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button type="submit">登入</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
