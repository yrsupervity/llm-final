"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppConfig, Budget, get, post } from "./api";

type Ctx = {
  config: AppConfig | null;
  error: string | null;
  reload: () => Promise<void>;
  switchProblem: (file: string) => Promise<void>;
  /** Re-read the spend ledger (after a chat answer, for example). */
  refreshUsage: () => Promise<void>;
};

const ConfigContext = createContext<Ctx>({
  config: null,
  error: null,
  reload: async () => {},
  switchProblem: async () => {},
  refreshUsage: async () => {},
});

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasConfig = useRef(false);
  hasConfig.current = !!config;

  const reload = useCallback(async () => {
    try {
      setConfig(await get<AppConfig>("/api/config"));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);

  const refreshUsage = useCallback(async () => {
    if (!hasConfig.current) return;
    try {
      const budget = await get<Budget>("/api/usage");
      setConfig((c) => (c ? { ...c, budget } : c));
    } catch (e) {
      setError(message(e));
    }
  }, []);

  const switchProblem = useCallback(async (file: string) => {
    try {
      setConfig(await post<AppConfig>("/api/config/switch", { file }));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // While the backend is unreachable, retry every 4 s: the UI recovers by itself once it starts.
  useEffect(() => {
    if (!error) return;
    const id = setInterval(reload, 4000);
    return () => clearInterval(id);
  }, [error, reload]);

  // Keep the spend figures live without reloading the whole config.
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) refreshUsage();
    }, 10000);
    return () => clearInterval(id);
  }, [refreshUsage]);

  return (
    <ConfigContext.Provider value={{ config, error, reload, switchProblem, refreshUsage }}>{children}</ConfigContext.Provider>
  );
}

export const useConfig = () => useContext(ConfigContext);
