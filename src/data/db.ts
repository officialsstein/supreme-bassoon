// Typed access to the JSON data files. Schools, rules and tuning are data, not code:
// add a school by editing tools/data/schools-seed.txt and running tools/build-schools.mjs.
import schoolDb from '../../data/school_database.json';
import rulesDb from '../../data/match_rules.json';
import tuningDb from '../../data/match_tuning.json';
import gymSigDb from '../../data/gym_signatures.json';

/** The 0-99 program ratings every school carries (game-balance estimates). */
export interface ProgramRatings {
  overall: number; roster: number; offense: number; defense: number; coaching: number;
  development: number; tradition: number; history: number; facilities: number; weight_room: number;
  training: number; academic_support: number; academic_environment: number; community: number;
  student_section: number; home_court: number; boosters: number; stability: number; media: number;
  recruiting_exposure: number; youth: number; schedule_difficulty: number; culture: number;
  rivalry_intensity: number;
}
/** One uniform's colors. */
export interface UniformColors { body: string; trim: string; number: string; accent: string }
/** A school record from data/school_database.json. */
export interface School {
  id: string; name: string; mascot: string; city: string; region: string; conference: string;
  classification: '1A' | '2A' | '3A' | '4A';
  colors: { primary: string; secondary: string };
  verified: { colors: boolean; conference: boolean; classification: boolean; venue: boolean };
  tier: number;
  ratings: ProgramRatings;
  ratings_source: string;
  coach: { pace: number; three_point_rate: number; pressure: number; zone_rate: number; patience: number };
  uniforms: { manufacturer: string; template: string; home: UniformColors; away: UniformColors; alternate: UniformColors };
  venue: { name: string; archetype: VenueArchetype; capacity: number; capacity_verified: boolean };
  rivals: string[];
  /** Documented season results (MaxPreps), null when the school had no listing. 2026-27 is in progress. */
  record?: Partial<Record<'2024-25' | '2025-26' | '2026-27', SeasonFact | null>> | null;
  /** IHSA state-series history summary, null when unmatched. */
  ihsa?: IhsaHistory | null;
  /** Where each documented fact came from. */
  sources?: { maxpreps: string | null; ihsa_history: string | null; ihsa_class: string | null; colors: string | null } | null;
}
/** One season's documented record and Illinois-wide MaxPreps rank. */
export interface SeasonFact { overall: string; state_rank: number; of: number; in_progress?: boolean }
/** IHSA state-series history as summarised by tools/research-schools.mjs. */
export interface IhsaHistory {
  name: string; state_titles: string[]; state_trophies: number; sectionals: number; super_sectionals: number; regionals: number;
  all_time: string; seasons: number; recent: { season: string; cls: string; titles: string; place: number | null; w: number; l: number }[];
}
export type VenueArchetype = 'fieldhouse' | 'modern' | 'city' | 'catholic' | 'rural' | 'historic' | 'pit' | 'barn' | 'arena';

/** A rules preset from data/match_rules.json. */
export interface Rules {
  id: string; name: string; period_minutes: number; periods: number; ot_minutes: number;
  shot_clock: number; shot_clock_foul_reset: number; shot_clock_off_reb_reset: number;
  bonus_mode: 'nfhs2023' | 'oneAndOne'; bonus_at: number; double_bonus_at: number;
  foul_out: number;
  timeouts: { full: number; thirty: number; per_overtime: number };
  mercy: { enabled: boolean; from_period: number; diff: number };
  three_point_radius_ft: number; notes: string; sources: string[];
}
export type Tuning = typeof tuningDb;
export type DifficultyId = keyof typeof tuningDb.difficulty;

/** Custom schools added by the user (roster editor) are merged in here at runtime. */
const custom: School[] = [];

/** Built-in schools with sourced signature-gym names (data/gym_signatures.json) applied once. */
const builtIn: School[] = (schoolDb.schools as School[]).map(s => {
  const sig = (gymSigDb.gyms as Record<string, { venue_name: string | null }>)[s.id];
  return sig?.venue_name ? { ...s, venue: { ...s.venue, name: sig.venue_name }, verified: { ...s.verified, venue: true } } : s;
});

/** All schools, built-in and custom. */
export function allSchools(): School[] { return [...builtIn, ...custom]; }
/** One school by id; throws on an unknown id so data errors surface early. */
export function school(id: string): School {
  const s = allSchools().find(x => x.id === id);
  if (!s) throw new Error(`unknown school ${id}`);
  return s;
}
/** Adds or replaces a custom school (mod support). */
export function registerCustomSchool(s: School): void {
  const i = custom.findIndex(x => x.id === s.id);
  if (i >= 0) custom[i] = s; else custom.push(s);
}
/** Every rules preset. */
export const allRules = (): Rules[] => rulesDb.rulesets as Rules[];
/** One rules preset by id (falls back to the default). */
export function rules(id?: string): Rules {
  const all = allRules();
  return all.find(r => r.id === id) ?? all.find(r => r.id === rulesDb.default)!;
}
/** The gameplay tuning table. */
export const tuning: Tuning = tuningDb;
/** The season the database describes. */
export const dbSeason: string = schoolDb.season;
/** Database disclaimer shown in the Team Database screen. */
export const dbDisclaimer: string = schoolDb.disclaimer;
