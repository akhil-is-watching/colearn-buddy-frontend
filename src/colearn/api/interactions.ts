import { apiFetch } from "./client";
import type { AgentInteraction } from "../types";

export interface ListInteractionsQuery {
  limit?: number;
  offset?: number;
}

export function listInteractions(
  apiOrigin: string,
  token: string,
  studyRoomId: string,
  query: ListInteractionsQuery = {},
): Promise<AgentInteraction[]> {
  const params = new URLSearchParams();
  if (query.limit != null) params.set("limit", String(query.limit));
  if (query.offset != null) params.set("offset", String(query.offset));
  const q = params.toString();
  const path = `/study-rooms/${studyRoomId}/interactions${q ? `?${q}` : ""}`;
  return apiFetch<AgentInteraction[]>(apiOrigin, path, { token });
}
