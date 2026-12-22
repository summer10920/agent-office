import { createContext, useContext } from "react";
import type { MeResponse } from "@agent-office/shared";

export interface AppCtx {
  me: MeResponse;
  reloadMe: () => Promise<void>;
  toast: (msg: string, kind?: "error" | "ok") => void;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);
