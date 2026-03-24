import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { SignalingError } from "./ack";
import { getApiOrigin } from "./env";
import { useAgentAudio } from "./hooks/useAgentAudio";
import { useJanusPublisherWebRtc } from "./hooks/useJanusPublisherWebRtc";
import { useRoom } from "./hooks/useRoom";
import { useSignaling } from "./hooks/useSignaling";
import { TtsAudioPlayer } from "./tts-playback";
import type { BridgeEnvelope, HealthResponse, Participant } from "./types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function ColearnDemo() {
  const [apiOrigin, setApiOrigin] = useState(() => getApiOrigin());
  const [jwt, setJwt] = useState("");
  const [roomId, setRoomId] = useState("demo-room");
  const [participantId, setParticipantId] = useState(() => `user-${Math.random().toString(36).slice(2, 9)}`);
  const [displayName, setDisplayName] = useState("Host");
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

  const { socket, status, lastError, connect, disconnect, checkHealth } = useSignaling({
    apiOrigin,
    token: jwt,
  });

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
    participantId: joinedRoomId ? participantId : null,
    mediaStream: publisherStream,
    active: publisherOn && !!publisherStream,
  });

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

  const onJoin = () =>
    run("join", async () => {
      setOpsError(null);
      await joinRoom({ roomId, participantId, name: displayName });
      setJoinedRoomId(roomId);
    });

  const onLeave = () =>
    run("leave", async () => {
      if (!joinedRoomId) return;
      setOpsError(null);
      await leaveRoom(joinedRoomId, participantId);
      setJoinedRoomId(null);
      setMicOn(false);
      setPublisherOn(false);
      publisherStream?.getTracks().forEach(t => t.stop());
      setPublisherStream(null);
    });

  const onStartAgent = () =>
    run("agent", async () => {
      if (!joinedRoomId) return;
      const ack = await startAgent(joinedRoomId, agentName);
      if ("duplicate" in ack && ack.duplicate) {
        setLastAgentAck("duplicate: agent already running for this room");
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

  const canJoin = status === "connected" && joinedRoomId === null;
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

  useEffect(() => {
    return () => {
      ttsPlayerRef.current.stop();
    };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 text-left">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Colearn Buddy client</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Socket.IO signaling to the Nest gateway (default API{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">http://localhost:3000</code>). Sign a JWT with the
          same secret as the server (<code className="rounded bg-muted px-1 py-0.5 text-xs">JWT_SECRET</code>, often{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">dev-secret</code> in dev).
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Connection</CardTitle>
          <CardDescription>
            REST uses the same origin as Socket.IO. Server HTTP CORS is controlled by{" "}
            <code className="text-xs">CORS_ORIGIN</code> (often <code className="text-xs">*</code> in dev).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="api">API origin</Label>
            <Input id="api" value={apiOrigin} onChange={e => setApiOrigin(e.target.value)} className="font-mono text-sm" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="jwt">JWT</Label>
            <textarea
              id="jwt"
              value={jwt}
              onChange={e => setJwt(e.target.value)}
              rows={3}
              placeholder="Paste HS256 JWT…"
              className={cn(
                "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm font-mono",
                "placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
            />
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <Button type="button" onClick={connect} disabled={!jwt.trim() || status === "connected" || status === "connecting"}>
              Connect
            </Button>
            <Button type="button" variant="secondary" onClick={disconnect} disabled={status === "disconnected"}>
              Disconnect
            </Button>
            <Button type="button" variant="outline" onClick={onHealth}>
              GET /health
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
          <CardTitle>Room</CardTitle>
          <CardDescription>Join before starting the agent or sending mic audio.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="room">Room ID</Label>
              <Input id="room" value={roomId} onChange={e => setRoomId(e.target.value)} className="font-mono text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pid">Participant ID</Label>
              <Input id="pid" value={participantId} onChange={e => setParticipantId(e.target.value)} className="font-mono text-sm" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="dname">Display name</Label>
              <Input id="dname" value={displayName} onChange={e => setDisplayName(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={onJoin} disabled={!canJoin || !!busy}>
              Join room
            </Button>
            <Button type="button" variant="secondary" onClick={onLeave} disabled={!showJoined || !!busy}>
              Leave room
            </Button>
            {busy && <span className="text-sm text-muted-foreground self-center">{busy}…</span>}
          </div>
          {opsError && <p className="text-sm text-destructive">{opsError}</p>}
          {lastRoomError && <p className="text-sm text-destructive">{lastRoomError}</p>}
          {showJoined && (
            <p className="text-sm">
              Joined <code className="rounded bg-muted px-1">{joinedRoomId}</code> — your Janus{" "}
              <code className="rounded bg-muted px-1">feedId</code>:{" "}
              <strong>{myFeedId ?? "—"}</strong>
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Agent</CardTitle>
          <CardDescription>
            <code className="text-xs">start-agent</code> is idempotent; duplicate starts return{" "}
            <code className="text-xs">duplicate: true</code>.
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
            {capturing && agentSpeaking && <span className="text-xs text-amber-500 font-medium">muted — agent speaking</span>}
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
            Play <code className="text-xs">tts_chunk_out</code> locally (Web Audio)
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Janus publisher (WebRTC)</CardTitle>
          <CardDescription>
            Publishes your camera + mic to Janus via <code className="text-xs">webrtc-offer</code> (
            <code className="text-xs">role: publisher</code>). Subscribing to other feeds in VideoRoom is not on this
            Socket.IO gateway—use a backend subscriber attach or <code className="text-xs">janus.js</code> against your
            Janus WebSocket (e.g. <code className="text-xs">ws://…:8188</code>).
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
          <CardDescription>
            <code className="text-xs">participant-joined</code> / <code className="text-xs">room-updated</code> /{" "}
            <code className="text-xs">agent-bridge-event</code>
          </CardDescription>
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
            <h3 className="text-sm font-medium">Transcripts</h3>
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

export default ColearnDemo;
