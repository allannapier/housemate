/** The microphone's and speaker's audio, which a phone only lets a tap start. */
import { INPUT_RATE, OUTPUT_RATE } from "./live";

export interface Audio {
  mic: AudioContext;
  speaker: AudioContext;
}

export function openAudio(): Audio | undefined {
  try {
    const audio = { mic: new AudioContext({ sampleRate: INPUT_RATE }), speaker: new AudioContext({ sampleRate: OUTPUT_RATE }) };
    audio.mic.resume().catch(() => {});
    audio.speaker.resume().catch(() => {});
    return audio;
  } catch {
    return undefined;
  }
}
