// Save slots and settings in localStorage. Dynasty files are JSON (versioned) and can also be
// exported to / imported from a .json file, which is how saves move between machines.
// CPU rosters are regenerated from the world seed, so a save holds only the user's roster.
import type { World } from '../sim/season';
import { type AudioSettings, defaultAudio } from '../audio/audio';
import type { CamMode } from '../render/camera';
import type { DifficultyId } from '../data/db';

/** Number of manual slots (plus one autosave slot). */
export const SLOT_COUNT = 3;
const KEY = (slot: string): string => `ih27.save.${slot}`;

/** Summary shown in the save/load menu. */
export interface SlotInfo { slot: string; label: string; savedAt: string; mode: string; bytes: number }

/** A save file. */
export interface SaveFile { app: 'illinois-hardwood-27'; version: 1; mode: 'dynasty' | 'roadtostate' | 'career'; label: string; savedAt: string; world: World; extra?: Record<string, unknown> }

/** Writes a save. Returns an error message on failure (storage full or blocked). */
export function writeSave(slot: string, f: Omit<SaveFile, 'app' | 'version' | 'savedAt'>): string | null {
  const file: SaveFile = { app: 'illinois-hardwood-27', version: 1, savedAt: new Date().toISOString(), ...f };
  const w = { ...file.world, rosterOverrides: {} }; // regenerated on load
  try { localStorage.setItem(KEY(slot), JSON.stringify({ ...file, world: w })); return null; }
  catch (e) { return `Could not save: ${(e as Error).message}`; }
}

/** Reads a save (null if empty or unreadable). */
export function readSave(slot: string): SaveFile | null {
  try { const raw = localStorage.getItem(KEY(slot)); if (!raw) return null; return validate(JSON.parse(raw)); } catch { return null; }
}

/** Deletes a save. */
export function deleteSave(slot: string): void { try { localStorage.removeItem(KEY(slot)); } catch { /* ignore */ } }

/** Validates a parsed save (also used for imported files). */
export function validate(x: unknown): SaveFile | null {
  const f = x as SaveFile;
  if (!f || f.app !== 'illinois-hardwood-27' || f.version !== 1 || !f.world || f.world.version !== 1) return null;
  f.world.rosterOverrides ??= {};
  return f;
}

/** All slots with summaries (autosave first). */
export function listSlots(): SlotInfo[] {
  const out: SlotInfo[] = [];
  for (const slot of ['auto', ...Array.from({ length: SLOT_COUNT }, (_, i) => String(i + 1))]) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY(slot)); } catch { /* blocked */ }
    const f = raw ? validate(JSON.parse(raw)) : null;
    out.push({ slot, label: f ? f.label : '(empty)', savedAt: f ? f.savedAt : '', mode: f ? f.mode : '', bytes: raw?.length ?? 0 });
  }
  return out;
}

/** Downloads a save as a .json file. */
export function exportSave(f: SaveFile): void { download(`hardwood27-${f.mode}-${f.world.year}.json`, JSON.stringify(f), 'application/json'); }

/** Triggers a browser download of text content (CSV exports, saves). */
export function download(name: string, text: string, type = 'text/csv'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------------ settings
/** All user settings. */
export interface Settings {
  quality: 0 | 1 | 2; shadows: boolean; crowdDensity: 0 | 1 | 2; resolutionScale: number; fpsCap: 0 | 30 | 60; showNames: boolean;
  camera: CamMode; camZoom: number; camHeight: number;
  difficulty: DifficultyId; periodMinutes: number; shotMeter: boolean; autoSubs: boolean; showDebug: boolean;
  audio: AudioSettings; sliders: Record<string, number>; autosave: boolean;
  textScale: number; colorblind: boolean; reduceMotion: boolean; gameSpeed: number; showHint: boolean;
  /** In-game graphics package: TV broadcast, or a local high-school livestream look. */
  hudStyle: 'tv' | 'stream';
  /** On-screen touch controls: automatic on touch screens, always, or never. */
  touchControls: 'auto' | 'on' | 'off';
  /** Touch control size (0.8-1.4), opacity (0.3-1), vibration, mirrored layout. */
  touch: { size: number; opacity: number; haptics: boolean; leftHanded: boolean };
  /** On phones: go fullscreen and lock landscape when a game starts (where the browser allows). */
  autoFullscreen: boolean;
}
/** True on a phone or tablet (finger as the main pointer). */
export function mobileDevice(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}

/** Defaults; phones and tablets start on lighter graphics (no shadows, fewer fans, 80% buffer). */
export const defaultSettings = (mobile = mobileDevice()): Settings => ({
  ...baseSettings(),
  ...(mobile ? { shadows: false, crowdDensity: 0 as const, resolutionScale: 0.8, showHint: false, camZoom: 0.9 } : {}),
});

const baseSettings = (): Settings => ({
  quality: 1, shadows: true, crowdDensity: 1, resolutionScale: 1, fpsCap: 60, showNames: false,
  camera: 'broadcast', camZoom: 1, camHeight: 1,
  difficulty: 'varsity', periodMinutes: 8, shotMeter: true, autoSubs: true, showDebug: false,
  audio: defaultAudio(), sliders: {}, autosave: true,
  textScale: 1, colorblind: false, reduceMotion: false, gameSpeed: 1, showHint: true, hudStyle: 'tv',
  touchControls: 'auto', touch: { size: 1, opacity: 0.7, haptics: true, leftHanded: false }, autoFullscreen: true,
});

/** Loads settings, filling in new defaults. */
export function loadSettings(): Settings {
  const d = defaultSettings();
  try { const raw = localStorage.getItem('ih27.settings'); if (!raw) return d; return migrateSettings(d, JSON.parse(raw) as Partial<Settings>); } catch { return d; }
}
/** Saves settings. */
export function saveSettings(s: Settings): void { try { localStorage.setItem('ih27.settings', JSON.stringify(s)); } catch { /* ignore */ } }

/**
 * Merges saved settings over the defaults. Saves still on the old announcer defaults (PA 0.8,
 * commentary 0.7, duck 0.55, which left the voices hard to hear) move to the new ones; a level
 * the player changed by hand is kept.
 */
export function migrateSettings(d: Settings, s: Partial<Settings>): Settings {
  const audio = { ...d.audio, ...(s.audio ?? {}) };
  if (s.audio && s.audio.duck === 0.55) {
    audio.duck = d.audio.duck;
    if (s.audio.pa === 0.8) audio.pa = d.audio.pa;
    if (s.audio.commentary === 0.7) audio.commentary = d.audio.commentary;
  }
  return { ...d, ...s, audio, touch: { ...d.touch, ...(s.touch ?? {}) } };
}
