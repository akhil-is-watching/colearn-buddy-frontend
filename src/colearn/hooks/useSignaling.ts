import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { createSignalingSocket } from "../create-signaling-socket";

export type SignalingStatus = "disconnected" | "connecting" | "connected" | "error";

export interface HealthResponse {
  status: string;
  dependencies?: Record<string, unknown>;
}

export interface UseSignalingOptions {
  apiOrigin: string;
  /** HS256 JWT string (empty = no socket instance). */
  token: string;
}

export interface UseSignalingResult {
  socket: Socket | null;
  status: SignalingStatus;
  lastError: string | null;
  connect: () => void;
  disconnect: () => void;
  checkHealth: () => Promise<HealthResponse>;
}

function deriveStatus(socket: Socket | null): SignalingStatus {
  if (!socket) return "disconnected";
  if (socket.connected) return "connected";
  if (socket.active) return "connecting";
  return "disconnected";
}

export function useSignaling(options: UseSignalingOptions): UseSignalingResult {
  const { apiOrigin, token } = options;
  const trimmed = token.trim();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [status, setStatus] = useState<SignalingStatus>("disconnected");
  const [lastError, setLastError] = useState<string | null>(null);
  const statusRef = useRef<SignalingStatus>("disconnected");

  useEffect(() => {
    if (!trimmed) {
      setSocket(null);
      setStatus("disconnected");
      statusRef.current = "disconnected";
      return;
    }

    const s = createSignalingSocket({ apiOrigin, token: trimmed });
    setSocket(s);

    const sync = () => {
      const next = deriveStatus(s);
      statusRef.current = next;
      setStatus(next);
    };

    const onConnect = () => {
      setLastError(null);
      sync();
    };

    const onDisconnect = () => {
      sync();
    };

    const onConnectError = (err: Error) => {
      setLastError(err.message);
      setStatus("error");
      statusRef.current = "error";
    };

    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on("connect_error", onConnectError);

    sync();

    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off("connect_error", onConnectError);
      s.disconnect();
      setSocket(null);
      setStatus("disconnected");
    };
  }, [apiOrigin, trimmed]);

  const connect = useCallback(() => {
    if (!socket) return;
    setLastError(null);
    setStatus("connecting");
    socket.connect();
  }, [socket]);

  const disconnect = useCallback(() => {
    socket?.disconnect();
  }, [socket]);

  const checkHealth = useCallback(async (): Promise<HealthResponse> => {
    const res = await fetch(`${apiOrigin.replace(/\/$/, "")}/health`);
    if (!res.ok) {
      throw new Error(`Health check failed: ${res.status}`);
    }
    return (await res.json()) as HealthResponse;
  }, [apiOrigin]);

  return {
    socket,
    status,
    lastError,
    connect,
    disconnect,
    checkHealth,
  };
}
