import type { SoundCue, SoundId } from './eventSounds';
import { busGains, continuousLevels, SILENT, type ContinuousLevels, type FlightSoundInput, type Volumes } from './mix';
import type { MusicMood } from './music';
import { MusicPlayer } from './musicPlayer';
import { makeNoiseBuffer, playSound } from './synth';

/** What the continuous sounds follow, given every frame. */
export interface AudioFrame {
  /** The flown vessel's readouts, or null when nothing is being flown (menus, builder, tracking, after a crash). */
  readonly flight: FlightSoundInput | null;
  /** The game is paused: flight sounds and music fall silent; interface sounds still play. */
  readonly paused: boolean;
}

/** What the dev handle reports, so the sound can be checked without ears. */
export interface AudioDebug {
  readonly state: AudioContextState | 'not started';
  readonly mood: MusicMood;
  readonly paused: boolean;
  readonly busGains: { master: number; effects: number; music: number };
  readonly targets: ContinuousLevels;
  /** Root-mean-square level of each bus's output over the last ~40 ms. */
  readonly rms: { effects: number; music: number };
  /** The most recent one-shot sounds, newest last, with the audio clock time they started. */
  readonly log: readonly { id: SoundId; intensity: number; atS: number }[];
}

interface Graph {
  readonly ctx: AudioContext;
  readonly noise: AudioBuffer;
  readonly master: GainNode;
  readonly effects: GainNode;
  readonly music: GainNode;
  readonly flightGate: GainNode;
  readonly musicGate: GainNode;
  readonly engineGain: GainNode;
  readonly engineFilter: BiquadFilterNode;
  readonly fusionGain: GainNode;
  readonly fusionSub: OscillatorNode;
  readonly fusionBase: OscillatorNode;
  readonly fusionHarmonic: OscillatorNode;
  readonly windGain: GainNode;
  readonly windFilter: BiquadFilterNode;
  readonly scoopGain: GainNode;
  readonly scoopFilter: BiquadFilterNode;
  readonly effectsMeter: AnalyserNode;
  readonly musicMeter: AnalyserNode;
  readonly player: MusicPlayer;
}

/** How quickly continuous sounds follow their targets (time constants, seconds). */
const ENGINE_FOLLOW_S = 0.05;
const FUSION_FOLLOW_S = 0.08;
const FUSION_PITCH_FOLLOW_S = 0.14;
const FILTER_FOLLOW_S = 0.15;
const WIND_FOLLOW_S = 0.25;
const SCOOP_FOLLOW_S = 0.18;
const GATE_FOLLOW_S = 0.08;
const VOLUME_FOLLOW_S = 0.03;
/** Interface clicks closer together than this play once. */
const CLICK_SPACING_MS = 60;
const LOG_LENGTH = 30;

function loopNoise(ctx: AudioContext, buffer: AudioBuffer, into: AudioNode, offsetS: number): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(into);
  source.start(0, offsetS);
}

function rmsOf(meter: AnalyserNode, scratch: Float32Array<ArrayBuffer>): number {
  meter.getFloatTimeDomainData(scratch);
  let sum = 0;
  for (const sample of scratch) sum += sample * sample;
  return Math.sqrt(sum / scratch.length);
}

/**
 * The game's sound. It holds what it has been told (volumes, mood, pause)
 * from the start, but only makes sound once `unlock` is called from a user
 * input, as browsers require. Nothing in the sim knows about it.
 */
export class AudioEngine {
  private graph: Graph | null = null;
  private volumes: Volumes = { master: 0, effects: 0, music: 0 };
  private mood: MusicMood = 'menu';
  private paused = false;
  private hidden = false;
  private targets: ContinuousLevels = SILENT;
  private lastClickMs = 0;
  private readonly log: { id: SoundId; intensity: number; atS: number }[] = [];
  private readonly scratch = new Float32Array(2048);

  /** Starts the audio context. Call from a user input (a click or a key press); later calls do nothing. */
  unlock(): void {
    if (this.graph) {
      if (this.graph.ctx.state === 'suspended' && !this.hidden) void this.graph.ctx.resume();
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
    } catch {
      return; // No audio in this browser: the game plays silently.
    }
    this.graph = this.build(ctx);
    this.applyVolumes(0);
    this.graph.player.setMood(this.mood);
    if (!this.hidden) void ctx.resume();
    else void ctx.suspend();
  }

