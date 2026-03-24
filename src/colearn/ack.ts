import type { Socket } from "socket.io-client";

export interface SocketAck<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export class SignalingError extends Error {
  constructor(
    message: string,
    public readonly raw?: unknown,
  ) {
    super(message);
    this.name = "SignalingError";
  }
}

function isSocketAck(value: unknown): value is SocketAck {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof (value as SocketAck).ok === "boolean"
  );
}

const DEFAULT_ACK_MS = 25_000;

/**
 * Typed `emitWithAck` for Nest gateways that return `{ ok, data?, error? }`.
 */
export async function emitAck<T>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs: number = DEFAULT_ACK_MS,
): Promise<T> {
  const raw = await socket.timeout(timeoutMs).emitWithAck(event, payload);

  if (!isSocketAck(raw)) {
    throw new SignalingError("Invalid ack payload from server", raw);
  }

  if (!raw.ok) {
    throw new SignalingError(raw.error ?? "Unknown error", raw);
  }

  return raw.data as T;
}
