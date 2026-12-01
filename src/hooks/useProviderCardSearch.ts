import { useCallback, useEffect, useRef, useState } from 'react';
import { providerApi, type ProviderCardCursor, type ProviderCardFilters } from '../lib/api/providers';
import type { ProviderCardData } from '../types';

export function useProviderCardSearch(filters: ProviderCardFilters, enabled = true) {
  const requestKey = JSON.stringify(filters);
  const [state, setState] = useState<{
    key: string; items: ProviderCardData[]; cursor: ProviderCardCursor | null; loading: boolean; error: boolean;
  }>({ key: '', items: [], cursor: null, loading: true, error: false });
  const inFlight = useRef<{ key: string } | null>(null);

  const load = useCallback(async (cursor?: ProviderCardCursor) => {
    if (!enabled || inFlight.current?.key === requestKey) return;
    const request = { key: requestKey };
    inFlight.current = request;
    setState((current) => ({ key: requestKey, items: cursor ? current.items : [], cursor: cursor ?? null, loading: true, error: false }));
    try {
      const page = await providerApi.listProviderCards({ ...JSON.parse(requestKey) as ProviderCardFilters, cursor });
      if (inFlight.current !== request) return;
      setState((current) => ({ key: requestKey, items: cursor ? [...current.items, ...page.items] : page.items, cursor: page.nextCursor, loading: false, error: false }));
    } catch {
      if (inFlight.current === request) setState((current) => ({ ...current, loading: false, error: true }));
    } finally {
      if (inFlight.current === request) inFlight.current = null;
    }
  }, [enabled, requestKey]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void load(), 250);
    return () => {
      clearTimeout(timer);
      inFlight.current = null;
    };
  }, [enabled, load]);

  const isCurrent = state.key === requestKey;
  return {
    providers: isCurrent ? state.items : [],
    loading: !isCurrent || state.loading,
    error: isCurrent && state.error,
    hasMore: isCurrent && state.cursor !== null,
    loadMore: () => { if (isCurrent && state.cursor) void load(state.cursor); },
    refresh: () => void load(),
  };
}