  setVolumes(volumes: Volumes): void {
    this.volumes = volumes;
    this.applyVolumes(VOLUME_FOLLOW_S);
  }

  setMood(mood: MusicMood): void {
    this.mood = mood;
    this.graph?.player.setMood(mood);
  }

  /** While the tab is hidden the whole audio context is suspended. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.graph) return;
    if (hidden) void this.graph.ctx.suspend();
    else void this.graph.ctx.resume();
  }

  /** Call every frame. */
  update(frame: AudioFrame): void {
    this.paused = frame.paused;
    this.targets = frame.paused ? SILENT : continuousLevels(frame.flight);
    const graph = this.graph;
    if (!graph || graph.ctx.state !== 'running') return;
    const now = graph.ctx.currentTime;
    const open = frame.paused ? 0 : 1;
    graph.flightGate.gain.setTargetAtTime(open, now, GATE_FOLLOW_S);
    graph.musicGate.gain.setTargetAtTime(open, now, GATE_FOLLOW_S * 4);
    graph.engineGain.gain.setTargetAtTime(this.targets.engineGain, now, ENGINE_FOLLOW_S);
    graph.engineFilter.frequency.setTargetAtTime(this.targets.engineCutoffHz, now, FILTER_FOLLOW_S);
    graph.fusionGain.gain.setTargetAtTime(this.targets.fusionGain, now, FUSION_FOLLOW_S);
    graph.fusionSub.frequency.setTargetAtTime(this.targets.fusionFreqHz * 0.5, now, FUSION_PITCH_FOLLOW_S);
    graph.fusionBase.frequency.setTargetAtTime(this.targets.fusionFreqHz, now, FUSION_PITCH_FOLLOW_S);
    graph.fusionHarmonic.frequency.setTargetAtTime(this.targets.fusionFreqHz * 2 + 1.5, now, FUSION_PITCH_FOLLOW_S);
    graph.windGain.gain.setTargetAtTime(this.targets.windGain, now, WIND_FOLLOW_S);
    graph.windFilter.frequency.setTargetAtTime(this.targets.windCutoffHz, now, FILTER_FOLLOW_S);
    graph.scoopGain.gain.setTargetAtTime(this.targets.scoopGain, now, SCOOP_FOLLOW_S);
    graph.scoopFilter.frequency.setTargetAtTime(this.targets.scoopCutoffHz, now, FILTER_FOLLOW_S);
    graph.player.update(!frame.paused);
  }

  /** Plays one-shot sounds. */
  play(cues: readonly SoundCue[]): void {
    for (const cue of cues) this.playOne(cue.id, cue.intensity);
  }

