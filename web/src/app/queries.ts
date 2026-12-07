import { useEffect, useState } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { useApp } from "./AppContext";
import type { PlanEvent } from "../lib/api/types";

/** Chain time in seconds, ticking every `ms`. Never the visitor's raw clock (skew-corrected). */
export function useNow(ms = 1000) {
  const { api } = useApp();
  const [now, setNow] = useState(() => api.nowSync());
  useEffect(() => {
    let live = true;
    api.now().then((t) => live && setNow(t)).catch(() => undefined);
    const id = window.setInterval(() => setNow(api.nowSync()), ms);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [api, ms]);
  return now;
}

const LIVE_REFRESH = 15_000;

export function useItems() {
  const { api } = useApp();
  return useQuery({ queryKey: ["items", api.mode], queryFn: () => api.items(), refetchInterval: LIVE_REFRESH });
}

export function useItem(id: number) {
  const { api } = useApp();
  return useQuery({ queryKey: ["item", api.mode, id], queryFn: () => api.item(id), refetchInterval: LIVE_REFRESH, enabled: Number.isFinite(id) && id > 0 });
}

export function useEvents(id: number, enabled = true) {
  const { api } = useApp();
  return useQuery({ queryKey: ["events", api.mode, id], queryFn: () => api.events(id), enabled, refetchInterval: 30_000 });
}

export function useAccountAddress() {
  const { api, me } = useApp();
  return useQuery({ queryKey: ["accountAddress", api.mode, me], queryFn: () => api.accountAddress(me!), enabled: !!me, staleTime: Infinity });
}

export function useMyPlans() {
  const { api, me } = useApp();
  const acct = useAccountAddress();
  return useQuery({
    queryKey: ["myPlans", api.mode, me, acct.data],
    queryFn: () => api.myPlans([me!, acct.data || ""]),
    enabled: !!me && !acct.isLoading,
    refetchInterval: LIVE_REFRESH,
  });
}

export function useBalance() {
  const { api, me } = useApp();
  return useQuery({ queryKey: ["balance", api.mode, me], queryFn: () => api.balance(me!), enabled: !!me, refetchInterval: LIVE_REFRESH });
}

export function useSmartAccount() {
  const { api, me } = useApp();
  return useQuery({ queryKey: ["account", api.mode, me], queryFn: () => api.account(me!), enabled: !!me, refetchInterval: 30_000 });
}

export function useMerchant() {
  const { api, me } = useApp();
  return useQuery({ queryKey: ["merchant", api.mode, me], queryFn: () => api.merchant(me!), enabled: !!me, refetchInterval: LIVE_REFRESH });
}

/** Events for many plans, merged newest first. */
export function useManyEvents(ids: number[]) {
  const { api } = useApp();
  const qs = useQueries({ queries: ids.map((id) => ({ queryKey: ["events", api.mode, id], queryFn: () => api.events(id), refetchInterval: 30_000 })) });
  const loading = qs.some((q) => q.isLoading);
  const all: PlanEvent[] = qs.flatMap((q) => q.data || []);
  all.sort((a, b) => b.time - a.time || b.block - a.block);
  return { events: all, loading };
}
