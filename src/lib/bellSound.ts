// Loud brass counter-bell synthesizer using Web Audio API (no external audio files needed).
// Unlocked on first user gesture so staff phones and laptops reliably ring on live orders/calls.

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {
      // Autoplay blocked until next user gesture
    });
  }
  return sharedCtx;
}

export function unlockBellAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // ignore
    });
  }
}

function strikeBrassBell(
  ctx: AudioContext,
  destination: AudioNode,
  startTime: number,
  baseFreq: number,
  volume: number
): void {
  // Metallic inharmonic bell partials tuned to sound like a loud tea-house counter bell
  const partials: Array<{ ratio: number; gain: number; decay: number; type: OscillatorType }> = [
    { ratio: 1.0, gain: 0.95, decay: 1.35, type: 'sine' },
    { ratio: 2.0, gain: 0.55, decay: 0.95, type: 'sine' },
    { ratio: 2.756, gain: 0.42, decay: 0.65, type: 'triangle' },
    { ratio: 4.07, gain: 0.28, decay: 0.45, type: 'sine' },
    { ratio: 5.4, gain: 0.18, decay: 0.3, type: 'sine' },
  ];

  for (const p of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(baseFreq * p.ratio, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume * p.gain, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + p.decay);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(startTime);
    osc.stop(startTime + p.decay + 0.05);
  }

  // Sharp metallic clapper hit at the front so it cuts through café noise
  const clapperOsc = ctx.createOscillator();
  const clapperGain = ctx.createGain();
  clapperOsc.type = 'square';
  clapperOsc.frequency.setValueAtTime(baseFreq * 3.1, startTime);
  clapperOsc.frequency.exponentialRampToValueAtTime(baseFreq * 1.4, startTime + 0.035);
  clapperGain.gain.setValueAtTime(volume * 0.45, startTime);
  clapperGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);
  clapperOsc.connect(clapperGain);
  clapperGain.connect(destination);
  clapperOsc.start(startTime);
  clapperOsc.stop(startTime + 0.06);
}

/**
 * Plays a loud double-strike service bell ("DING! DING!").
 * Uses a compressor so the bell sounds loud and full on mobile/laptop speakers without clipping.
 */
export function playLoudBell(kind: 'order' | 'request' | 'test' = 'order'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.002, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.95, ctx.currentTime);
    compressor.connect(master);
    master.connect(ctx.destination);

    const now = ctx.currentTime + 0.01;
    if (kind === 'request') {
      // Urgent triple brass bell for waiter call / bill request
      strikeBrassBell(ctx, compressor, now, 1174.66, 0.72); // D6
      strikeBrassBell(ctx, compressor, now + 0.24, 1396.91, 0.72); // F6
      strikeBrassBell(ctx, compressor, now + 0.48, 1567.98, 0.78); // G6
    } else {
      // Classic loud double counter bell for new orders & test ring
      strikeBrassBell(ctx, compressor, now, 1046.5, 0.75); // C6
      strikeBrassBell(ctx, compressor, now + 0.28, 1318.51, 0.8); // E6
    }
  } catch {
    // Ignore autoplay or audio hardware errors
  }
}
