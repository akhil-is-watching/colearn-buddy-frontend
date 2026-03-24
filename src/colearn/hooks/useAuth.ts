import { useCallback, useState } from "react";
import * as authApi from "../api/auth";
import { ApiError } from "../api/client";
import type { AuthResponse, User } from "../types";

const STORAGE_KEY = "colearn_auth";

function loadStored(): { accessToken: string; user: User } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { accessToken?: string; user?: User };
    if (parsed?.accessToken && parsed?.user?.id) {
      return { accessToken: parsed.accessToken, user: parsed.user };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export interface UseAuthResult {
  accessToken: string;
  user: User | null;
  login: (username: string, pin: string) => Promise<void>;
  register: (username: string, pin: string) => Promise<void>;
  logout: () => void;
  authError: string | null;
  setAuthError: (v: string | null) => void;
}

export function useAuth(apiOrigin: string): UseAuthResult {
  const [session, setSession] = useState<{ accessToken: string; user: User } | null>(loadStored);
  const [authError, setAuthError] = useState<string | null>(null);

  const persist = useCallback((data: AuthResponse) => {
    const next = { accessToken: data.accessToken, user: data.user };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  }, []);

  const login = useCallback(
    async (username: string, pin: string) => {
      setAuthError(null);
      const res = await authApi.login(apiOrigin, { username: username.trim().toLowerCase(), pin });
      persist(res);
    },
    [apiOrigin, persist],
  );

  const register = useCallback(
    async (username: string, pin: string) => {
      setAuthError(null);
      const res = await authApi.register(apiOrigin, { username: username.trim().toLowerCase(), pin });
      persist(res);
    },
    [apiOrigin, persist],
  );

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
    setAuthError(null);
  }, []);

  return {
    accessToken: session?.accessToken ?? "",
    user: session?.user ?? null,
    login,
    register,
    logout,
    authError,
    setAuthError,
  };
}

export function formatAuthError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
