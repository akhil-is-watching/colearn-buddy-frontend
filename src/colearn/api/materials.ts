import { apiFetch } from "./client";
import type { Material } from "../types";

export function listMaterials(apiOrigin: string, token: string, studyRoomId: string): Promise<Material[]> {
  return apiFetch<Material[]>(apiOrigin, `/study-rooms/${studyRoomId}/materials`, { token });
}

export function uploadMaterial(
  apiOrigin: string,
  token: string,
  studyRoomId: string,
  file: File,
): Promise<Material> {
  const formData = new FormData();
  formData.append("file", file);
  return apiFetch<Material>(apiOrigin, `/study-rooms/${studyRoomId}/materials`, {
    method: "POST",
    token,
    formData,
  });
}
