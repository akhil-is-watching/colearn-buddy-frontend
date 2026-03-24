import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { emitAck } from "../ack";
import {
  INBOUND_EVENTS,
  OUTBOUND_EVENTS,
  type IceCandidateBody,
  type JanusPublisherConfiguredEvent,
  type WebRtcOfferBody,
  type WebRtcOfferPublisherAck,
} from "../types";

export interface UseJanusPublisherWebRtcOptions {
  socket: Socket | null;
  roomId: string | null;
  participantId: string | null;
  mediaStream: MediaStream | null;
  active: boolean;
}

export interface UseJanusPublisherWebRtcResult {
  publisherError: string | null;
  negotiating: boolean;
}

export function useJanusPublisherWebRtc(options: UseJanusPublisherWebRtcOptions): UseJanusPublisherWebRtcResult {
  const [publisherError, setPublisherError] = useState<string | null>(null);
  const [negotiating, setNegotiating] = useState(false);
  const appliedRemoteRef = useRef(false);

  useEffect(() => {
    appliedRemoteRef.current = false;
  }, [options.roomId, options.participantId, options.active, options.mediaStream]);

  useEffect(() => {
    const { socket, roomId, participantId, mediaStream, active } = options;
    if (!socket || !roomId || !participantId || !mediaStream || !active) {
      setNegotiating(false);
      return;
    }

    let cancelled = false;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });

    const applyAnswer = async (jsep: RTCSessionDescriptionInit) => {
      if (!jsep?.sdp || appliedRemoteRef.current) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(jsep));
        appliedRemoteRef.current = true;
      } catch (e) {
        setPublisherError(e instanceof Error ? e.message : String(e));
      }
    };

    const onIce = (ev: RTCPeerConnectionIceEvent) => {
      const c = ev.candidate;
      if (!c?.candidate || !socket.connected) return;
      void emitAck(socket, OUTBOUND_EVENTS.iceCandidate, {
        roomId,
        fromParticipantId: participantId,
        candidate: c.candidate,
        role: "publisher",
      } satisfies IceCandidateBody).catch(() => {
        /* trickle best-effort */
      });
    };
    pc.addEventListener("icecandidate", onIce);

    for (const t of mediaStream.getTracks()) {
      pc.addTrack(t, mediaStream);
    }

    const onJanus = (ev: JanusPublisherConfiguredEvent) => {
      if (ev?.type !== "publisher-configured" || ev.participantId !== participantId) return;
      void applyAnswer(ev.jsep);
    };
    socket.on(INBOUND_EVENTS.janusEvent, onJanus);

    setNegotiating(true);
    setPublisherError(null);

    void (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdp = pc.localDescription?.sdp ?? offer.sdp;
        if (!sdp) throw new Error("Missing local SDP");

        const ack = await emitAck<WebRtcOfferPublisherAck>(socket, OUTBOUND_EVENTS.webrtcOffer, {
          roomId,
          fromParticipantId: participantId,
          sdp,
          role: "publisher",
        } satisfies WebRtcOfferBody);

        if (cancelled) return;
        if (ack.jsep) {
          await applyAnswer(ack.jsep);
        }
      } catch (e) {
        if (!cancelled) {
          setPublisherError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (!cancelled) setNegotiating(false);
      }
    })();

    return () => {
      cancelled = true;
      socket.off(INBOUND_EVENTS.janusEvent, onJanus);
      pc.removeEventListener("icecandidate", onIce);
      pc.close();
      setNegotiating(false);
    };
  }, [options.socket, options.roomId, options.participantId, options.mediaStream, options.active]);

  return { publisherError, negotiating };
}
