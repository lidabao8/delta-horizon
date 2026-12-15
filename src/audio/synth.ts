import type { SoundId } from './eventSounds';

/**
 * The one-shot sounds, synthesized from oscillators and filtered noise. Each
 * function builds a short-lived graph that ends itself.
 */

/** One second of white noise, looped or sliced by every noisy sound. */
export function makeNoiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

interface Kit {
  readonly ctx: AudioContext;
  readonly noise: AudioBuffer;
  readonly out: AudioNode;
}

/** An envelope: silence, a quick rise to `peak`, then an exponential fall over `decayS`. */
function envelope(kit: Kit, at: number, peak: number, attackS: number, decayS: number): GainNode {
  const gain = kit.ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attackS);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attackS + decayS);
  gain.connect(kit.out);
  return gain;
}

function noiseBurst(kit: Kit, at: number, durationS: number, filter: BiquadFilterNode, into: AudioNode): void {
  const source = kit.ctx.createBufferSource();
  source.buffer = kit.noise;
  source.connect(filter);
  filter.connect(into);
  // Start somewhere random in the buffer so repeated sounds are not identical.
  source.start(at, Math.random() * Math.max(0, kit.noise.duration - durationS - 0.05));
  source.stop(at + durationS + 0.05);
}

function filter(kit: Kit, type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode {
  const node = kit.ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = hz;
  node.Q.value = q;
  return node;
}

/** A sine that slides from one pitch to another: thumps and thuds. */
function sweep(kit: Kit, at: number, fromHz: number, toHz: number, durationS: number, into: AudioNode, type: OscillatorType = 'sine'): void {
  const osc = kit.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(fromHz, at);
  osc.frequency.exponentialRampToValueAtTime(toHz, at + durationS);
  osc.connect(into);
  osc.start(at);
  osc.stop(at + durationS + 0.05);
}

function beep(kit: Kit, at: number, hz: number, durationS: number, peak: number, type: OscillatorType): void {
  const gain = kit.ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.01);
  gain.gain.setValueAtTime(peak, at + durationS - 0.02);
  gain.gain.linearRampToValueAtTime(0, at + durationS);
  const soften = filter(kit, 'lowpass', 2400);
  gain.connect(soften);
  soften.connect(kit.out);
  const osc = kit.ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = hz;
  osc.connect(gain);
  osc.start(at);
  osc.stop(at + durationS + 0.02);
}

function bell(kit: Kit, at: number, hz: number, peak: number, decayS: number): void {
  const gain = envelope(kit, at, peak, 0.005, decayS);
  sweep(kit, at, hz, hz, decayS, gain);
  const overtone = envelope(kit, at, peak * 0.3, 0.005, decayS * 0.4);
  sweep(kit, at, hz * 2.76, hz * 2.76, decayS * 0.4, overtone);
}

