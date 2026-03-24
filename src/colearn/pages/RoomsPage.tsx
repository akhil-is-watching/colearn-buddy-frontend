import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "../api/client";
import { useInteractions } from "../hooks/useInteractions";
import { useMaterials } from "../hooks/useMaterials";
import { useStudyRooms } from "../hooks/useStudyRooms";
import type { StudyRoom, StudyRoomDetail, User } from "../types";
import { useCallback, useEffect, useState } from "react";

export interface RoomsPageProps {
  apiOrigin: string;
  onApiOriginChange: (v: string) => void;
  token: string;
  user: User;
  onOpenSession: (room: StudyRoom) => void;
  onLogout: () => void;
}

export function RoomsPage({ apiOrigin, onApiOriginChange, token, user, onOpenSession, onLogout }: RoomsPageProps) {
  const studyRooms = useStudyRooms(apiOrigin, token);
  const materials = useMaterials(apiOrigin, token);
  const interactions = useInteractions(apiOrigin, token);

  const [newRoomName, setNewRoomName] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudyRoomDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [inviteUsername, setInviteUsername] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { setPollRoomId, loadRoomDetail, inviteMember, removeMember, createRoom, refreshRooms, liveSession, liveSessionError } =
    studyRooms;

  const { loadMaterials } = materials;
  const { resetAndLoad } = interactions;

  useEffect(() => {
    if (!expandedId) {
      setDetail(null);
      setPollRoomId(null);
      return;
    }
    setPollRoomId(expandedId);
    setDetailLoading(true);
    void loadRoomDetail(expandedId)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setDetailLoading(false));
    void loadMaterials(expandedId);
    void resetAndLoad(expandedId);
  }, [expandedId, loadRoomDetail, setPollRoomId, loadMaterials, resetAndLoad]);

  const reloadDetail = useCallback(async () => {
    if (!expandedId) return;
    try {
      setDetail(await loadRoomDetail(expandedId));
      await refreshRooms();
    } catch {
      /* noop */
    }
  }, [expandedId, loadRoomDetail, refreshRooms]);

  const onCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    setLocalError(null);
    setBusy(true);
    try {
      await createRoom(newRoomName.trim());
      setNewRoomName("");
    } catch (err) {
      setLocalError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expandedId || !inviteUsername.trim()) return;
    setLocalError(null);
    setBusy(true);
    try {
      await inviteMember(expandedId, inviteUsername.trim());
      setInviteUsername("");
      await reloadDetail();
    } catch (err) {
      setLocalError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onRemoveMember = async (userId: string) => {
    if (!expandedId) return;
    setLocalError(null);
    setBusy(true);
    try {
      await removeMember(expandedId, userId);
      await reloadDetail();
    } catch (err) {
      setLocalError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !expandedId) return;
    if (file.size > 25 * 1024 * 1024) {
      setLocalError("PDF must be 25 MB or smaller.");
      return;
    }
    setLocalError(null);
    try {
      await materials.uploadMaterial(expandedId, file);
    } catch {
      /* materials hook sets uploadError */
    }
  };

  const isOwner = detail && detail.ownerId === user.id;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 text-left">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Study rooms</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Logged in as <strong>{user.username}</strong> — use a room&apos;s UUID as the live session id.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void refreshRooms()}>
            Refresh list
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onLogout}>
            Log out
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>API origin</CardTitle>
          <CardDescription>Must match the server issuing your JWT.</CardDescription>
        </CardHeader>
        <CardContent>
          <Input className="font-mono text-sm" value={apiOrigin} onChange={e => onApiOriginChange(e.target.value)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create study room</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={e => void onCreateRoom(e)} className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[200px] space-y-2">
              <Label htmlFor="roomname">Name</Label>
              <Input
                id="roomname"
                value={newRoomName}
                onChange={e => setNewRoomName(e.target.value)}
                placeholder="Exam prep"
                maxLength={256}
              />
            </div>
            <Button type="submit" disabled={busy || !newRoomName.trim()}>
              Create
            </Button>
          </form>
        </CardContent>
      </Card>

      {studyRooms.error && <p className="text-sm text-destructive">{studyRooms.error}</p>}
      {localError && <p className="text-sm text-destructive">{localError}</p>}

      <div className="space-y-3">
        <h2 className="text-lg font-medium">Your rooms</h2>
        {studyRooms.loading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {!studyRooms.loading && studyRooms.rooms.length === 0 && (
          <p className="text-sm text-muted-foreground">No rooms yet — create one above.</p>
        )}
        {studyRooms.rooms.map(room => (
          <Card key={room.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">{room.name}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setExpandedId(expandedId === room.id ? null : room.id)}>
                    {expandedId === room.id ? "Hide details" : "Details"}
                  </Button>
                  <Button type="button" size="sm" onClick={() => onOpenSession(room)}>
                    Open live session
                  </Button>
                </div>
              </div>
              <CardDescription className="font-mono text-xs break-all">id: {room.id}</CardDescription>
            </CardHeader>
            {expandedId === room.id && (
              <CardContent className="space-y-6 border-t pt-4">
                <div>
                  <h3 className="text-sm font-medium mb-2">Live session (ephemeral WebRTC)</h3>
                  {liveSessionError && <p className="text-xs text-destructive mb-1">{liveSessionError}</p>}
                  {liveSession ? (
                    <p className="text-sm text-muted-foreground">
                      <strong className="text-foreground">{liveSession.participantCount}</strong> participant(s) —{" "}
                      {liveSession.active ? "active" : "inactive"}. Polled every 10s.
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">Loading live snapshot…</p>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-medium mb-2">Members</h3>
                  {detailLoading && <p className="text-xs text-muted-foreground">Loading members…</p>}
                  {!detailLoading && detail && (
                    <ul className="text-sm space-y-2">
                      {detail.members.map(m => (
                        <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-md px-3 py-2">
                          <span>
                            <strong>{m.user.username}</strong>{" "}
                            <span className="text-muted-foreground">({m.role})</span>
                          </span>
                          {isOwner && m.userId !== user.id && m.role !== "owner" && (
                            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void onRemoveMember(m.userId)}>
                              Remove
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {isOwner && (
                    <form onSubmit={e => void onInvite(e)} className="mt-3 flex flex-wrap gap-2 items-end">
                      <div className="flex-1 min-w-[160px]">
                        <Label htmlFor={`invite-${room.id}`}>Invite by username</Label>
                        <Input
                          id={`invite-${room.id}`}
                          value={inviteUsername}
                          onChange={e => setInviteUsername(e.target.value)}
                          placeholder="friend_name"
                        />
                      </div>
                      <Button type="submit" size="sm" disabled={busy || !inviteUsername.trim()}>
                        Invite
                      </Button>
                    </form>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-medium mb-2">Materials (PDF)</h3>
                  <p className="text-xs text-muted-foreground mb-2">Field name <code className="text-xs">file</code>, max 25 MB.</p>
                  <Input type="file" accept=".pdf,application/pdf" onChange={e => void onUploadPdf(e)} disabled={materials.uploading} />
                  {materials.materialsError && <p className="text-xs text-destructive mt-1">{materials.materialsError}</p>}
                  {materials.uploadError && <p className="text-xs text-destructive mt-1">{materials.uploadError}</p>}
                  {materials.loading && <p className="text-xs text-muted-foreground mt-2">Loading materials…</p>}
                  <ul className="mt-2 text-sm space-y-1">
                    {materials.materials.map(mat => (
                      <li key={mat.id} className="font-mono text-xs">
                        {mat.filename} — {new Date(mat.createdAt).toLocaleString()}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-sm font-medium mb-2">Agent interactions</h3>
                  <p className="text-xs text-muted-foreground mb-2">Newest first (server order).</p>
                  {interactions.error && <p className="text-xs text-destructive mb-1">{interactions.error}</p>}
                  <ul className="text-sm space-y-2 max-h-48 overflow-y-auto border rounded-md p-3 bg-muted/30">
                    {interactions.interactions.map(row => (
                      <li key={row.id}>
                        <span className="text-muted-foreground">[{row.role}]</span> {row.content}
                      </li>
                    ))}
                  </ul>
                  {interactions.hasMore && (
                    <Button type="button" variant="outline" size="sm" className="mt-2" disabled={interactions.loading} onClick={() => void interactions.loadMore()}>
                      {interactions.loading ? "Loading…" : "Load more"}
                    </Button>
                  )}
                </div>
              </CardContent>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

export default RoomsPage;
