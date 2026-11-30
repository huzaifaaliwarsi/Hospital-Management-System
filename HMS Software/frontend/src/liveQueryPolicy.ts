/** Shared operational polling policy; data freshness still belongs to each query. */
export const liveQueryPolicy = (interval: number | false) => ({
  refetchInterval: interval,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: 'always' as const,
});
