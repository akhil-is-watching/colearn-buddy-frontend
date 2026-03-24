import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { emitAck, SignalingError } from "../ack";
import { floatToPcm16, MIN_CHUNK_INTERVAL_MS, pcm16ToBase64, resampleFloat32Mono } from "../audio/pcm";
import { OUTBOUND_EVENTS, type AgentAudioChunkBody } from "../types";

export interface UseAgentAudioArgs {
  socket: Socket | null;
  roomId: string | null;
  enabled: boolean;
  /** Server requires an active agent before accepting chunks. */
  agentReady: boolean;
  /** Suppress outbound audio while the agent is speaking (prevents echo / feedback). */
  mutedWhileAgentSpeaks?: boolean;
}

export interface UseAgentAudioResult {
  capturing: boolean;
  error: string | null;
  clearError: () => void;
}

export function useAgentAudio(args: UseAgentAudioArgs): UseAgentAudioResult {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const argsRef = useRef(args);
  argsRef.current = args;
  const lastSendRef = useRef(0);
  const seqRef = useRef(0);

  useEffect(() => {
    const { enabled, socket, roomId, agentReady } = argsRef.current;
    if (!enabled || !socket || !roomId || !agentReady) {
      setCapturing(false);
      return;
    }

    let cancelled = false;
    let scriptProcessor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let gainNode: GainNode | null = null;
    let audioContext: AudioContext | null = null;
    let mediaStream: MediaStream | null = null;

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            channelCount: 1,
          },
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        mediaStream = stream;

        const ctx = new AudioContext();
        audioContext = ctx;
        sourceNode = ctx.createMediaStreamSource(stream);

        const bufferSize = 2048;
        const proc = ctx.createScriptProcessor(bufferSize, 1, 1);
        scriptProcessor = proc;

        const gain = ctx.createGain();
        gain.gain.value = 0;
        gainNode = gain;

        sourceNode.connect(proc);
        proc.connect(gain);
        gain.connect(ctx.destination);

        proc.onaudioprocess = e => {
          const a = argsRef.current;
          if (!a.enabled || !a.socket?.connected || !a.roomId || !a.agentReady) return;
          if (a.mutedWhileAgentSpeaks) return;

          const now = performance.now();
          if (now - lastSendRef.current < MIN_CHUNK_INTERVAL_MS) return;

          const input = e.inputBuffer.getChannelData(0);
          const f32 = resampleFloat32Mono(input, ctx.sampleRate, 16_000);
          const pcm = floatToPcm16(f32);
          if (pcm.length === 0) return;

          lastSendRef.current = now;
          const dataBase64 = pcm16ToBase64(pcm);
          const sequence = seqRef.current++;

          void emitAck(a.socket, OUTBOUND_EVENTS.agentAudioChunk, {
            roomId: a.roomId,
            encoding: "pcm16",
            sampleRate: 16_000,
            dataBase64,
            sequence,
          } satisfies AgentAudioChunkBody).catch(err => {
            if (err instanceof SignalingError) {
              setError(err.message);
            }
          });
        };

        if (!cancelled) setCapturing(true);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setCapturing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      setCapturing(false);
      lastSendRef.current = 0;
      scriptProcessor?.disconnect();
      sourceNode?.disconnect();
      gainNode?.disconnect();
      void audioContext?.close();
      mediaStream?.getTracks().forEach(t => t.stop());
    };
  }, [args.enabled, args.socket, args.roomId, args.agentReady]);

  return {
    capturing,
    error,
    clearError: () => setError(null),
  };
}
