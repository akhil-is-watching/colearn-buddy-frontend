// --- REST / HTTP (FRONTEND_INTEGRATION.md) ---

export type ParticipantType = "human" | "bot";

export interface User {
  id: string;
  username: string;
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}

export interface StudyRoom {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
}

export type StudyRoomMemberRole = "owner" | "member";

export interface StudyRoomMember {
  id: string;
  studyRoomId: string;
  userId: string;
  role: StudyRoomMemberRole;
  joinedAt: string;
  user: User;
}

export interface StudyRoomDetail extends StudyRoom {
  members: StudyRoomMember[];
}

export interface Material {
  id: string;
  studyRoomId: string;
  uploadedByUserId: string;
  filename: string;
  mimeType: string;
  createdAt: string;
}

export type InteractionRole = "user" | "assistant";

export interface AgentInteraction {
  id: string;
  studyRoomId: string;
  userId: string | null;
  role: InteractionRole;
  content: string;
  createdAt: string;
}

export interface LiveSessionParticipant {
  id: string;
  displayName: string;
  type: ParticipantType;
}

export interface LiveSession {
  active: boolean;
  participantCount: number;
  participants: LiveSessionParticipant[];
}

// --- Socket / media ---

/** Mirrors backend Participant where relevant for the client. */
export interface Participant {
  id: string;
  socketId?: string;
  roomId?: string;
  name: string;
  type: ParticipantType;
  joinedAt?: number;
  feedId?: number;
  handleId?: number;
}

export interface RoomState {
  roomId: string;
  createdAt: number;
  participants: Participant[];
}

/** Emitted for humans on join (narrow shape from gateway). */
export interface ParticipantJoinedHumanPayload {
  participantId: string;
  roomId: string;
  name: string;
  type: ParticipantType;
  feedId: number;
}

export interface ParticipantLeftPayload {
  roomId: string;
  participantId: string;
}

export type JanusJsep = RTCSessionDescriptionInit;

export interface JanusPublisherConfiguredEvent {
  type: "publisher-configured";
  participantId: string;
  jsep: JanusJsep;
}

export type BridgeEventType =
  | "audio_chunk_in"
  | "vad_event"
  | "transcript_partial"
  | "transcript_final"
  | "tts_chunk_out"
  | "tts_audio_complete"
  | "agent_state";

export interface BridgeEnvelope<T = Record<string, unknown>> {
  roomId: string;
  agentId: string;
  type: BridgeEventType;
  payload: T;
  timestamp: number;
  turnId?: string;
  sequence?: number;
  isFinal?: boolean;
}

export interface TranscriptPayload {
  text?: string;
  transcript?: string;
  [key: string]: unknown;
}

export interface TtsChunkPayload {
  dataBase64: string;
  encoding: "pcm16";
  sampleRate: number;
}

export const OUTBOUND_EVENTS = {
  joinRoom: "join-room",
  leaveRoom: "leave-room",
  webrtcOffer: "webrtc-offer",
  webrtcAnswer: "webrtc-answer",
  iceCandidate: "ice-candidate",
  startAgent: "start-agent",
  stopAgent: "stop-agent",
  agentAudioChunk: "agent-audio-chunk",
} as const;

export const INBOUND_EVENTS = {
  participantJoined: "participant-joined",
  participantLeft: "participant-left",
  roomUpdated: "room-updated",
  janusEvent: "janus-event",
  agentBridgeEvent: "agent-bridge-event",
  webrtcOffer: "webrtc-offer",
  webrtcAnswer: "webrtc-answer",
  iceCandidate: "ice-candidate",
} as const;

/** For humans, `participantId` is ignored by server (JWT user id is used); still send `user.id` for leave-room parity. */
export interface JoinRoomBody {
  roomId: string;
  participantId?: string;
  name: string;
  type?: ParticipantType;
}

export interface JoinRoomAckData {
  room: RoomState;
  feedId: number;
}

export interface LeaveRoomBody {
  roomId: string;
  participantId: string;
}

export interface WebRtcOfferBody {
  roomId: string;
  fromParticipantId: string;
  sdp: string;
  role: "publisher" | "subscriber";
}

export interface WebRtcOfferPublisherAck {
  configured: true;
  jsep: JanusJsep;
}

export interface WebRtcOfferSubscriberAck {
  forwarded: true;
  role: "subscriber";
}

export interface WebRtcAnswerBody {
  roomId: string;
  fromParticipantId: string;
  sdp: string;
  role: "publisher" | "subscriber";
}

export interface IceCandidateBody {
  roomId: string;
  fromParticipantId: string;
  candidate: string;
  role: "publisher" | "subscriber";
}

export interface StartAgentBody {
  roomId: string;
  name?: string;
}

export type StartAgentAckData = Participant | { duplicate: true; agentId: string | null };

export interface StopAgentBody {
  roomId: string;
}

export interface StopAgentAckData {
  stopped: true;
}

export interface AgentAudioChunkBody {
  roomId: string;
  encoding: "pcm16";
  sampleRate: 16000;
  dataBase64: string;
  sequence?: number;
}
