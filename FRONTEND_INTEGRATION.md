# Frontend integration guide

Complete reference for building a client against the Colearn Buddy backend: **REST** (accounts, study rooms, PDF materials, interaction history), **Socket.IO** (WebRTC signaling with Janus, AI voice agent), behaviors, limits, and error cases.

---

## Table of contents

1. [Overview](#overview)
2. [Prerequisites and environment](#prerequisites-and-environment)
3. [Base URL, CORS, and HTTP conventions](#base-url-cors-and-http-conventions)
4. [Authentication (JWT)](#authentication-jwt)
5. [End-to-end workflows](#end-to-end-workflows)
6. [REST API — full specification](#rest-api--full-specification)
7. [Socket.IO — full specification](#socket-io--full-specification)
8. [Data shapes reference](#data-shapes-reference)
9. [Limits, rate limiting, and idempotency](#limits-rate-limiting-and-idempotency)
10. [Errors and troubleshooting](#errors-and-troubleshooting)
11. [Security notes](#security-notes)
12. [Checklist](#checklist)

---

## Overview

| Layer | Responsibility |
|--------|----------------|
| **REST** | Register/login, CRUD study rooms, invite members, upload/list PDFs, fetch agent transcript history, health. |
| **Socket.IO** | Same host as HTTP; JWT on connect. Join/leave ephemeral **media rooms** keyed by **study room UUID**. WebRTC signaling toward **Janus**. Start/stop **AI agent**, stream **PCM16 16 kHz** mic audio, receive **agent-bridge-event** (STT, TTS, state). |
| **Persistence** | Study rooms, users, materials, embeddings (**pgvector**), agent interaction log live in **Postgres**. Live call participant lists are **in-memory + Redis TTL** (not the same as “session” rows). |

**Critical rule:** the study room’s **`id` (UUID)** from `POST /study-rooms` or `GET /study-rooms` is the **`roomId`** for every Socket.IO message and for Janus room correlation on the server.

---

## Prerequisites and environment

- Backend listens on **`PORT`** (default **3000**).
- For full functionality you typically run **Docker Compose** (see repo [README](../README.md)): Postgres (**pgvector**), **Redis**, **Janus**, optional **coturn**.
- PDF ingestion and RAG require **`OPENAI_API_KEY`** on the server; otherwise material upload returns **400**.
- Client must reach **Janus HTTP/WebSocket** and **TURN/STUN** URLs your app uses for WebRTC (often separate from the API host).

---

## Base URL, CORS, and HTTP conventions

| Topic | Detail |
|--------|--------|
| **HTTP base** | `http://<host>:<PORT>` — no global path prefix (e.g. `/api/v1`). |
| **WebSocket** | Socket.IO default path **`/socket.io/`** on the **same origin** as the API (unless you reconfigure the server). |
| **CORS** | `CORS_ORIGIN` env (default `*` in dev). Production should list real web origins. |
| **JSON bodies** | `Content-Type: application/json`. |
| **Validation** | **class-validator**: unknown properties rejected; invalid types/ranges → **400**. |
| **UUID path params** | `:id`, `:studyRoomId`, `:userId` where noted use **`ParseUUIDPipe`** — invalid UUID strings → **400** before your handler runs. |
| **Timestamps** | Entity `createdAt` / `joinedAt` (DB) are ISO 8601 strings in JSON when serialized by Nest/TypeORM. Socket **`RoomState.createdAt`** and **`Participant.joinedAt`** are **Unix ms** numbers. |

---

## Authentication (JWT)

### Claims and lifetime

- Issued only by **`POST /auth/register`** and **`POST /auth/login`**.
- Payload includes **`sub`** (user UUID) and **`username`** (lowercased).
- Signed with server **`JWT_SECRET`**; default sign options include **7 days** expiry (server config).

### REST

Every protected route:

```http
Authorization: Bearer <accessToken>
```

Missing or invalid token → **401** (`UnauthorizedException`).

### Socket.IO

The **`SocketAuthGuard`** runs on **all** gateway handlers. Provide the same JWT when connecting:

```ts
import { io, Socket } from 'socket.io-client';

const socket: Socket = io(API_ORIGIN, {
  auth: { token: accessToken },
});

// Alternative (also supported by the server):
// extraHeaders: { Authorization: `Bearer ${accessToken}` }
```

After a successful handshake, the server attaches **`client.data.userId`** and **`client.data.username`**. These drive **study-room membership checks** for humans (`join-room`, `start-agent`, `stop-agent`) and **`join-room`** forces **`participantId = userId`** for `type: 'human'`.

### Token refresh

There is **no refresh-token endpoint** in this API. When the JWT expires, the user must **log in again** (or you add a refresh flow server-side later).

---

## End-to-end workflows

### A. Study room lifecycle (HTTP only)

```mermaid
flowchart LR
  subgraph auth [Auth]
    R[POST /auth/register or login]
  end
  subgraph rooms [Study rooms]
    C[POST /study-rooms]
    L[GET /study-rooms]
    D[GET /study-rooms/:id]
    I[POST .../invite]
    X[DELETE .../members/:userId]
  end
  subgraph assets [Content]
    M[POST/GET .../materials]
    H[GET .../interactions]
    V[GET .../live-session]
  end
  R --> C --> L
  C --> D
  D --> I
  D --> M
  D --> H
  D --> V
```

1. Register or login → store **`accessToken`** and **`user.id`** (equals JWT `sub`).
2. Create room → save **`studyRoom.id`**.
3. List rooms / open detail / invite / remove members as needed.
4. Upload PDFs (optional) → wait for success before telling users “materials are searchable” by the agent.
5. Poll **`GET /study-rooms/:id/live-session`** for lobby UI (“live” badge, participant count).

### B. Join live session + WebRTC + AI (Socket + Janus)

```mermaid
sequenceDiagram
  participant App as Client app
  participant API as REST
  participant WS as Socket.IO
  participant Janus as Janus

  App->>API: GET /study-rooms/:id/live-session (optional)
  App->>WS: connect JWT
  App->>WS: join-room
  WS-->>App: ack room + feedId
  loop Signaling
    App->>WS: webrtc-offer / answer / ice-candidate
    WS->>Janus: publisher path via server
  end
  App->>WS: start-agent
  WS-->>App: ack bot participant
  loop Voice
    App->>WS: agent-audio-chunk
    WS-->>App: ack received
    WS-->>App: agent-bridge-event
  end
  App->>WS: stop-agent
  App->>WS: leave-room
```

**Order matters for voice:**

1. **`join-room`** (human, study room UUID as `roomId`).
2. Complete **Janus publisher** setup using **`webrtc-offer`** / **`ice-candidate`** with `role: 'publisher'` as required by your client template.
3. **`start-agent`** for that `roomId`.
4. Only then **`agent-audio-chunk`**; otherwise you get ack errors (see [Socket errors](#client-to-server-events-with-acknowledgments)).

### C. Disconnect cleanup

If the socket drops **after** a successful **`join-room`**, the server runs **`handleDisconnect`**: removes the participant from the ephemeral room and Janus, and emits **`participant-left`** + **`room-updated`** to the room. The client should still **`leave-room`** when closing intentionally to keep state aligned.

---

## REST API — full specification

### Summary table

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `GET` | `/health` | No | Dependency status |
| `POST` | `/auth/register` | No | Create user + JWT |
| `POST` | `/auth/login` | No | JWT |
| `POST` | `/study-rooms` | Bearer | Create room + owner membership |
| `GET` | `/study-rooms` | Bearer | List my rooms |
| `GET` | `/study-rooms/:id` | Bearer | Room + members (+ user nested) |
| `GET` | `/study-rooms/:id/live-session` | Bearer | Live WebRTC participant snapshot |
| `POST` | `/study-rooms/:id/invite` | Bearer | Invite by username (owner) |
| `DELETE` | `/study-rooms/:id/members/:userId` | Bearer | Remove member (owner) |
| `GET` | `/study-rooms/:studyRoomId/materials` | Bearer | List PDF materials |
| `POST` | `/study-rooms/:studyRoomId/materials` | Bearer | Upload PDF (multipart) |
| `GET` | `/study-rooms/:studyRoomId/interactions` | Bearer | Paginated transcript log |

---

### `GET /health`

**Auth:** none.

**200** body:

```json
{
  "status": "ok",
  "dependencies": {
    "redis": true,
    "janus": true,
    "janusWs": true,
    "ai": true,
    "aiProviders": {
      "deepgram": true,
      "openai": true,
      "elevenlabs": true,
      "activeSessions": 0,
      "deepgramSessions": 0,
      "queueDrops": 0,
      "metrics": {}
    }
  }
}
```

- **`status`**: `"ok"` only if **redis**, **janus**, and **janusWs** are all truthy; otherwise **`"degraded"`**.
- **`dependencies.ai`**: `true` only if **every** value in **`aiProviders`** is truthy (note: numeric fields such as **`activeSessions`** use normal truthiness — **0** is falsable for that check).

Use **`aiProviders`** subfields for detailed UI (which AI vendor is configured).

---

### `POST /auth/register`

**Body:**

| Field | Type | Constraints |
|--------|------|-------------|
| `username` | string | Length **2–64** |
| `pin` | string | Exactly **4 digits** (`/^\d{4}$/`) |

**Success (200):**

```json
{
  "accessToken": "<jwt>",
  "user": {
    "id": "<uuid>",
    "username": "<lowercased>"
  }
}
```

**409** — Username already taken.

**400** — Validation (PIN format, username length).

---

### `POST /auth/login`

Same body and success shape as register.

**401** — Wrong username or PIN (generic “Invalid credentials”).

Usernames are stored **lowercased**; login matches **case-insensitively** on the normalized username.

---

### `POST /study-rooms`

**Body:**

| Field | Type | Constraints |
|--------|------|-------------|
| `name` | string | Length **1–256** |

**Success (200):** `StudyRoom` JSON, e.g.:

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Exam prep",
  "ownerId": "<user-uuid>",
  "createdAt": "2025-01-01T12:00:00.000Z"
}
```

Server also creates a **`study_room_members`** row with **`role`: `"owner"`**.

---

### `GET /study-rooms`

**Success (200):** array of **`StudyRoom`** entities the user belongs to (via membership). Empty array if none.

Ordering is as returned by the server (not guaranteed stable unless documented later).

---

### `GET /study-rooms/:id`

**`:id`** — UUID.

**Success (200):** room plus **`members`** array. Each member includes nested **`user`** (full `User` entity from TypeORM). **Treat only `user.id` and `user.username` as stable UI fields**; do not display or store other columns.

**403** — Authenticated user is not a member.

**404** — No row with that id.

---

### `GET /study-rooms/:id/live-session`

**Purpose:** Read **ephemeral** WebRTC room state from **`RoomsService`** (memory + Redis snapshot). This is **not** stored as a separate “session” table.

**403** — Not a study-room member.

**200:**

```json
{
  "active": true,
  "participantCount": 2,
  "participants": [
    {
      "id": "<participantId>",
      "displayName": "Alice",
      "type": "human"
    }
  ]
}
```

- **`active`**: `participants.length > 0`.
- **`type`**: `"human"` or `"bot"`.

**Polling:** use a sensible interval (e.g. 5–15 s) or refresh on navigation; avoid tight loops.

---

### `POST /study-rooms/:id/invite`

**Body:**

| Field | Type | Constraints |
|--------|------|-------------|
| `username` | string | Length **2–64** (target user’s login name) |

**Success (200):** `StudyRoomMember` with **`user`** relation loaded. If that user was **already** a member, the server returns the **existing** membership (idempotent).

**403** — Caller is not **owner**, or target is self.

**404** — Study room not found, or no user with that **username**.

---

### `DELETE /study-rooms/:id/members/:userId`

**`:userId`** — UUID of the user to remove.

**403** — Not owner, or attempting to remove the **owner**.

**404** — Study room not found.

**200** — empty body.

---

### `GET /study-rooms/:studyRoomId/materials`

**403** — Not a member.

**200:** array of materials, e.g.:

```json
[
  {
    "id": "<uuid>",
    "studyRoomId": "<uuid>",
    "uploadedByUserId": "<uuid>",
    "filename": "slides.pdf",
    "mimeType": "application/pdf",
    "createdAt": "2025-01-01T12:00:00.000Z"
  }
]
```

Sorted by **`createdAt` DESC** (newest first).

---

### `POST /study-rooms/:studyRoomId/materials`

**Content-Type:** `multipart/form-data`  
**Field name:** **`file`** (single file)  
**Max size:** **25 MB**  
**Allowed:** MIME **`application/pdf`** **or** filename case-insensitively ending in **`.pdf`**

**Success (200):** created **`Material`** row (same shape as list items).

**400** — No file, wrong type, **no extractable text**, or **OpenAI API key not configured** on server.

**403** — Not a member.

**Processing (server-side):** PDF text extraction → text chunking → **OpenAI embeddings** (default model from env, e.g. `text-embedding-3-small`) → vectors stored in **pgvector**, scoped by material/study room for **RAG** in the agent pipeline.

---

### `GET /study-rooms/:studyRoomId/interactions`

**Query:**

| Param | Default | Server behavior |
|--------|---------|------------------|
| `limit` | `50` | Clamped to **1–200** |
| `offset` | `0` | Negative values clamped to **0** |

**403** — Not a member.

**200:** JSON array, **`createdAt` descending** (newest first). Example item:

```json
{
  "id": "<uuid>",
  "studyRoomId": "<uuid>",
  "userId": null,
  "role": "user",
  "content": "transcript or reply text",
  "createdAt": "2025-01-01T12:00:00.000Z"
}
```

- **`role`**: `"user"` | `"assistant"`.
- **`userId`**: often **`null`** for voice-driven turns; reserved for future per-speaker attribution.

**Pagination:** classic offset pagination; for “load more”, increase **`offset`** by the number of items you already have.

---

## Socket.IO — full specification

### Gateway behavior

- **Namespace:** default `/`.
- **CORS:** gateway uses `{ origin: '*' }` (align with server HTTP CORS in production).
- **Guards:** **`SocketAuthGuard`** on the whole gateway — unauthenticated connections cannot invoke handlers.
- **Validation:** **`ValidationPipe`** (`transform`, `whitelist`) on incoming payloads — invalid payloads typically **close** or error per client library; treat as **400-equivalent**.
- **Scaling:** Server may use **Redis** Socket.IO adapter; clients connect to **one** API URL as usual.

### Acknowledgment contract

Handlers that return **`ackOk` / `ackError`** use:

```ts
interface SocketAck<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
```

Always check **`ok`** before reading **`data`**.

```ts
socket.emit('join-room', payload, (ack: SocketAck) => {
  if (!ack?.ok) {
    console.error(ack.error);
    return;
  }
  useJoinResult(ack.data);
});
```

---

### Client → server events (with acknowledgments)

#### `join-room`

| Field | Type | Required | Notes |
|--------|------|----------|--------|
| `roomId` | string | Yes | Study room **UUID** |
| `name` | string | Yes* | Display name; for humans, if blank after trim, server uses **socket username** or `"User"` |
| `participantId` | string | No | **Ignored** when `type` is **`human`**; server sets **`userId`** from JWT |
| `type` | `"human"` \| `"bot"` | No | Default **`human`** |

\* **`name`** is required by DTO; send a non-empty display name for clarity.

**Human branch:** requires **`client.data.userId`** and **`studyRoomsService.isMember(roomId, userId)`**.

**Success `data`:**

```json
{
  "room": { "roomId": "...", "createdAt": 1730000000000, "participants": [ ... ] },
  "feedId": 123456789
}
```

**Error strings (`ok: false`):**

| `error` | Cause |
|---------|--------|
| `Rate limit exceeded` | Too many join attempts per socket |
| `Not authenticated` | Missing user on socket (should not happen if JWT valid) |
| `Not a member of this study room` | User not in study room |
| `participantId required for non-human joins` | `type !== 'human'` but no `participantId` |

**Side effects:** Socket joins Socket.IO room **`roomId`**; server registers Janus publisher via **`joinPublisher`**. Others receive **`participant-joined`** and **`room-updated`**.

---

#### `leave-room`

| Field | Type | Required |
|--------|------|----------|
| `roomId` | string | Yes |
| `participantId` | string | Yes |

For **humans**, **`participantId`** must be the **JWT user id** (same as **`user.id`** from login).

**Success `data`:** updated **`RoomState`**.

**Broadcasts:** **`participant-left`** (payload is the **full leave body**), **`room-updated`**.

---

#### `webrtc-offer`

| Field | Type | Required |
|--------|------|----------|
| `roomId` | string | Yes |
| `fromParticipantId` | string | Yes |
| `sdp` | string | Yes |
| `role` | `"publisher"` \| `"subscriber"` | Yes |

- **`publisher`:** server calls Janus **`publishOffer`**, then emits **`janus-event`** to the room with **`type: 'publisher-configured'`** and **`jsep`**. Ack **`{ configured: true, jsep }`**.
- **`subscriber`:** payload forwarded with **`client.to(roomId).emit('webrtc-offer', body)`**. Ack **`{ forwarded: true, role }`**.

---

#### `webrtc-answer`

Same field shape as offer (`sdp`, `role`, etc.).

Forwarded to room: **`webrtc-answer`**. Ack **`{ forwarded: true, role }`**.

---

#### `ice-candidate`

| Field | Type | Required |
|--------|------|----------|
| `roomId` | string | Yes |
| `fromParticipantId` | string | Yes |
| `candidate` | string | Yes |
| `role` | `"publisher"` \| `"subscriber"` | Yes |

- **`publisher`:** sent to Janus **`trickle`**. Ack **`{ forwarded: false, trickledToJanus: true }`**.
- **`subscriber`:** forwarded to peers. Ack **`{ forwarded: true, role }`**.

---

#### `start-agent`

| Field | Type | Required |
|--------|------|----------|
| `roomId` | string | Yes |
| `name` | string | No | Bot display name; default **`AI Assistant`** |

**Membership:** if **`client.data.userId`** is set, user must be a study-room member; else **`Not a member of this study room`**.

**Idempotency:** If an agent is already considered running for that room, ack is **`{ duplicate: true, agentId: "<existing or null>" }`** (still **`ok: true`**).

**Success (new agent) `data`:** bot participant object, e.g. **`id`** like **`bot-<uuid>`**, **`type`: `"bot"`**, **`feedId`**, **`handleId`**, **`name`**, **`roomId`**, **`joinedAt`**.

**Errors (`ok: false`):**

| `error` | Cause |
|---------|--------|
| `Not a member of this study room` | Membership check failed |
| `Room not found` | Ephemeral room state missing (rare if join-room ran first) |
| *(message from server)* | Agent startup failure (Janus/AI/etc.); idempotency key cleared so client **may retry** |

**Broadcast:** **`participant-joined`** with bot payload.

---

#### `stop-agent`

**Body:** `{ "roomId": "<uuid>" }`

Same membership rule as **`start-agent`** when **`userId`** present.

**Success `data`:** `{ "stopped": true }`

Clears start-agent idempotency for that room so a **new** agent can be started immediately.

---

#### `agent-audio-chunk`

| Field | Type | Required | Notes |
|--------|------|----------|--------|
| `roomId` | string | Yes | Must equal socket’s joined **`client.data.roomId`** |
| `encoding` | `"pcm16"` | Yes | Only allowed value |
| `sampleRate` | number | Yes | Must be **`16000`** (validated) |
| `dataBase64` | string | Yes | Base64; max length **1_500_000**; must match base64 pattern |
| `sequence` | number | No | Integer; echoed into internal bridge payload |

**Success `data`:** `{ "received": true }`

**Error acks (`ok: false`):**

| `error` | Cause |
|---------|--------|
| `Audio rate limit exceeded` | Too many chunks per socket (~**55/s**) |
| `Join a room before sending audio` | No **`participantId`** on socket |
| `Room mismatch` | **`body.roomId`** ≠ socket’s stored room |
| `Not a participant in this room` | Participant list doesn’t include this id |
| `No active agent in room` | **`start-agent`** not running for this room |

**Internal:** Forwards **`audio_chunk_in`** on the agent audio bridge (not the same as the broadcast list below for clients — clients still receive downstream **`agent-bridge-event`** from STT/TTS).

---

### Server → client events (broadcasts)

Subscribers: sockets that **joined** the Socket.IO room named **`roomId`** (after **`join-room`**).

| Event | When | Payload |
|--------|------|---------|
| **`participant-joined`** | After human **`join-room`** or bot **`start-agent`** | Human: `{ participantId, roomId, name, type, feedId }`. Bot: full **participant** object from agent service (includes **`id`**, **`type`**, **`feedId`**, etc.). |
| **`participant-left`** | **`leave-room`**, **`handleDisconnect`**, or similar | Object with at least **`roomId`**, **`participantId`** (disconnect path uses compact object; leave path sends full **LeaveRoomDto**). |
| **`room-updated`** | Room membership changes | **`RoomState`** (see [Data shapes](#data-shapes-reference)). |
| **`webrtc-offer`** / **`webrtc-answer`** / **`ice-candidate`** | Subscriber/publisher forwarding | Same shape as client sent (echo). |
| **`janus-event`** | Publisher offer handled | e.g. `{ type: 'publisher-configured', participantId, jsep }` |
| **`agent-bridge-event`** | AI pipeline | **`BridgeEnvelope`** (below). |

#### `agent-bridge-event` envelope

```ts
interface BridgeEnvelope {
  roomId: string;
  agentId: string;
  type:
    | 'audio_chunk_in'
    | 'vad_event'
    | 'transcript_partial'
    | 'transcript_final'
    | 'tts_chunk_out'
    | 'tts_audio_complete'
    | 'agent_state';
  payload: Record<string, unknown>; // shape depends on type
  timestamp: number;
  turnId?: string;
  sequence?: number;
  isFinal?: boolean;
}
```

**Typical `payload` shapes:**

| `type` | `payload` (informative) |
|--------|-------------------------|
| `transcript_partial` | `{ text: string }` |
| `transcript_final` | `{ text: string }` |
| `tts_chunk_out` | `{ dataBase64: string, encoding: 'pcm16', sampleRate: 16000 }` |
| `tts_audio_complete` | `{ dataBase64: string, encoding: 'wav', sampleRate: 16000 }` |
| `agent_state` | e.g. `{ state: 'turn_complete' }` |

Subscribe with:

```ts
socket.on('agent-bridge-event', (envelope: BridgeEnvelope) => {
  if (envelope.roomId !== currentStudyRoomId) return;
  // handle envelope.type
});
```

---

## Data shapes reference

### `RoomState` (Socket / ack)

```ts
interface RoomState {
  roomId: string;
  createdAt: number; // Unix ms
  participants: Participant[];
}
```

### `Participant`

```ts
type ParticipantType = 'human' | 'bot';

interface Participant {
  id: string;
  socketId?: string;
  roomId: string;
  name: string;
  type: ParticipantType;
  joinedAt: number; // Unix ms
  feedId?: number;   // Janus subscriber attachment
  handleId?: number; // Janus handle
}
```

Note: **`join-room`** ack **`room`** may list participants **without** every optional field normalized the same way as **`participant-joined`**; use events to reconcile UI.

### `StudyRoomMember` (HTTP)

Includes **`role`**: **`"owner"`** | **`"member"`**, **`studyRoomId`**, **`userId`**, **`joinedAt`**, and nested **`user`**.

---

## Limits, rate limiting, and idempotency

| Mechanism | Detail |
|-----------|--------|
| **Join rate limit** | Per socket id; failure: **`Rate limit exceeded`**. |
| **Audio chunk rate limit** | ~**55** chunks per second per socket. |
| **Agent start idempotency** | One logical start per **`roomId`** until **`stop-agent`** or failed start clears the key; duplicate **`start-agent`** returns **`duplicate: true`**. |
| **PDF upload** | **25 MB**; server extracts text and may take time — use upload progress UI and handle **400** for empty/bad PDFs. |
| **Interaction page size** | **`limit`** clamped **[1, 200]**. |

---

## Errors and troubleshooting

### HTTP status quick reference

| Status | Meaning |
|--------|---------|
| **400** | Validation, bad multipart, empty PDF, missing OpenAI for embeddings |
| **401** | Missing/invalid Bearer JWT |
| **403** | Not a member; not owner; forbidden action |
| **404** | Room or user not found |
| **409** | Username taken |

### Common integration mistakes

| Symptom | Likely cause |
|---------|----------------|
| Socket connects then immediately fails handlers | JWT missing/invalid; clock skew; wrong **`JWT_SECRET`** env between environments |
| `join-room` “Not a member” | User not invited to study room; wrong **`roomId`** UUID |
| `agent-audio-chunk` “Room mismatch” | **`roomId`** in payload ≠ room joined on this socket |
| “No active agent” | **`start-agent`** not called or failed; **`stop-agent`** ran |
| `start-agent` error string | Check server logs; Janus/Redis/OpenAI/Deepgram/ElevenLabs config |
| PDF upload 400 “OpenAI…” | Set **`OPENAI_API_KEY`** on backend |
| WebRTC works but no remote bot audio | **`BOT_AUDIO_IN_JANUS`**, TURN/STUN, Janus ports — see [README](../README.md) |

---

## Security notes

- **HTTPS + WSS** in production; never send JWTs in query strings on untrusted networks.
- **PIN** is short; this API is not suited for high-assurance auth without additional hardening (2FA, lockout, etc.).
- **Do not log** full JWTs or PINs on the client.
- Treat member **`user`** objects from **`GET /study-rooms/:id`** as sensitive; **display only what you need** (e.g. `id`, `username`).

---

## Checklist

- [ ] Persist **`accessToken`** and **`user.id`** securely after login/register.
- [ ] Send **`Authorization: Bearer`** on all REST routes except **`/health`**, **`/auth/*`**.
- [ ] Pass JWT on Socket.IO connect (`auth.token` or header).
- [ ] Use **study room UUID** consistently: REST paths, **`join-room.roomId`**, **`start-agent.roomId`**, **`agent-audio-chunk.roomId`**.
- [ ] After login, use **`user.id`** as **`leave-room.participantId`** and expect the same as **`join-room`** implicit id for humans.
- [ ] Implement **`join-room` → Janus publisher → `start-agent` → `agent-audio-chunk`** order.
- [ ] Listen for **`agent-bridge-event`** for transcripts and TTS.
- [ ] Poll **`live-session`** for lobby state if needed.
- [ ] Upload PDFs with field **`file`**, `multipart/form-data`, max **25 MB**.
- [ ] Handle **`start-agent`** duplicate ack for reconnect flows.
- [ ] On socket drop, expect server-side **`participant-left`**; still send **`leave-room`** when exiting cleanly.

---

For Docker services, ports, and Janus/TURN setup, see the repository **[README](../README.md)**.
