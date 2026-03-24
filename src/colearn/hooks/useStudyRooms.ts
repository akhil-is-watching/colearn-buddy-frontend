import { useCallback, useEffect, useState } from "react";
import * as roomsApi from "../api/rooms";
import { ApiError } from "../api/client";
import type { LiveSession, StudyRoom, StudyRoomDetail } from "../types";

export interface UseStudyRoomsResult {
  rooms: StudyRoom[];
  loading: boolean;
  error: string | null;
  refreshRooms: () => Promise<void>;
  createRoom: (name: string) => Promise<StudyRoom>;
  loadRoomDetail: (id: string) => Promise<StudyRoomDetail>;
  inviteMember: (studyRoomId: string, username: string) => Promise<void>;
  removeMember: (studyRoomId: string, userId: string) => Promise<void>;
  pollRoomId: string | null;
  setPollRoomId: (id: string | null) => void;
  liveSession: LiveSession | null;
  liveSessionError: string | null;
}

export function useStudyRooms(apiOrigin: string, token: string | null): UseStudyRoomsResult {
  const [rooms, setRooms] = useState<StudyRoom[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollRoomId, setPollRoomId] = useState<string | null>(null);
  const [liveSession, setLiveSession] = useState<LiveSession | null>(null);
  const [liveSessionError, setLiveSessionError] = useState<string | null>(null);

  const refreshRooms = useCallback(async () => {
    if (!token) {
      setRooms([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await roomsApi.listRooms(apiOrigin, token);
      setRooms(list);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [apiOrigin, token]);

  useEffect(() => {
    void refreshRooms();
  }, [refreshRooms]);

  useEffect(() => {
    if (!token || !pollRoomId) {
      setLiveSession(null);
      setLiveSessionError(null);
      return;
    }

    let cancelled = false;
    const tick = async () => {
      try {
        const ls = await roomsApi.getLiveSession(apiOrigin, token, pollRoomId);
        if (!cancelled) {
          setLiveSession(ls);
          setLiveSessionError(null);
        }
      } catch (e) {
        if (!cancelled) {
          setLiveSession(null);
          setLiveSessionError(e instanceof ApiError ? e.message : String(e));
        }
      }
    };

    void tick();
    const id = window.setInterval(tick, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [apiOrigin, token, pollRoomId]);

  const createRoom = useCallback(
    async (name: string) => {
      if (!token) throw new Error("Not authenticated");
      const room = await roomsApi.createRoom(apiOrigin, token, { name: name.trim() });
      await refreshRooms();
      return room;
    },
    [apiOrigin, token, refreshRooms],
  );

  const loadRoomDetail = useCallback(
    async (id: string) => {
      if (!token) throw new Error("Not authenticated");
      return roomsApi.getRoom(apiOrigin, token, id);
    },
    [apiOrigin, token],
  );

  const inviteMember = useCallback(
    async (studyRoomId: string, username: string) => {
      if (!token) throw new Error("Not authenticated");
      await roomsApi.inviteMember(apiOrigin, token, studyRoomId, { username: username.trim().toLowerCase() });
    },
    [apiOrigin, token],
  );

  const removeMember = useCallback(
    async (studyRoomId: string, userId: string) => {
      if (!token) throw new Error("Not authenticated");
      await roomsApi.removeMember(apiOrigin, token, studyRoomId, userId);
    },
    [apiOrigin, token],
  );

  return {
    rooms,
    loading,
    error,
    refreshRooms,
    createRoom,
    loadRoomDetail,
    inviteMember,
    removeMember,
    pollRoomId,
    setPollRoomId,
    liveSession,
    liveSessionError,
  };
}
