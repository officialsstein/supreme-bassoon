// Picks the best speech-synthesis voices the player's browser/OS offers. Nothing is downloaded:
// quality depends on the system (Edge and Windows ship "Natural"/"Online" neural voices,
// Chrome ships "Google" voices, macOS has Siri-era voices). The ranking only prefers what is
// there; with no English voice at all the browser default is used.

/** The fields of SpeechSynthesisVoice the ranking reads (so it can be tested without a browser). */
export interface VoiceLike { name: string; lang: string; localService: boolean; default: boolean }

/** The three voices in the building: the PA, the play-by-play caller and the colour analyst. */
export type VoiceRole = 'pa' | 'commentary' | 'analyst';

/** Name fragments that mark higher-quality (neural / premium) voices, best first. */
const QUALITY: [RegExp, number][] = [
  [/natural|neural/i, 60], [/online/i, 40], [/premium|enhanced/i, 35], [/google/i, 30],
  [/siri/i, 30], [/microsoft/i, 10],
];
/** Voices that tend to sound like a gym PA (lower, steadier) vs a play-by-play caller. */
const PA_LIKE = /guy|davis|tony|jason|andrew|brian|christopher|eric|roger|steffan|daniel|alex|fred|aaron|male/i;
const CALLER_LIKE = /aria|jenny|ava|emma|michelle|samantha|allison|susan|zira|sonia|libby|female|ryan|william|christopher/i;
/** Novelty voices nobody wants announcing a game. */
const NOVELTY = /bells|boing|bubbles|cellos|whisper|zarvox|trinoids|organ|bad news|good news|jester|wobble|superstar|bahh|albert|hysterical|deranged/i;

/**
 * Scores a voice for a role; higher is better, -Infinity excludes it.
 * @example scoreVoice({ name: 'Microsoft Guy Online (Natural)', lang: 'en-US', localService: false, default: false }, 'pa')
 */
export function scoreVoice(v: VoiceLike, role: VoiceRole): number {
  if (!/^en/i.test(v.lang) || NOVELTY.test(v.name)) return -Infinity;
  let s = /en[-_]US/i.test(v.lang) ? 20 : /en[-_](GB|AU|CA|IE)/i.test(v.lang) ? 12 : 6;
  for (const [re, pts] of QUALITY) if (re.test(v.name)) { s += pts; break; }
  if (role === 'pa' && PA_LIKE.test(v.name)) s += 15;
  if (role === 'commentary' && CALLER_LIKE.test(v.name)) s += 12;
  if (role === 'analyst' && PA_LIKE.test(v.name)) s += 8;
  if (v.default) s += 2;
  return s;
}

/**
 * Best voice per role from a list; the roles get different voices when the system has enough.
 * The analyst falls back to the caller's voice (the announcer then lowers its pitch).
 * @returns names (or null for the browser default)
 */
export function chooseVoices(list: VoiceLike[], prefer: { pa?: string; commentary?: string; analyst?: string } = {}): { pa: string | null; commentary: string | null; analyst: string | null } {
  const best = (role: VoiceRole, not: (string | null)[] = []): string | null => {
    const forced = prefer[role] && list.find(v => v.name === prefer[role]);
    if (forced) return forced.name;
    const ranked = list.map(v => ({ v, s: scoreVoice(v, role) })).filter(x => x.s > -Infinity && !not.includes(x.v.name)).sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name));
    return ranked[0]?.v.name ?? null;
  };
  const pa = best('pa');
  const commentary = best('commentary', [pa]) ?? pa;
  return { pa, commentary, analyst: best('analyst', [pa, commentary]) ?? commentary };
}

/** English voices available right now (names), best overall first, for a settings menu. */
export function availableVoices(list: VoiceLike[]): string[] {
  return list.filter(v => scoreVoice(v, 'commentary') > -Infinity).sort((a, b) => Math.max(scoreVoice(b, 'pa'), scoreVoice(b, 'commentary')) - Math.max(scoreVoice(a, 'pa'), scoreVoice(a, 'commentary'))).map(v => v.name);
}
