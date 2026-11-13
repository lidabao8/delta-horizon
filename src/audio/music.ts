/**
 * The generative ambient music, as plain data: a phrase is a slow chord and a
 * few sparse bell notes, picked at random from a mood's scale. Pure, so the
 * composer can be tested; `musicPlayer.ts` turns phrases into sound.
 */

export type MusicMood = 'menu' | 'builder' | 'flight';

/** One note: when it starts within its phrase, how long it lasts, its pitch and loudness. */
export interface MusicNote {
  readonly startS: number;
  readonly durationS: number;
  readonly frequencyHz: number;
  readonly gain: number;
  readonly voice: 'pad' | 'bell';
}

export interface Phrase {
  readonly lengthS: number;
  readonly notes: readonly MusicNote[];
}

interface MoodStyle {
  /** MIDI note of the scale's root. */
  readonly rootMidi: number;
  /** Scale steps in semitones above the root. */
  readonly scale: readonly number[];
  readonly phraseS: readonly [number, number];
  /** How many bell notes a phrase has, at most. */
  readonly bells: number;
  /** Octaves above the root the bells sit in. */
  readonly bellOctaves: readonly [number, number];
  readonly padGain: number;
  readonly bellGain: number;
}

/**
 * Menu: unhurried and a little wistful (D dorian). Builder: brighter and a
 * little busier (F major pentatonic). Flight: a low, spacious drone with rare
 * high notes (A lydian), so it sits under the engine and the wind.
 */
export const MOODS: Readonly<Record<MusicMood, MoodStyle>> = {
  menu: { rootMidi: 50, scale: [0, 2, 3, 5, 7, 9, 10], phraseS: [10, 14], bells: 4, bellOctaves: [1, 2], padGain: 0.1, bellGain: 0.05 },
  builder: { rootMidi: 53, scale: [0, 2, 4, 7, 9], phraseS: [8, 11], bells: 6, bellOctaves: [1, 2], padGain: 0.08, bellGain: 0.05 },
  flight: { rootMidi: 45, scale: [0, 2, 4, 6, 7, 9, 11], phraseS: [12, 18], bells: 2, bellOctaves: [2, 3], padGain: 0.09, bellGain: 0.03 },
};

export const midiToHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** A small seeded random number generator (mulberry32), so phrases can be replayed in tests. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)]!;
const between = (range: readonly [number, number], random: () => number): number => range[0] + random() * (range[1] - range[0]);

/** Every MIDI note the mood's scale allows, from `lowOctave` to `highOctave` above the root. */
export function scaleNotes(mood: MusicMood, lowOctave: number, highOctave: number): number[] {
  const style = MOODS[mood];
  const notes: number[] = [];
  for (let octave = lowOctave; octave <= highOctave; octave += 1) {
    for (const step of style.scale) notes.push(style.rootMidi + 12 * octave + step);
  }
  return notes;
}

/**
 * One phrase in a mood. The chord is a root from the scale with the scale
 * notes a third and a fifth above it (stacked thirds within the scale), held
 * for the whole phrase; the bells fall at random times inside it.
 */
export function composePhrase(mood: MusicMood, random: () => number): Phrase {
  const style = MOODS[mood];
  const lengthS = between(style.phraseS, random);
  const chordScale = scaleNotes(mood, 0, 1);
  const rootIndex = Math.floor(random() * style.scale.length);
  const chord = [0, 2, 4].map((offset) => chordScale[rootIndex + offset]!);

  const notes: MusicNote[] = chord.map((midi) => ({
    startS: 0,
    durationS: lengthS,
    frequencyHz: midiToHz(midi),
    gain: style.padGain,
    voice: 'pad',
  }));

  const bellNotes = scaleNotes(mood, style.bellOctaves[0], style.bellOctaves[1]);
  const bellCount = Math.floor(random() * (style.bells + 1));
  for (let i = 0; i < bellCount; i += 1) {
    const startS = random() * lengthS * 0.85;
    notes.push({
      startS,
      durationS: Math.min(4, lengthS - startS),
      frequencyHz: midiToHz(pick(bellNotes, random)),
      gain: style.bellGain * (0.6 + 0.4 * random()),
      voice: 'bell',
    });
  }
  return { lengthS, notes };
}
