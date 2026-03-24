import { useCallback, useState } from "react";
import * as interactionsApi from "../api/interactions";
import { ApiError } from "../api/client";
import type { AgentInteraction } from "../types";

const PAGE_SIZE = 50;

export interface UseInteractionsResult {
  interactions: AgentInteraction[];
  loading: boolean;
  hasMore: boolean;
  error: string | null;
  resetAndLoad: (studyRoomId: string) => Promise<void>;
  loadMore: () => Promise<void>;
}

export function useInteractions(apiOrigin: string, token: string | null): UseInteractionsResult {
  const [interactions, setInteractions] = useState<AgentInteraction[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const resetAndLoad = useCallback(
    async (studyRoomId: string) => {
      if (!token) return;
      setRoomId(studyRoomId);
      setOffset(0);
      setHasMore(true);
      setLoading(true);
      setError(null);
      try {
        const page = await interactionsApi.listInteractions(apiOrigin, token, studyRoomId, {
          limit: PAGE_SIZE,
          offset: 0,
        });
        setInteractions(page);
        setOffset(page.length);
        setHasMore(page.length >= PAGE_SIZE);
      } catch (e) {
        setInteractions([]);
        setError(e instanceof ApiError ? e.message : String(e));
        setHasMore(false);
      } finally {
        setLoading(false);
      }
    },
    [apiOrigin, token],
  );

  const loadMore = useCallback(async () => {
    if (!token || !roomId || !hasMore || loading) return;
    setLoading(true);
    setError(null);
    try {
      const page = await interactionsApi.listInteractions(apiOrigin, token, roomId, {
        limit: PAGE_SIZE,
        offset,
      });
      setInteractions(prev => [...prev, ...page]);
      setOffset(o => o + page.length);
      setHasMore(page.length >= PAGE_SIZE);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [apiOrigin, token, roomId, hasMore, loading, offset]);

  return {
    interactions,
    loading,
    hasMore,
    error,
    resetAndLoad,
    loadMore,
  };
}
