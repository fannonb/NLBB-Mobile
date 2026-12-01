import { useEffect, useState } from 'react';
import { providerApi } from '../lib/api/providers';
import type { ProviderCardData } from '../types';

export function useFavoriteProviderCards(ids: string[]) {
  const [providers, setProviders] = useState<ProviderCardData[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setProviders((current) => current.filter((provider) => ids.includes(provider.id)));
    setLoading(ids.length > 0);
    if (ids.length === 0) return;
    let active = true;
    const requests = Array.from({ length: Math.ceil(ids.length / 50) }, (_, index) =>
      providerApi.listProviderCards({ ids: ids.slice(index * 50, (index + 1) * 50), limit: 50 }));
    void Promise.all(requests).then((pages) => {
      if (active) setProviders(pages.flatMap((page) => page.items));
    }).catch(() => {}).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [ids]);

  return { providers, loading };
}
