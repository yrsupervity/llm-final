"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { get } from "./api";

/** Last good response per key, so returning to a page shows data at once and revalidates quietly
 *  (no skeleton flash on refetch). */
const cache = new Map<string, unknown>();

export function useApi<T>(path: string | null, scope = "") {
  const key = path ? `${scope}|${path}` : "";
  const [data, setData] = useState<T | undefined>(() => (key ? (cache.get(key) as T | undefined) : undefined));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path && !cache.has(key));
  const current = useRef(key);
  current.current = key;

  const reload = useCallback(async () => {
    if (!path) return;
    const k = key;
    setLoading(true);
    try {
      const d = await get<T>(path);
      cache.set(k, d);
      if (current.current === k) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (current.current === k) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current.current === k) setLoading(false);
    }
  }, [path, key]);

  useEffect(() => {
    setData(key ? (cache.get(key) as T | undefined) : undefined);
    reload();
  }, [key, reload]);

  return { data, error, loading, reload };
}
