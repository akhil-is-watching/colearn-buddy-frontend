import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { emitAck } from "../ack";
import {
  INBOUND_EVENTS,
  OUTBOUND_EVENTS,
  type BridgeEnvelope,
  type JanusPublisherConfiguredEvent,
  type JoinRoomAckData,
  type JoinRoomBody,
  type Participant,
  type ParticipantJoinedHumanPayload,
  type ParticipantLeftPayload,
  type RoomState,
  type StartAgentAckData,
  type TranscriptPayload,
} from "../types";

function participantFromJoined(payload: ParticipantJoinedHumanPayload | Participant): Participant {
  if ("participantId" in payload) {
    const h = payload as ParticipantJoinedHumanPayload;
    return {
      id: h.participantId,
      roomId: h.roomId,
      name: h.name,
      type: h.type,
      feedId: h.feedId,
    };
  }
  return { ...(payload as Participant) };
}

function transcriptText(payload: TranscriptPayload): string {
  if (typeof payload.text === "string") return payload.text;
  if (typeof payload.transcript === "string") return payload.transcript;
  return JSON.stringify(payload);
}

export interface UseRoomResult {
  room: RoomState | null;
  myFeedId: number | null;
  participants: Participant[];
  transcripts: string[];
  lastJanusEvent: JanusPublisherConfiguredEvent | null;
  bridgeEvents: BridgeEnvelope[];
  joinRoom: (body: JoinRoomBody) => Promise<JoinRoomAckData>;
  leaveRoom: (roomId: string, participantId: string) => Promise<RoomState>;
  startAgent: (roomId: string, name?: string) => Promise<StartAgentAckData>;
  stopAgent: (roomId: string) => Promise<void>;
  clearTranscripts: () => void;
  agentRunning: boolean;
  lastRoomError: string | null;
}

export function useRoom(socket: Socket | null): UseRoomResult {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myFeedId, setMyFeedId] = useState<number | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [transcripts, setTranscripts] = useState<string[]>([]);
  const [lastJanusEvent, setLastJanusEvent] = useState<JanusPublisherConfiguredEvent | null>(null);
  const [bridgeEvents, setBridgeEvents] = useState<BridgeEnvelope[]>([]);
  const [lastRoomError, setLastRoomError] = useState<string | null>(null);

  const rejoinCredRef = useRef<JoinRoomBody | null>(null);
  const socketRef = useRef(socket);
  socketRef.current = socket;

  const syncFromRoomState = useCallback((r: RoomState) => {
    setRoom(r);
    setParticipants([...r.participants]);
  }, []);

  const joinRoom = useCallback(
    async (body: JoinRoomBody) => {
      const s = socketRef.current;
      if (!s) throw new Error("Socket not available");
      setLastRoomError(null);
      const data = await emitAck<JoinRoomAckData>(s, OUTBOUND_EVENTS.joinRoom, body);
      rejoinCredRef.current = body;
      setMyFeedId(data.feedId);
      syncFromRoomState(data.room);
      return data;
    },
    [syncFromRoomState],
  );

  const leaveRoom = useCallback(
    async (roomId: string, participantId: string) => {
      const s = socketRef.current;
      if (!s) throw new Error("Socket not available");
      setLastRoomError(null);
      const r = await emitAck<RoomState>(s, OUTBOUND_EVENTS.leaveRoom, { roomId, participantId });
      rejoinCredRef.current = null;
      setMyFeedId(null);
      syncFromRoomState(r);
      return r;
    },
    [syncFromRoomState],
  );

  const startAgent = useCallback(async (roomId: string, name?: string) => {
    const s = socketRef.current;
    if (!s) throw new Error("Socket not available");
    setLastRoomError(null);
    return emitAck<StartAgentAckData>(s, OUTBOUND_EVENTS.startAgent, { roomId, ...(name ? { name } : {}) });
  }, []);

  const stopAgent = useCallback(async (roomId: string) => {
    const s = socketRef.current;
    if (!s) throw new Error("Socket not available");
    setLastRoomError(null);
    await emitAck<{ stopped: true }>(s, OUTBOUND_EVENTS.stopAgent, { roomId });
  }, []);

  const clearTranscripts = useCallback(() => setTranscripts([]), []);

  useEffect(() => {
    if (!socket) return;

    const rejoinIfNeeded = () => {
      const cred = rejoinCredRef.current;
      const s = socketRef.current;
      if (!cred || !s?.connected) return;
      void (async () => {
        try {
          const data = await emitAck<JoinRoomAckData>(s, OUTBOUND_EVENTS.joinRoom, cred);
          setMyFeedId(data.feedId);
          syncFromRoomState(data.room);
        } catch (e) {
          setLastRoomError(e instanceof Error ? e.message : String(e));
        }
      })();
    };

    socket.on("connect", rejoinIfNeeded);
    return () => {
      socket.off("connect", rejoinIfNeeded);
    };
  }, [socket, syncFromRoomState]);

  useEffect(() => {
    if (!socket) return;

    const onParticipantJoined = (payload: ParticipantJoinedHumanPayload | Participant) => {
      const p = participantFromJoined(payload);
      setParticipants(prev => {
        const next = prev.filter(x => x.id !== p.id);
        next.push(p);
        return next;
      });
    };

    const onParticipantLeft = (payload: ParticipantLeftPayload) => {
      setParticipants(prev => prev.filter(p => p.id !== payload.participantId));
    };

    const onRoomUpdated = (r: RoomState) => {
      syncFromRoomState(r);
    };

    const onJanus = (ev: JanusPublisherConfiguredEvent) => {
      if (ev?.type === "publisher-configured") {
        setLastJanusEvent(ev);
      }
    };

    const onBridge = (envelope: BridgeEnvelope) => {
      setBridgeEvents(prev => [...prev.slice(-199), envelope]);
      if (envelope.type === "transcript_partial" || envelope.type === "transcript_final") {
        const text = transcriptText(envelope.payload as TranscriptPayload);
        const line =
          envelope.type === "transcript_final" ? `[final] ${text}` : `[partial] ${text}`;
        setTranscripts(prev => [...prev.slice(-99), line]);
      }
    };

    socket.on(INBOUND_EVENTS.participantJoined, onParticipantJoined);
    socket.on(INBOUND_EVENTS.participantLeft, onParticipantLeft);
    socket.on(INBOUND_EVENTS.roomUpdated, onRoomUpdated);
    socket.on(INBOUND_EVENTS.janusEvent, onJanus);
    socket.on(INBOUND_EVENTS.agentBridgeEvent, onBridge);

    return () => {
      socket.off(INBOUND_EVENTS.participantJoined, onParticipantJoined);
      socket.off(INBOUND_EVENTS.participantLeft, onParticipantLeft);
      socket.off(INBOUND_EVENTS.roomUpdated, onRoomUpdated);
      socket.off(INBOUND_EVENTS.janusEvent, onJanus);
      socket.off(INBOUND_EVENTS.agentBridgeEvent, onBridge);
    };
  }, [socket, syncFromRoomState]);

  const agentRunning = useMemo(() => participants.some(p => p.type === "bot"), [participants]);

  return {
    room,
    myFeedId,
    participants,
    transcripts,
    lastJanusEvent,
    bridgeEvents,
    joinRoom,
    leaveRoom,
    startAgent,
    stopAgent,
    clearTranscripts,
    agentRunning,
    lastRoomError,
  };
}
