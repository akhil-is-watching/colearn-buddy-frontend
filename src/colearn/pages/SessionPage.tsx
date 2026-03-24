import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SignalingError } from "../ack";
import { useAgentAudio } from "../hooks/useAgentAudio";
import { useJanusPublisherWebRtc } from "../hooks/useJanusPublisherWebRtc";
import { useRoom } from "../hooks/useRoom";
import { useSignaling } from "../hooks/useSignaling";
import { TtsAudioPlayer } from "../tts-playback";
import type { BridgeEnvelope, HealthResponse, Participant, StudyRoom, User } from "../types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface SessionPageProps {
  apiOrigin: string;
  accessToken: string;
  user: User;
  studyRoom: StudyRoom;
  onLeaveSession: () => void;
}

export function SessionPage({ apiOrigin, accessToken, user, studyRoom, onLeaveSession }: SessionPageProps) {
  const [displayName, setDisplayName] = useState(user.username);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [opsError, setOpsError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [joinedRoomId, setJoinedRoomId] = useState<string | null>(null);
  const [agentName, setAgentName] = useState("AI Assistant");
  const [lastAgentAck, setLastAgentAck] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [publisherOn, setPublisherOn] = useState(false);
  const [playTts, setPlayTts] = useState(false);
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [publisherStream, setPublisherStream] = useState<MediaStream | null>(null);

  const ttsPlayerRef = useRef(new TtsAudioPlayer());
  const lastTtsEventCountRef = useRef(0);
  const joinAttemptedRef = useRef(false);
  const socketRef = useRef<ReturnType<typeof useSignaling>["socket"]>(null);
  const leaveRoomRef = useRef<(roomId: string, participantId: string) => Promise<unknown>>(async () => {});
  const userIdRef = useRef(user.id);
  userIdRef.current = user.id;
  const studyRoomIdRef = useRef(studyRoom.id);
  studyRoomIdRef.current = studyRoom.id;

  const { socket, status, lastError, connect, disconnect, checkHealth } = useSignaling({
    apiOrigin,
    token: accessToken,
  });
  socketRef.current = socket;

  const {
    room,
    myFeedId,
    participants,
    transcripts,
    joinRoom,
    leaveRoom,
    startAgent,
    stopAgent,
    clearTranscripts,
    agentRunning,
    lastRoomError,
    bridgeEvents,
  } = useRoom(socket);

  leaveRoomRef.current = leaveRoom;

  const agentReady = agentRunning;

  const { capturing, error: audioError, clearError: clearAudioError } = useAgentAudio({
    socket,
    roomId: joinedRoomId,
    enabled: micOn,
    agentReady,
    mutedWhileAgentSpeaks: agentSpeaking,
  });

  const { publisherError, negotiating } = useJanusPublisherWebRtc({
    socket,
    roomId: joinedRoomId,
    participantId: joinedRoomId ? user.id : null,
    mediaStream: publisherStream,
    active: publisherOn && !!publisherStream,
  });

  useEffect(() => {
    if (!socket) return;
    if (!socket.connected && !socket.active) {
      connect();
    }
  }, [socket, connect]);

  useEffect(() => {
    if (status !== "connected" || joinedRoomId || !socket?.connected || joinAttemptedRef.current) return;
    joinAttemptedRef.current = true;
    void (async () => {
      try {
        setOpsError(null);
        await joinRoom({
          roomId: studyRoom.id,
          participantId: user.id,
          name: displayName.trim() || user.username,
        });
        setJoinedRoomId(studyRoom.id);
      } catch (e) {
        joinAttemptedRef.current = false;
        setOpsError(e instanceof SignalingError ? e.message : e instanceof Error ? e.message : String(e));
      }
    })();
  }, [status, joinedRoomId, socket, studyRoom.id, user.id, user.username, displayName, joinRoom]);

  useEffect(() => {
    return () => {
      const s = socketRef.current;
      const roomId = studyRoomIdRef.current;
      const uid = userIdRef.current;
      if (s?.connected && roomId) {
        void leaveRoomRef.current(roomId, uid).catch(() => {});
      }
      ttsPlayerRef.current.stop();
      s?.disconnect();
    };
  }, []);

  const run = useCallback(async (label: string, fn: () => Promise<void>, errorTarget: "health" | "ops" = "ops") => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof SignalingError ? e.message : e instanceof Error ? e.message : String(e);
      if (errorTarget === "health") setHealthError(msg);
      else setOpsError(msg);
    } finally {
      setBusy(null);
    }
  }, []);

  const onHealth = () =>
    run(
      "health",
      async () => {
        setHealthError(null);
        setHealth(await checkHealth());
      },
      "health",
    );

  const onLeave = () =>
    run("leave", async () => {
      if (!joinedRoomId) return;
      setOpsError(null);
      await leaveRoom(joinedRoomId, user.id);
      setJoinedRoomId(null);
      setMicOn(false);
      setPublisherOn(false);
      publisherStream?.getTracks().forEach(t => t.stop());
      setPublisherStream(null);
      disconnect();
      onLeaveSession();
    });

  const onStartAgent = () =>
    run("agent", async () => {
      if (!joinedRoomId) return;
      const ack = await startAgent(joinedRoomId, agentName);
      if ("duplicate" in ack && ack.duplicate) {
        setLastAgentAck(`duplicate: agent already running (agentId=${ack.agentId ?? "null"})`);
      } else {
        const p = ack as Participant;
        setLastAgentAck(`started ${p.id} feedId=${p.feedId ?? "—"} handleId=${p.handleId ?? "—"}`);
      }
    });

  const onStopAgent = () =>
    run("stop-agent", async () => {
      if (!joinedRoomId) return;
      await stopAgent(joinedRoomId);
      setLastAgentAck(null);
    });

  const togglePublisher = () =>
    run("publisher", async () => {
      if (publisherOn) {
        setPublisherOn(false);
        publisherStream?.getTracks().forEach(t => t.stop());
        setPublisherStream(null);
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      setPublisherStream(stream);
      setPublisherOn(true);
    });

  const showJoined = joinedRoomId !== null;
  const botParticipant = useMemo(() => participants.find(p => p.type === "bot"), [participants]);

  useEffect(() => {
    if (!playTts) {
      ttsPlayerRef.current.stop();
      lastTtsEventCountRef.current = 0;
      setAgentSpeaking(false);
      return;
    }
    const complete = bridgeEvents.filter((e): e is BridgeEnvelope => e.type === "tts_audio_complete");
    for (let i = lastTtsEventCountRef.current; i < complete.length; i++) {
      const payload = complete[i]!.payload as { dataBase64?: string };
      if (payload.dataBase64) {
        setAgentSpeaking(true);
        void ttsPlayerRef.current.playWavBase64(payload.dataBase64, () => setAgentSpeaking(false));
      }
    }
    lastTtsEventCountRef.current = complete.length;
  }, [bridgeEvents, playTts]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 text-left">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Live session</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Room <code className="rounded bg-muted px-1 text-xs">{studyRoom.name}</code> —{" "}
            <span className="font-mono text-xs">{studyRoom.id}</span>
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void onLeave()} disabled={!!busy}>
          Back to study rooms
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Connection</CardTitle>
          <CardDescription>Socket uses the same JWT as REST. Auto-join runs when connected.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            API: <code className="text-xs">{apiOrigin}</code> — User <strong>{user.username}</strong> (
            <span className="font-mono text-xs">{user.id}</span>)
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <Button type="button" variant="outline" onClick={onHealth}>
              GET /health
            </Button>
            <Button type="button" variant="outline" onClick={() => connect()} disabled={status === "connected"}>
              Reconnect socket
            </Button>
            <span className="text-sm text-muted-foreground">
              status: <strong className="text-foreground">{status}</strong>
              {lastError ? ` — ${lastError}` : ""}
            </span>
          </div>
          {health && (
            <pre className="text-xs bg-muted rounded-lg p-3 overflow-x-auto">{JSON.stringify(health, null, 2)}</pre>
          )}
          {healthError && <p className="text-sm text-destructive">{healthError}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Display name</CardTitle>
          <CardDescription>Sent with join-room (server may fall back to username if empty).</CardDescription>
        </CardHeader>
        <CardContent>
          <Input value={displayName} onChange={e => setDisplayName(e.target.value)} disabled={showJoined} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Media room</CardTitle>
          <CardDescription>Ephemeral participants for WebRTC + agent (study room UUID = Socket roomId).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {opsError && <p className="text-sm text-destructive">{opsError}</p>}
          {lastRoomError && <p className="text-sm text-destructive">{lastRoomError}</p>}
          {showJoined && (
            <p className="text-sm">
              Joined — Janus <code className="rounded bg-muted px-1 text-xs">feedId</code>:{" "}
              <strong>{myFeedId ?? "—"}</strong>
            </p>
          )}
          {!showJoined && status === "connected" && <p className="text-sm text-muted-foreground">Joining room…</p>}
          {busy && <p className="text-sm text-muted-foreground">{busy}…</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Agent</CardTitle>
          <CardDescription>
            Order: join-room → (optional Janus publisher) → start-agent → mic. Duplicate start returns{" "}
            <code className="text-xs">agentId</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 max-w-md">
            <Label htmlFor="aname">Bot display name</Label>
            <Input id="aname" value={agentName} onChange={e => setAgentName(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={onStartAgent} disabled={!showJoined || !!busy}>
              Start agent
            </Button>
            <Button type="button" variant="destructive" onClick={onStopAgent} disabled={!showJoined || !!busy}>
              Stop agent
            </Button>
          </div>
          {lastAgentAck && <p className="text-sm text-muted-foreground">{lastAgentAck}</p>}
          <div className="flex flex-wrap gap-4 items-center">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={micOn} onChange={e => setMicOn(e.target.checked)} disabled={!showJoined || !agentReady} />
              Mic → agent (<code className="text-xs">agent-audio-chunk</code>, 16 kHz PCM16)
            </label>
            {capturing && !agentSpeaking && <span className="text-xs text-muted-foreground">capturing</span>}
            {capturing && agentSpeaking && (
              <span className="text-xs text-amber-500 font-medium">muted — agent speaking</span>
            )}
          </div>
          {!agentReady && showJoined && (
            <p className="text-xs text-muted-foreground">Start the agent before enabling the mic.</p>
          )}
          {audioError && (
            <p className="text-sm text-destructive">
              {audioError}{" "}
              <button type="button" className="underline" onClick={clearAudioError}>
                dismiss
              </button>
            </p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={playTts} onChange={e => setPlayTts(e.target.checked)} />
            Play <code className="text-xs">tts_audio_complete</code> locally (WAV, decodeAudioData)
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Janus publisher (WebRTC)</CardTitle>
          <CardDescription>
            Uses <code className="text-xs">fromParticipantId</code> = your user id for ICE/trickle.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button type="button" variant="outline" onClick={() => void togglePublisher()} disabled={!showJoined || !!busy}>
            {publisherOn ? "Stop publisher" : "Start publisher (camera + mic)"}
          </Button>
          {negotiating && <p className="text-xs text-muted-foreground">Negotiating with Janus…</p>}
          {publisherError && <p className="text-sm text-destructive">{publisherError}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Participants &amp; transcripts</CardTitle>
          <CardDescription>Socket events for this study room.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 font-medium">id</th>
                  <th className="text-left p-2 font-medium">name</th>
                  <th className="text-left p-2 font-medium">type</th>
                  <th className="text-left p-2 font-medium">feedId</th>
                  <th className="text-left p-2 font-medium">handleId</th>
                </tr>
              </thead>
              <tbody>
                {participants.map(p => (
                  <tr key={p.id} className="border-b border-border/60">
                    <td className="p-2 font-mono text-xs">{p.id}</td>
                    <td className="p-2">{p.name}</td>
                    <td className="p-2">{p.type}</td>
                    <td className="p-2 font-mono">{p.feedId ?? "—"}</td>
                    <td className="p-2 font-mono">{p.handleId ?? "—"}</td>
                  </tr>
                ))}
                {participants.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-muted-foreground text-sm">
                      No participants yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {botParticipant && (
            <p className="text-sm">
              Bot: <code className="rounded bg-muted px-1 text-xs">{botParticipant.id}</code> — feedId{" "}
              <strong>{botParticipant.feedId ?? "—"}</strong>, handleId <strong>{botParticipant.handleId ?? "—"}</strong>
            </p>
          )}
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-medium">Live transcripts (bridge)</h3>
            <Button type="button" variant="ghost" size="sm" onClick={clearTranscripts}>
              Clear
            </Button>
          </div>
          <ul className="text-sm space-y-1 max-h-48 overflow-y-auto rounded-md border p-3 bg-muted/30 font-mono">
            {transcripts.length === 0 ? (
              <li className="text-muted-foreground">Waiting for transcript events…</li>
            ) : (
              transcripts.map((t, i) => (
                <li key={i}>{t}</li>
              ))
            )}
          </ul>
          {room && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">Raw room state</summary>
              <pre className="mt-2 bg-muted rounded-lg p-3 overflow-x-auto">{JSON.stringify(room, null, 2)}</pre>
            </details>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default SessionPage;
