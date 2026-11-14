import { composePhrase, seededRandom, type MusicMood, type MusicNote } from './music';

/** How far ahead of the present phrases are scheduled. */
const LOOKAHEAD_S = 3;
/** How long the old mood takes to fade when the mood changes. */
const MOOD_FADE_S = 2;

interface Scheduled {
  readonly gain: GainNode;
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly endS: number;
}

/**
 * Plays the generative music: it composes the next phrase a few seconds
 * before it is due and schedules its notes on the audio clock. Call
 * `update` every frame.
 */
export class MusicPlayer {
  private mood: MusicMood = 'menu';
  private nextPhraseS = 0;
  private scheduled: Scheduled[] = [];
  private readonly random = seededRandom(Date.now());

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {}

  /** Changes mood: what is already playing fades out, and the new mood begins shortly. */
  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.fadeOutAll(MOOD_FADE_S);
    this.nextPhraseS = this.ctx.currentTime + 0.8;
  }

  /** Stops scheduling while `playing` is false (paused), and starts again soon after it turns true. */
  update(playing: boolean): void {
    const now = this.ctx.currentTime;
    this.scheduled = this.scheduled.filter((item) => item.endS > now);
    if (!playing) {
      // What was scheduled is dropped, so the next phrase is due as soon as play resumes.
      if (this.scheduled.length > 0) this.fadeOutAll(0.5);
      this.nextPhraseS = now + 0.5;
      return;
    }
    if (this.nextPhraseS < now) this.nextPhraseS = now + 0.2;
    while (this.nextPhraseS < now + LOOKAHEAD_S) {
      const phrase = composePhrase(this.mood, this.random);
      for (const note of phrase.notes) this.schedule(note, this.nextPhraseS + note.startS);
      this.nextPhraseS += phrase.lengthS;
    }
  }

  private fadeOutAll(fadeS: number): void {
    const now = this.ctx.currentTime;
    for (const item of this.scheduled) {
      // Hold whatever level the note has reached (mid-swell, or silent if not yet started), then fade from there.
      const param = item.gain.gain;
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
      else param.cancelScheduledValues(now);
      param.setTargetAtTime(0, now, fadeS / 4);
      for (const source of item.sources) {
        try {
          source.stop(now + fadeS);
        } catch {
          // Already stopped.
        }
      }
    }
    this.scheduled = [];
  }

  private schedule(note: MusicNote, at: number): void {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    // Silent until its start, so cancelling it early (a pause, a new mood) can never let it sound loud.
    gain.gain.value = 0;
    const end = at + note.durationS;
    gain.gain.setValueAtTime(0, at);
    const sources: OscillatorNode[] = [];
    if (note.voice === 'pad') {
      // Slow swell and long release, two detuned voices through a soft filter.
      const attackS = Math.min(3, note.durationS / 3);
      gain.gain.linearRampToValueAtTime(note.gain, at + attackS);
      gain.gain.setValueAtTime(note.gain, end - 0.5);
      gain.gain.setTargetAtTime(0, end - 0.5, 1.2);
      const soften = ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 900;
      soften.connect(gain);
      for (const [type, detune] of [
        ['sine', -6],
        ['triangle', 6],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = note.frequencyHz;
        osc.detune.value = detune;
        osc.connect(soften);
        sources.push(osc);
      }
    } else {
      gain.gain.linearRampToValueAtTime(note.gain, at + 0.01);
      gain.gain.setTargetAtTime(0, at + 0.01, note.durationS / 4);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = note.frequencyHz;
      osc.connect(gain);
      sources.push(osc);
    }
    gain.connect(this.out);
    const stopAt = end + 5;
    for (const source of sources) {
      source.start(at);
      source.stop(stopAt);
    }
    this.scheduled.push({ gain, sources, endS: stopAt });
  }
}