/** Plays one sound now. `intensity` (0 to 1) scales its loudness. */
export function playSound(kit: Kit, id: SoundId, intensity: number): void {
  const at = kit.ctx.currentTime + 0.01;
  const k = Math.min(1, Math.max(0, intensity));
  switch (id) {
    case 'ignition': {
      const gain = envelope(kit, at, 0.35 * k, 0.08, 0.6);
      noiseBurst(kit, at, 0.7, filter(kit, 'lowpass', 900), gain);
      return;
    }
    case 'stage': {
      // A sharp crack and a low thump as the decoupler fires.
      const crack = envelope(kit, at, 0.5 * k, 0.003, 0.25);
      noiseBurst(kit, at, 0.3, filter(kit, 'bandpass', 1400, 0.9), crack);
      const thump = envelope(kit, at, 0.6 * k, 0.005, 0.35);
      sweep(kit, at, 110, 40, 0.35, thump);
      return;
    }
    case 'parachute': {
      // Fabric rushing out, then the canopy snapping open.
      const whoosh = envelope(kit, at, 0.3 * k, 0.25, 0.6);
      const band = filter(kit, 'bandpass', 400, 1.2);
      band.frequency.setValueAtTime(400, at);
      band.frequency.exponentialRampToValueAtTime(1800, at + 0.7);
      noiseBurst(kit, at, 0.9, band, whoosh);
      const pop = envelope(kit, at + 0.75, 0.45 * k, 0.003, 0.12);
      noiseBurst(kit, at + 0.75, 0.15, filter(kit, 'lowpass', 1200), pop);
      return;
    }
    case 'crush': {
      // 2026-12-13: a hull giving way under the air: a low metal groan sliding down, a crumpling crackle, a dull thump.
      const groan = envelope(kit, at, 0.4 * k, 0.06, 0.7);
      const groanBand = filter(kit, 'bandpass', 260, 6);
      groanBand.frequency.setValueAtTime(260, at);
      groanBand.frequency.exponentialRampToValueAtTime(90, at + 0.7);
      sweep(kit, at, 140, 55, 0.75, groanBand, 'sawtooth');
      groanBand.connect(groan);
      const crackle = envelope(kit, at + 0.12, 0.5 * k, 0.005, 0.35);
      noiseBurst(kit, at + 0.12, 0.4, filter(kit, 'bandpass', 1400, 0.9), crackle);
      const thump = envelope(kit, at + 0.14, 0.6 * k, 0.005, 0.45);
      sweep(kit, at + 0.14, 90, 30, 0.45, thump);
      return;
    }
    case 'parachuteTorn': {
      const rip = envelope(kit, at, 0.45 * k, 0.01, 0.4);
      noiseBurst(kit, at, 0.45, filter(kit, 'highpass', 1500), rip);
      return;
    }
    case 'inflate': {
      // Pressurized gas hiss settling as the sphere fills, a soft membrane swell, then a taut thump.
      const hiss = envelope(kit, at, 0.28 * k, 0.04, 1.0);
      const hissBand = filter(kit, 'bandpass', 2400, 1.4);
      hissBand.frequency.setValueAtTime(2400, at);
      hissBand.frequency.exponentialRampToValueAtTime(650, at + 0.95);
      noiseBurst(kit, at, 1.05, hissBand, hiss);
      const swell = envelope(kit, at + 0.08, 0.22 * k, 0.35, 0.65);
      const swellBand = filter(kit, 'bandpass', 180, 1.1);
      swellBand.frequency.setValueAtTime(180, at + 0.08);
      swellBand.frequency.exponentialRampToValueAtTime(420, at + 0.95);
      noiseBurst(kit, at + 0.08, 1.0, swellBand, swell);
      const seat = envelope(kit, at + 0.95, 0.35 * k, 0.008, 0.22);
      sweep(kit, at + 0.95, 95, 45, 0.22, seat);
      return;
    }
    case 'touchdown': {
      const thud = envelope(kit, at, 0.7 * k, 0.005, 0.4);
      sweep(kit, at, 80, 32, 0.4, thud);
      const scrape = envelope(kit, at, 0.25 * k, 0.005, 0.25);
      noiseBurst(kit, at, 0.3, filter(kit, 'lowpass', 500), scrape);
      return;
    }
    case 'explosion':
    case 'distantExplosion': {
      const near = id === 'explosion';
      const blast = envelope(kit, at, (near ? 0.9 : 0.4) * k, 0.01, near ? 1.8 : 1.2);
      const low = filter(kit, 'lowpass', near ? 2500 : 700);
      low.frequency.setValueAtTime(near ? 2500 : 700, at);
      low.frequency.exponentialRampToValueAtTime(150, at + 1.5);
      noiseBurst(kit, at, 1.9, low, blast);
      const boom = envelope(kit, at, (near ? 0.8 : 0.35) * k, 0.01, 1.2);
      sweep(kit, at, 70, 22, 1.2, boom);
      return;
    }
    case 'annihilation': {
      // A white crack (bright, short noise), then a deep roll that falls a long way and lasts.
      const crack = envelope(kit, at, 0.9 * k, 0.002, 0.25);
      noiseBurst(kit, at, 0.3, filter(kit, 'highpass', 1800), crack);
      const roll = envelope(kit, at + 0.05, 0.6 * k, 0.05, 3.2);
      const low = filter(kit, 'lowpass', 1200);
      low.frequency.setValueAtTime(1200, at + 0.05);
      low.frequency.exponentialRampToValueAtTime(90, at + 3);
      noiseBurst(kit, at + 0.05, 3.3, low, roll);
      const boom = envelope(kit, at, 0.85 * k, 0.01, 2.6);
      sweep(kit, at, 55, 14, 2.6, boom);
      return;
    }
    case 'warning':
      beep(kit, at, 880, 0.12, 0.18 * k, 'square');
      beep(kit, at + 0.18, 880, 0.12, 0.18 * k, 'square');
      return;
    case 'denied':
      beep(kit, at, 196, 0.16, 0.16 * k, 'square');
      return;
    case 'chime':
      bell(kit, at, 660, 0.22 * k, 1.2);
      bell(kit, at + 0.14, 990, 0.18 * k, 1.4);
      return;
    case 'click':
      beep(kit, at, 1800, 0.03, 0.08 * k, 'sine');
      return;
  }
}
