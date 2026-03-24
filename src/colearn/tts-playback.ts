/**
 * Plays one complete TTS turn at a time.
 * Receives the full WAV (base64) emitted by tts_audio_complete and decodes
 * it with the browser's native AudioContext.decodeAudioData() — zero manual
 * resampling, zero chunk stitching, zero screeching.
 */
export class TtsAudioPlayer {
  private ctx: AudioContext | null = null;

  private getCtx(): AudioContext {
    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext();
    }
    return this.ctx;
  }

  async playWavBase64(base64: string, onended?: () => void): Promise<void> {
    const ctx = this.getCtx();
    if (ctx.state === "suspended") await ctx.resume();

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const audioBuffer = await ctx.decodeAudioData(bytes.buffer);
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);
    if (onended) src.onended = onended;
    src.start();
  }

  stop(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
