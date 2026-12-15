// Game audio: mostly synthesised with WebAudio, plus three recorded crowd reactions (round 5:
// assets/audio/, licensed CC-BY 4.0 and CC0, see assets/provenance.yaml), routed
// through buses (master > sfx / crowd / band / pa / commentary) with a gym reverb sized from
// the venue. The PA announcer and the commentator use the browser's speech synthesis when it
// is available and enabled; their lines are original, generic text (no real broadcasters).
import type { MatchEvent } from '../match/types';

/** Recorded crowd reactions, layered over the synthesised cheer. */
const REACTION_URLS = {
  dunk: new URL('../../assets/audio/cheer_dunk.mp3', import.meta.url).href,
  three: new URL('../../assets/audio/cheer_three.mp3', import.meta.url).href,
  applause: new URL('../../assets/audio/applause.mp3', import.meta.url).href,
};
/** A recorded crowd reaction. */
export type Reaction = keyof typeof REACTION_URLS;

/**
 * Which recorded reaction (and how loud, 0..1) a match event gets: the big roar for a dunk, a
 * rising cheer for a three, applause for an and-one or a block. The home crowd is most of the gym,
 * so road plays get a smaller reaction. Null for everything else.
 */
export function reactionFor(e: MatchEvent): { clip: Reaction; gain: number } | null {
  const road = (t: 0 | 1): number => (t === 0 ? 1 : 0.45);
  if (e.t === 'score') {
    if (e.dunk) return { clip: 'dunk', gain: road(e.team) * (e.clutch ? 1 : 0.9) };
    if (e.three) return { clip: 'three', gain: road(e.team) * (e.clutch ? 1 : 0.85) };
    if (e.and1) return { clip: 'applause', gain: road(e.team) * 0.8 };
    return null;
  }
  if (e.t === 'block') return { clip: 'applause', gain: road(e.team) * 0.6 };
  return null;
}

/** Volume settings 0..1 per bus. */
export interface AudioSettings {
  master: number; sfx: number; crowd: number; band: number; pa: number; commentary: number; speech: boolean;
  /** Spoken pregame show (overview + starting lineups). */
  pregame: boolean;
  /** Chosen system voice names ('' = pick the best automatically). */
  paVoice: string; commentaryVoice: string; analystVoice?: string;
  /** How far the crowd bed drops while the announcer talks, 0..1. */
  duck: number;
}
export const defaultAudio = (): AudioSettings => ({ master: 0.8, sfx: 0.9, crowd: 0.7, band: 0.5, pa: 1, commentary: 1, speech: true, pregame: true, paVoice: '', commentaryVoice: '', analystVoice: '', duck: 0.8 });

