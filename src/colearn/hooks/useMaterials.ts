import { useCallback, useState } from "react";
import * as materialsApi from "../api/materials";
import { ApiError } from "../api/client";
import type { Material } from "../types";

export interface UseMaterialsResult {
  materials: Material[];
  loading: boolean;
  uploading: boolean;
  materialsError: string | null;
  uploadError: string | null;
  loadMaterials: (studyRoomId: string) => Promise<void>;
  uploadMaterial: (studyRoomId: string, file: File) => Promise<void>;
}

export function useMaterials(apiOrigin: string, token: string | null): UseMaterialsResult {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [materialsError, setMaterialsError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadMaterials = useCallback(
    async (studyRoomId: string) => {
      if (!token) return;
      setLoading(true);
      setMaterialsError(null);
      try {
        const list = await materialsApi.listMaterials(apiOrigin, token, studyRoomId);
        setMaterials(list);
      } catch (e) {
        setMaterials([]);
        setMaterialsError(e instanceof ApiError ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [apiOrigin, token],
  );

  const uploadMaterial = useCallback(
    async (studyRoomId: string, file: File) => {
      if (!token) return;
      setUploading(true);
      setUploadError(null);
      try {
        await materialsApi.uploadMaterial(apiOrigin, token, studyRoomId, file);
        const list = await materialsApi.listMaterials(apiOrigin, token, studyRoomId);
        setMaterials(list);
      } catch (e) {
        setUploadError(e instanceof ApiError ? e.message : String(e));
      } finally {
        setUploading(false);
      }
    },
    [apiOrigin, token],
  );

  return {
    materials,
    loading,
    uploading,
    materialsError,
    uploadError,
    loadMaterials,
    uploadMaterial,
  };
}
