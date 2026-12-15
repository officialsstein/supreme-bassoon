// The announcer queue: PA and commentary lines spoken one at a time with real pauses between
// them (a starting-lineup call is several short utterances, not one run-on sentence), using
// the best system voices (voices.ts). While a line is spoken the crowd bed is ducked.
import { chooseVoices, type VoiceRole } from './voices';

/** One spoken line. */
export interface SpokenLine {
  text: string; voice: VoiceRole;
  /** Silence after the line, ms. */
  gap?: number;
  /** Rate/pitch multipliers on the voice's base delivery (1 = normal). */
  rate?: number; pitch?: number;
  /** Lines the queue may drop when it is backed up (routine calls). */
  droppable?: boolean;
}

/** Per-role base delivery: the PA is slower and lower, the caller quicker, the analyst relaxed. */
const DELIVERY = { pa: { rate: 0.9, pitch: 0.85 }, commentary: { rate: 1.05, pitch: 1 }, analyst: { rate: 0.98, pitch: 0.9 } } as const;

/** Volume settings the announcer reads each line. */
export interface AnnouncerVolumes { enabled: boolean; master: number; pa: number; commentary: number; paVoice?: string; commentaryVoice?: string; analystVoice?: string }

/** Speech queue with pacing and ducking. */
export class Announcer {
  private q: SpokenLine[] = [];
  private busyUntil = 0; private speaking = false;
  private voices: Record<VoiceRole, SpeechSynthesisVoice | null> = { pa: null, commentary: null, analyst: null };

  /**
   * @param vol volume/voice settings (read live)
   * @param duck called with true while a line is being spoken, false after
   */
  constructor(private vol: () => AnnouncerVolumes, private duck: (on: boolean) => void) {
    if (typeof speechSynthesis === 'undefined') return;
    const load = (): void => this.pickVoices();
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  }

  /** Re-picks voices (after the list loads or the settings change). */
  pickVoices(): void {
    if (typeof speechSynthesis === 'undefined') return;
    const list = speechSynthesis.getVoices();
    const v = this.vol();
    const names = chooseVoices(list, { pa: v.paVoice, commentary: v.commentaryVoice, analyst: v.analystVoice });
    const find = (n: string | null): SpeechSynthesisVoice | null => list.find(x => x.name === n) ?? null;
    this.voices = { pa: find(names.pa), commentary: find(names.commentary), analyst: find(names.analyst) };
  }

  /** Names of the voices in use (for the settings screen). */
  voiceNames(): Record<VoiceRole, string> { return { pa: this.voices.pa?.name ?? 'browser default', commentary: this.voices.commentary?.name ?? 'browser default', analyst: this.voices.analyst?.name ?? 'browser default' }; }

  /** Queues lines. Routine lines are dropped when more than `cap` are already waiting. */
  push(lines: SpokenLine[], cap = 4): void {
    for (const l of lines) { if (l.droppable && this.q.length >= cap) continue; this.q.push(l); }
  }

  private unlocked = false;
  /**
   * Call from a tap or key press. iOS Safari (and some Android browsers) only let a page speak
   * if its first utterance starts inside a user gesture; later lines from the game loop are
   * then allowed. A silent, near-empty utterance does the unlock.
   */
  unlock(): void {
    if (this.unlocked || typeof speechSynthesis === 'undefined') return;
    try {
      const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.rate = 2;
      speechSynthesis.speak(u); speechSynthesis.resume?.();
      this.unlocked = true;
      if (!this.voices.pa) this.pickVoices();
    } catch { /* speech not available */ }
  }

  /** Lines waiting. */
  get pending(): number { return this.q.length; }

  /** Drops everything (end of game, menu). */
  cancel(): void {
    this.q = []; this.speaking = false; this.duck(false);
    if (typeof speechSynthesis !== 'undefined') try { speechSynthesis.cancel(); } catch { /* optional */ }
  }

  /** Call every frame: starts the next line when the voice is free and the gap has passed. */
  update(nowMs: number): void {
    if (typeof speechSynthesis === 'undefined') { this.q = []; return; }
    const v = this.vol();
    if (!v.enabled) { if (this.q.length) this.q = []; return; }
    if (speechSynthesis.paused) try { speechSynthesis.resume(); } catch { /* optional */ }
    if (this.speaking || speechSynthesis.speaking || nowMs < this.busyUntil || !this.q.length) return;
    const l = this.q.shift()!;
    try {
      const u = new SpeechSynthesisUtterance(l.text);
      const d = DELIVERY[l.voice], voice = this.voices[l.voice];
      if (voice) { u.voice = voice; u.lang = voice.lang; }
      // Same voice as the caller (small systems): pitch the analyst down so the booth is two people.
      const shared = l.voice === 'analyst' && voice?.name === this.voices.commentary?.name;
      u.rate = d.rate * (l.rate ?? 1); u.pitch = d.pitch * (l.pitch ?? 1) * (shared ? 0.82 : 1);
      // Speech cannot be amplified past 1.0, so it is not scaled down by the master volume as
      // well: the role slider alone sets it, and the rest of the mix ducks underneath.
      u.volume = Math.min(1, Math.max(0, l.voice === 'pa' ? v.pa : v.commentary) * (v.master > 0 ? 1 : 0));
      this.speaking = true; this.duck(true);
      const done = (): void => { this.speaking = false; this.busyUntil = performance.now() + (l.gap ?? 250); if (!this.q.length) this.duck(false); };
      u.onend = done; u.onerror = done;
      speechSynthesis.speak(u);
      // Some engines never fire onend: free the queue after a generous estimate.
      setTimeout(() => { if (this.speaking) done(); }, 1500 + l.text.length * 110);
    } catch { this.speaking = false; this.duck(false); }
  }
}
