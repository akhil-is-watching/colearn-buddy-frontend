import { apiFetch } from "./client";
import type { AuthResponse } from "../types";

export interface RegisterLoginBody {
  username: string;
  pin: string;
}

export function register(apiOrigin: string, body: RegisterLoginBody): Promise<AuthResponse> {
  return apiFetch<AuthResponse>(apiOrigin, "/auth/register", { method: "POST", body });
}

export function login(apiOrigin: string, body: RegisterLoginBody): Promise<AuthResponse> {
  return apiFetch<AuthResponse>(apiOrigin, "/auth/login", { method: "POST", body });
}