/** Synthesised game audio. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private buses: Record<'master' | 'sfx' | 'crowd' | 'band' | 'pa' | 'commentary', GainNode> | null = null;
  private reverb: ConvolverNode | null = null; private wet: GainNode | null = null;
  private crowdGain: GainNode | null = null; private crowdFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private excite = 0.2;
  private clips = new Map<Reaction, AudioBuffer>();
  settings: AudioSettings = defaultAudio();

  /** Lazily creates the context (browsers require a user gesture). */
  start(make: () => AudioContext, reverbSize: number): void {
    if (this.ctx) return;
    try { this.ctx = make(); } catch { this.ctx = null; return; }
    const c = this.ctx;
    const g = (): GainNode => c.createGain();
    this.buses = { master: g(), sfx: g(), crowd: g(), band: g(), pa: g(), commentary: g() };
    this.buses.master.connect(c.destination);
    for (const k of ['sfx', 'crowd', 'band', 'pa'] as const) this.buses[k].connect(this.buses.master);
    this.buses.commentary.connect(this.buses.master);
    // Reverb: generated impulse, longer in bigger gyms.
    this.reverb = c.createConvolver(); this.reverb.buffer = this.impulse(0.8 + reverbSize * 2.2);
    this.wet = g(); this.wet.gain.value = 0.25 + reverbSize * 0.25;
    this.reverb.connect(this.wet); this.wet.connect(this.buses.master);
    this.buses.sfx.connect(this.reverb); this.buses.pa.connect(this.reverb); this.buses.band.connect(this.reverb);
    // Noise buffer and the crowd bed.
    const len = c.sampleRate * 2; this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.crowdFilter = c.createBiquadFilter(); this.crowdFilter.type = 'bandpass'; this.crowdFilter.frequency.value = 700; this.crowdFilter.Q.value = 0.6;
    this.crowdGain = g(); this.crowdGain.gain.value = 0.15;
    src.connect(this.crowdFilter); this.crowdFilter.connect(this.crowdGain); this.crowdGain.connect(this.buses.crowd); this.crowdGain.connect(this.reverb);
    src.start();
    this.apply();
    // Recorded reactions load in the background; until they arrive only the synthesised cheer plays.
    for (const [k, url] of Object.entries(REACTION_URLS) as [Reaction, string][]) {
      void fetch(url).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((buf) => { this.clips.set(k, buf); }).catch(() => { /* optional */ });
    }
  }

  /** Plays a recorded crowd reaction through the crowd bus (and the gym reverb). */
  private react(clip: Reaction, gain: number): void {
    const buf = this.clips.get(clip), c = this.ctx;
    if (!buf || !c || !this.buses || !this.reverb) return;
    const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = 0.95 + Math.random() * 0.1;
    const g = c.createGain(); g.gain.value = gain * 0.9;
    s.connect(g); g.connect(this.buses.crowd); g.connect(this.reverb);
    s.start();
  }

  /** Re-applies bus volumes from settings. */
  apply(): void {
    if (!this.buses) return;
    const s = this.settings;
    this.buses.master.gain.value = s.master; this.buses.sfx.gain.value = s.sfx; this.buses.crowd.gain.value = s.crowd;
    this.buses.band.gain.value = s.band; this.buses.pa.gain.value = s.pa; this.buses.commentary.gain.value = s.commentary;
  }

  /** Ducks the crowd and band under the announcer. */
  duck(on: boolean): void {
    if (!this.buses || !this.ctx) return;
    const k = on ? 1 - this.settings.duck : 1;
    this.buses.crowd.gain.setTargetAtTime(this.settings.crowd * k, this.ctx.currentTime, on ? 0.08 : 0.5);
    this.buses.band.gain.setTargetAtTime(this.settings.band * k, this.ctx.currentTime, on ? 0.08 : 0.5);
    // Effects dip a little too, so a voice is never buried under squeaks and the ball.
    this.buses.sfx.gain.setTargetAtTime(this.settings.sfx * (on ? 1 - this.settings.duck * 0.45 : 1), this.ctx.currentTime, on ? 0.08 : 0.5);
  }

  /** Suspends/resumes (pause menu). */
  setPaused(p: boolean): void { if (this.ctx) void (p ? this.ctx.suspend() : this.ctx.resume()); }

  private impulse(sec: number): AudioBuffer {
    const c = this.ctx!, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
    return b;
  }

  private env(node: AudioNode, bus: 'sfx' | 'crowd' | 'band' | 'pa', peak: number, attack: number, decay: number): GainNode {
    const c = this.ctx!, g = c.createGain(), t = c.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    node.connect(g); g.connect(this.buses![bus]);
    return g;
  }
  private osc(type: OscillatorType, f: number, dur: number): OscillatorNode { const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; o.start(); o.stop(this.ctx!.currentTime + dur); return o; }
  private noiseSrc(dur: number, f: number, q: number, type: BiquadFilterType = 'bandpass'): AudioNode {
    const c = this.ctx!, s = c.createBufferSource(); s.buffer = this.noise; s.start(0, Math.random()); s.stop(c.currentTime + dur);
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); return fl;
  }

  /** Plays the sound for one match event. */
  event(e: MatchEvent): void {
    if (!this.ctx || !this.buses) return;
    const r = reactionFor(e); if (r) this.react(r.clip, r.gain);
    switch (e.t) {
      case 'bounce': { const o = this.osc('sine', 95, 0.18); o.frequency.exponentialRampToValueAtTime(55, this.ctx.currentTime + 0.12); this.env(o, 'sfx', 0.5, 0.002, 0.14); this.env(this.noiseSrc(0.05, 1400, 1), 'sfx', 0.15, 0.001, 0.04); break; }
      case 'squeak': { if (Math.random() < 0.6) { const o = this.osc('sawtooth', 2100 + Math.random() * 900, 0.09); o.frequency.linearRampToValueAtTime(2600 + Math.random() * 800, this.ctx.currentTime + 0.08); const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2800; f.Q.value = 6; o.connect(f); this.env(f, 'sfx', 0.05, 0.005, 0.07); } break; }
      case 'rim': { for (const [f, a] of [[520, 0.2], [1310, 0.12], [2270, 0.07], [3150, 0.05]] as const) this.env(this.osc('sine', f * (0.98 + Math.random() * 0.04), 0.9), 'sfx', a * Math.min(1, e.v / 10 + 0.3), 0.002, 0.6); break; }
      case 'board': { const o = this.osc('triangle', 180, 0.25); this.env(o, 'sfx', 0.35, 0.002, 0.2); this.env(this.noiseSrc(0.1, 900, 1.5), 'sfx', 0.2, 0.001, 0.08); break; }
      case 'swish': case 'net': this.env(this.noiseSrc(0.35, 4200, 0.8, 'highpass'), 'sfx', e.t === 'swish' ? 0.25 : 0.12, 0.03, 0.28); break;
      case 'whistle': { const o = this.osc('sine', 3150, 0.55); const lfo = this.osc('sine', 38, 0.55); const lg = this.ctx.createGain(); lg.gain.value = 90; lfo.connect(lg); lg.connect(o.frequency); this.env(o, 'sfx', 0.22, 0.01, 0.45); break; }
      case 'buzzer': { const o = this.osc('square', 196, 1.3); const o2 = this.osc('sawtooth', 200, 1.3); const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800; o.connect(f); o2.connect(f); this.env(f, 'pa', 0.18, 0.01, 1.2); break; }
      case 'score': this.cheer(e.pts >= 3 || e.dunk ? 1 : 0.65, e.team); break;
      case 'block': case 'steal': this.cheer(0.6, e.team); break;
      case 'miss': this.excite = Math.max(0.15, this.excite - 0.05); break;
      default: break;
    }
  }

  private cheer(size: number, team: 0 | 1): void {
    this.excite = Math.min(1, this.excite + size * (team === 0 ? 0.6 : 0.3));
    const n = this.noiseSrc(2.6, 900 + size * 500, 0.5);
    this.env(n, 'crowd', 0.25 * size * (team === 0 ? 1 : 0.55), 0.12, 2.2);
  }

  /** Per-frame: crowd bed follows excitement and game tension. */
  update(dt: number, tension: number): void {
    if (!this.ctx || !this.crowdGain || !this.crowdFilter) return;
    this.excite = Math.max(0.12 + tension * 0.4, this.excite * Math.exp(-dt * 0.4));
    this.crowdGain.gain.setTargetAtTime(0.06 + this.excite * 0.35, this.ctx.currentTime, 0.3);
    this.crowdFilter.frequency.setTargetAtTime(500 + this.excite * 700, this.ctx.currentTime, 0.4);
  }

  /** Pep-band hit (simple brass-like stab chord) for timeouts and runs. */
  bandStab(): void {
    if (!this.ctx) return;
    const root = 233;
    [1, 1.26, 1.5, 2].forEach((r, i) => { const o = this.osc('sawtooth', root * r, 0.7); const f = this.ctx!.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1600; o.connect(f); this.env(f, 'band', 0.07, 0.02 + i * 0.01, 0.6); });
  }


}
