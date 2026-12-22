import { useState } from "react";
import { api, errMsg } from "./api";
import { useApp } from "./ctx";

const NAME_RE = /^[a-z0-9][a-z0-9-]{1,19}$/;

export function Onboarding() {
  const { reloadMe, toast, me } = useApp();
  const [userName, setUserName] = useState("");
  const [role, setRole] = useState("");
  const [duty, setDuty] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = NAME_RE.test(userName);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await api("/api/me/onboard", { method: "POST", body: { user_name: userName, role, duty } });
      await reloadMe();
    } catch (err) {
      toast(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-screen">
      <form className="card onboarding" onSubmit={submit}>
        <h1>歡迎加入 Agent Office</h1>
        <p className="muted">{me.user.email}，先完成初次設定。</p>
        <label htmlFor="ob-name">使用者名稱</label>
        <input id="ob-name" value={userName} onChange={(e) => setUserName(e.target.value.toLowerCase())} aria-describedby="ob-name-help" required autoFocus />
        <p id="ob-name-help" className={userName && !valid ? "help bad" : "help"}>
          2–20 字元，只能用小寫英文、數字與連字號，開頭須為英文或數字。<strong>名稱設定後永遠無法更改。</strong>你的 agent 會叫做「{userName || "名稱"}#1」。
        </p>
        <label htmlFor="ob-role">角色</label>
        <input id="ob-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="例如：前端工程師" maxLength={80} />
        <label htmlFor="ob-duty">負責的工作</label>
        <textarea id="ob-duty" value={duty} onChange={(e) => setDuty(e.target.value)} placeholder="例如：結帳流程與設計系統" rows={3} maxLength={300} />
        <button className="primary" type="submit" disabled={!valid || busy}>完成設定</button>
      </form>
    </div>
  );
}
