import { io, type ManagerOptions, type Socket, type SocketOptions } from "socket.io-client";

export interface CreateSignalingSocketOptions {
  apiOrigin: string;
  token: string;
  /** Override Socket.IO client options (reconnection is on by default). */
  socketOptions?: Partial<ManagerOptions & SocketOptions>;
}

/**
 * Socket.IO client configured for Colearn Buddy Nest gateway:
 * - JWT via `handshake.auth.token` and `Authorization: Bearer …`
 * - Reconnection enabled with conservative backoff
 */
export function createSignalingSocket(options: CreateSignalingSocketOptions): Socket {
  const { apiOrigin, token, socketOptions } = options;

  return io(apiOrigin, {
    autoConnect: false,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    auth: { token },
    extraHeaders: {
      Authorization: `Bearer ${token}`,
    },
    ...socketOptions,
  });
}