  /** The interface click, for buttons and sliders. */
  click(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClickMs < CLICK_SPACING_MS) return;
    this.lastClickMs = nowMs;
    this.playOne('click', 1);
  }

  debug(): AudioDebug {
    const graph = this.graph;
    return {
      state: graph ? graph.ctx.state : 'not started',
      mood: this.mood,
      paused: this.paused,
      busGains: busGains(this.volumes),
      targets: this.targets,
      rms: graph
        ? { effects: rmsOf(graph.effectsMeter, this.scratch), music: rmsOf(graph.musicMeter, this.scratch) }
        : { effects: 0, music: 0 },
      log: [...this.log],
    };
  }

  private playOne(id: SoundId, intensity: number): void {
    const graph = this.graph;
    if (!graph || graph.ctx.state !== 'running') return;
    playSound({ ctx: graph.ctx, noise: graph.noise, out: graph.effects }, id, intensity);
    this.log.push({ id, intensity, atS: graph.ctx.currentTime });
    if (this.log.length > LOG_LENGTH) this.log.shift();
  }

  private applyVolumes(followS: number): void {
    const graph = this.graph;
    if (!graph) return;
    const gains = busGains(this.volumes);
    const now = graph.ctx.currentTime;
    const set = (param: AudioParam, value: number): void => {
      if (followS <= 0) param.setValueAtTime(value, now);
      else param.setTargetAtTime(value, now, followS);
    };
    set(graph.master.gain, gains.master);
    set(graph.effects.gain, gains.effects);
    set(graph.music.gain, gains.music);
  }

  /**
   * master ← effects bus ← { one-shots, flight gate ← { engine, fusion, wind, scoop } }
   * master ← music bus ← music gate ← { music, its echo }
   * Each bus passes through a meter on the way to the master.
   */
  private build(ctx: AudioContext): Graph {
    const gain = (value: number, into: AudioNode): GainNode => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(into);
      return node;
    };
    const biquad = (type: BiquadFilterType, hz: number, q: number, into: AudioNode): BiquadFilterNode => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = hz;
      node.Q.value = q;
      node.connect(into);
      return node;
    };
    const meter = (into: AudioNode): AnalyserNode => {
      const node = ctx.createAnalyser();
      node.fftSize = 2048;
      node.connect(into);
      return node;
    };

    const master = gain(0, ctx.destination);
    const effectsMeter = meter(master);
    const musicMeter = meter(master);
    const effects = gain(0, effectsMeter);
    const music = gain(0, musicMeter);
    const flightGate = gain(1, effects);

    // Music runs dry and through a soft echo, for a sense of space.
    const musicGate = gain(1, music);
    const musicIn = gain(1, musicGate);
    const echo = ctx.createDelay(2);
    echo.delayTime.value = 0.43;
    musicIn.connect(echo);
    const echoTone = biquad('lowpass', 1600, 0.5, gain(0.38, echo));
    echo.connect(echoTone);
    echo.connect(gain(0.45, musicGate));

    const noise = makeNoiseBuffer(ctx);

    // Engine: filtered noise for the roar, a low sawtooth for the rumble beneath it.
    const engineGain = gain(0, flightGate);
    const engineFilter = biquad('lowpass', 300, 0.6, engineGain);
    loopNoise(ctx, noise, engineFilter, 0);
    const rumble = ctx.createOscillator();
    rumble.type = 'sawtooth';
    rumble.frequency.value = 38;
    rumble.connect(biquad('lowpass', 140, 0.7, gain(0.5, engineGain)));
    rumble.start();

    // Fusion hum: magnetic confinement coils and plasma resonance through the hull.
    const fusionGain = gain(0, flightGate);
    const fusionTone = biquad('lowpass', 480, 1.2, fusionGain);
    const fusionSub = ctx.createOscillator();
    fusionSub.type = 'sine';
    fusionSub.frequency.value = SILENT.fusionFreqHz * 0.5;
    fusionSub.connect(gain(0.5, fusionGain));
    fusionSub.start();
    const fusionBase = ctx.createOscillator();
    fusionBase.type = 'triangle';
    fusionBase.frequency.value = SILENT.fusionFreqHz;
    fusionBase.connect(gain(0.7, fusionTone));
    fusionBase.start();
    const fusionHarmonic = ctx.createOscillator();
    fusionHarmonic.type = 'sawtooth';
    fusionHarmonic.frequency.value = SILENT.fusionFreqHz * 2 + 1.5;
    fusionHarmonic.connect(gain(0.28, fusionTone));
    fusionHarmonic.start();

    // Wind: band-passed noise whose band rises with the airflow.
    const windGain = gain(0, flightGate);
    const windFilter = biquad('bandpass', 300, 0.8, windGain);
    loopNoise(ctx, noise, windFilter, 0.9);

    // Scoop rumble: deep duct intake resonance and compressor churn while harvesting in air.
    const scoopGain = gain(0, flightGate);
    const scoopFilter = biquad('bandpass', SILENT.scoopCutoffHz, 1.4, scoopGain);
    loopNoise(ctx, noise, scoopFilter, 1.4);
    const scoopLow = biquad('lowpass', 120, 0.8, gain(0.35, scoopGain));
    for (const hz of [52, 55]) {
      const churn = ctx.createOscillator();
      churn.type = 'triangle';
      churn.frequency.value = hz;
      churn.connect(scoopLow);
      churn.start();
    }

    return {
      ctx,
      noise,
      master,
      effects,
      music,
      flightGate,
      musicGate,
      engineGain,
      engineFilter,
      fusionGain,
      fusionSub,
      fusionBase,
      fusionHarmonic,
      windGain,
      windFilter,
      scoopGain,
      scoopFilter,
      effectsMeter,
      musicMeter,
      player: new MusicPlayer(ctx, musicIn),
    };
  }
}
