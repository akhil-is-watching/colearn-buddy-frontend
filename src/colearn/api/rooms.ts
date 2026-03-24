import { apiFetch } from "./client";
import type { LiveSession, StudyRoom, StudyRoomDetail } from "../types";

export interface CreateStudyRoomBody {
  name: string;
}

export function createRoom(apiOrigin: string, token: string, body: CreateStudyRoomBody): Promise<StudyRoom> {
  return apiFetch<StudyRoom>(apiOrigin, "/study-rooms", { method: "POST", token, body });
}

export function listRooms(apiOrigin: string, token: string): Promise<StudyRoom[]> {
  return apiFetch<StudyRoom[]>(apiOrigin, "/study-rooms", { token });
}

export function getRoom(apiOrigin: string, token: string, id: string): Promise<StudyRoomDetail> {
  return apiFetch<StudyRoomDetail>(apiOrigin, `/study-rooms/${id}`, { token });
}

export function getLiveSession(apiOrigin: string, token: string, id: string): Promise<LiveSession> {
  return apiFetch<LiveSession>(apiOrigin, `/study-rooms/${id}/live-session`, { token });
}

export interface InviteBody {
  username: string;
}

export function inviteMember(
  apiOrigin: string,
  token: string,
  studyRoomId: string,
  body: InviteBody,
): Promise<unknown> {
  return apiFetch(apiOrigin, `/study-rooms/${studyRoomId}/invite`, { method: "POST", token, body });
}

export function removeMember(
  apiOrigin: string,
  token: string,
  studyRoomId: string,
  userId: string,
): Promise<void> {
  return apiFetch<void>(apiOrigin, `/study-rooms/${studyRoomId}/members/${userId}`, {
    method: "DELETE",
    token,
  });
}
