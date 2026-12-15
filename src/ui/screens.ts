// Menu screens: title, Play Now, settings (graphics/camera/gameplay/audio/controls/accessibility),
// team database, saves, about/data notes, pause menu and postgame. Display only: every change
// goes through App methods or the match's public commands (requestSub, callTimeout, schemes).
import { type DifficultyId, type School, allRules, allSchools, dbDisclaimer, dbSeason, tuning } from '../data/db';
import { ACTIONS, type Action } from '../input/input';
import type { Match } from '../match/engine';
import { quickConfig } from '../match/setup';
import type { MP, Scheme } from '../match/types';
import { CAM_MODES, type CamMode } from '../render/camera';
import { THEMES, type CrowdTheme } from '../render/crowd';
import { abbrev } from '../render/textures';
import { deleteSave, download, exportSave, listSlots, readSave, validate } from '../save/saves';
import { fmtHeight, gradeLabel, overall } from '../sim/players';
import { advanced, boxToCsv, teamPoints, totals } from '../sim/stats';
import type { App } from '../game/app';
import { btn, h, mount, select, slider, toggle, unfinished } from './dom';

const DIFFS: [DifficultyId, string][] = [['rookie', 'Rookie'], ['jv', 'JV'], ['varsity', 'Varsity'], ['all_conference', 'All-Conference'], ['all_state', 'All-State'], ['simulation', 'Simulation']];
const THEME_LABEL: Record<CrowdTheme, string> = { 'school-colors': 'School colors', 'white-out': 'White-out', 'black-out': 'Black-out', 'pink-out': 'Pink-out', hawaiian: 'Hawaiian', neon: 'Neon', jersey: 'Jersey night', pajama: 'Pajama night' };
const schoolsSorted = (): School[] => [...allSchools()].sort((a, b) => a.name.localeCompare(b.name));
const back = (app: App, to: Parameters<App['go']>[0] = 'title'): HTMLElement => h('button', { class: 'btn small', 'data-back': '1', onclick: () => app.go(to) }, '◂ Back');

// ------------------------------------------------------------------ title
/** Main menu. */
export function titleScreen(app: App): HTMLElement {
  const slots = listSlots().filter(s => s.bytes > 0);
  return h('div', { class: 'menu' }, h('div', { class: 'side' },
    h('div', { class: 'logo' }, h('div', { class: 'a' }, 'Illinois'), h('div', { class: 'b' }, 'Hardwood 27'), h('div', { class: 'c' }, 'High School Basketball')),
    btn('Play Now', () => app.go('playnow'), 'primary'),
    btn('Dynasty', () => app.go('dynasty')),
    btn('Road to State', () => app.go('roadtostate')),
    h('button', { class: 'btn', onclick: () => app.go('career') }, 'MyCareer', h('span', { class: 'tag beta' }, 'EARLY')),
    h('button', { class: 'btn', onclick: () => app.go('playnow', { spectator: true }) }, 'Spectator', h('small', null, 'CPU vs CPU with full camera control')),
    h('button', { class: 'btn', onclick: () => app.go('playnow', { historical: true }) }, 'Historical Rules Exhibition', h('small', null, 'No shot clock / one-and-one eras. Historical rosters are not included.')),
    unfinished('Student Manager', 'the manager career mode (stat crew, film, practice tasks) is designed but not built.'),
    btn('Team Database', () => app.go('teams')),
    btn(slots.length ? `Load Game (${slots.length})` : 'Load Game', () => app.go('saves')),
    btn('Settings & Controls', () => app.go('settings')),
    btn('About, Data & Credits', () => app.go('about')),
    h('div', { class: 'note', style: 'margin-top:14px' }, 'Background: live CPU game, Glenbard West vs. Lyons Township. All players are fictional.'),
  ));
}

// ------------------------------------------------------------------ play now
/** Play Now / Spectator / Historical setup. */
export function playNowScreen(app: App, arg?: unknown): HTMLElement {
  const a = (arg ?? {}) as { spectator?: boolean; historical?: boolean };
  const s = app.settings;
  const o = {
    home: 'glenbard-west', away: 'lyons-township', control: (a.spectator ? 'none' : 'home') as 'home' | 'away' | 'none',
    difficulty: s.difficulty, minutes: s.periodMinutes, rules: a.historical ? 'historic-one-and-one' : allRules()[0].id,
    crowd: 0.85, theme: 'white-out' as CrowdTheme, homeUni: 'home' as 'home' | 'away' | 'alternate', awayUni: 'away' as 'home' | 'away' | 'alternate',
    shotMeter: s.shotMeter, autoSubs: s.autoSubs, seed: 1 + Math.floor(Math.random() * 9999), sliders: { ...tuning.sliders, ...s.sliders } as Record<string, number>,
  };
  const preview = h('div', { class: 'cols' });
  const drawPreview = (): void => {
    const card = (id: string, side: string): HTMLElement => {
      const sc = allSchools().find(x => x.id === id)!;
      return h('div', { class: 'card', style: `border-top:4px solid ${sc.colors.primary}` },
        h('div', { class: 'note' }, side),
        h('div', { style: 'font-size:22px;font-weight:900' }, `${sc.name} ${sc.mascot}`),
        h('div', { class: 'note' }, `${sc.city} · Class ${sc.classification} · ${sc.conference}`),
        h('div', { style: 'margin-top:6px' }, h('span', { class: 'swatch', style: `background:${sc.colors.primary}` }), h('span', { class: 'swatch', style: `background:${sc.colors.secondary}` }),
          sc.verified.colors ? h('span', { class: 'tag ok' }, 'COLORS VERIFIED') : h('span', { class: 'tag est' }, 'COLORS EST.')),
        h('div', { class: 'note', style: 'margin-top:6px' }, `Program overall ${sc.ratings.overall} · Home court ${sc.ratings.home_court} · Student section ${sc.ratings.student_section}`),
        side === 'HOME' ? h('div', { class: 'note' }, `Venue: ${sc.venue.name} (${sc.venue.archetype}, ~${sc.venue.capacity})`) : null);
    };
    mount(preview, card(o.home, 'HOME'), card(o.away, 'AWAY'));
  };
  drawPreview();
  const schoolOpts = schoolsSorted().map(x => [x.id, `${x.name} (${x.classification})`] as [string, string]);
  const sliders = h('div', { class: 'card hidden' }, h('div', { class: 'note' }, 'Gameplay sliders (50 = default). They scale shooting, turnovers, fouls, pace and more.'),
    Object.keys(tuning.sliders).map(k => slider(k.replace(/_/g, ' '), o.sliders[k], 0, 100, 1, v => { o.sliders[k] = v; })));
  const start = (): void => {
    if (o.home === o.away) { app.toast('Pick two different schools.'); return; }
    const cfg = quickConfig({
      homeId: o.home, awayId: o.away, seed: o.seed, rulesId: o.rules, difficulty: o.difficulty, periodMinutes: o.minutes,
      homeControl: o.control === 'home' ? 'user' : 'cpu', awayControl: o.control === 'away' ? 'user' : 'cpu',
      crowd: o.crowd, shotMeter: o.shotMeter, autoSubs: o.autoSubs, sliders: o.sliders, homeUniform: o.homeUni, awayUniform: o.awayUni,
    });
    app.startMatch(cfg, { theme: o.theme, label: a.historical ? 'Historical rules' : a.spectator ? 'Spectator' : 'Play Now' });
  };
  return h('div', { class: 'menu full' }, h('div', { class: 'page' },
    h('div', { class: 'row' }, back(app), h('h1', null, a.spectator ? 'Spectator' : a.historical ? 'Historical Rules Exhibition' : 'Play Now')),
    h('div', { class: 'sub' }, 'Choose the matchup and options. Rosters are generated, fictional student-athletes.'),
    h('div', { class: 'scroll' },
      preview,
      h('div', { class: 'cols', style: 'margin-top:14px' },
        h('div', { class: 'card' }, h('h2', null, 'Matchup'),
          select('Home', o.home, schoolOpts, v => { o.home = v; drawPreview(); }),
          select('Away', o.away, schoolOpts, v => { o.away = v; drawPreview(); }),
          select('You control', o.control, [['home', 'Home team'], ['away', 'Away team'], ['none', 'Nobody (spectate CPU vs CPU)']], v => { o.control = v; }),
          select('Home uniform', o.homeUni, [['home', 'Home'], ['away', 'Away'], ['alternate', 'Alternate']], v => { o.homeUni = v; }),
          select('Away uniform', o.awayUni, [['away', 'Away'], ['home', 'Home'], ['alternate', 'Alternate']], v => { o.awayUni = v; })),
        h('div', { class: 'card' }, h('h2', null, 'Game'),
          select('Difficulty', o.difficulty, DIFFS, v => { o.difficulty = v; }),
          select('Rules', o.rules, allRules().map(r => [r.id, r.name] as [string, string]), v => { o.rules = v; }),
          slider('Quarter length', o.minutes, 2, 8, 1, v => { o.minutes = v; }, v => `${v} min`),
          toggle('Shot meter', o.shotMeter, v => { o.shotMeter = v; }),
          toggle('Auto substitutions', o.autoSubs, v => { o.autoSubs = v; }),
          h('label', { class: 'field' }, h('span', null, 'Seed'), h('input', { type: 'number', value: o.seed, onchange: (e: Event) => { o.seed = Number((e.target as HTMLInputElement).value) || 1; } }))),
        h('div', { class: 'card' }, h('h2', null, 'Atmosphere'),
          slider('Attendance', o.crowd, 0.1, 1, 0.05, v => { o.crowd = v; }, v => `${Math.round(v * 100)}%`),
          select('Student section theme', o.theme, THEMES.map(t => [t, THEME_LABEL[t]] as [CrowdTheme, string]), v => { o.theme = v; }),
          btn('Gameplay sliders…', () => sliders.classList.toggle('hidden'), 'small'))),
      sliders,
      h('div', { class: 'row', style: 'margin-top:16px' }, h('div', { style: 'width:280px' }, btn('Tip Off ▸', start, 'primary'))))));
}

// ------------------------------------------------------------------ settings
/** Settings: graphics, camera, gameplay, audio, controls, accessibility. */
export function settingsScreen(app: App): HTMLElement {
  const s = app.settings;
  const apply = (): void => app.applySettings();
  const tabs = ['Graphics', 'Camera', 'Gameplay', 'Audio', 'Controls', 'Accessibility'];
  let tab = 'Graphics';
  const body = h('div', { class: 'scroll' });
  const tabBar = h('div', { class: 'tabs' });
  const draw = (): void => {
    mount(tabBar, tabs.map(t => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; draw(); } }, t)));
    if (tab === 'Graphics') mount(body, h('div', { class: 'card' },
      select('Quality', s.quality, [[0, 'Low'], [1, 'Medium'], [2, 'High']], v => { s.quality = v; apply(); }),
      toggle('Shadows', s.shadows, v => { s.shadows = v; apply(); }),
      select('Crowd density', s.crowdDensity, [[0, 'Low'], [1, 'Medium'], [2, 'Full']], v => { s.crowdDensity = v; apply(); }),
      slider('Render resolution', s.resolutionScale, 0.5, 1.5, 0.05, v => { s.resolutionScale = v; apply(); }, v => `${Math.round(v * 100)}%`),
      select('Frame cap', s.fpsCap, [[60, '60 FPS (display rate)'], [30, '30 FPS']], v => { s.fpsCap = v; apply(); }),
      toggle('Player name labels', s.showNames, v => { s.showNames = v; apply(); }),
      toggle('Performance / debug overlay', s.showDebug, v => { s.showDebug = v; apply(); }),
      h('div', { class: 'row', style: 'margin-top:8px' }, btn(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen', () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); setTimeout(draw, 300); }, 'small')),
      h('div', { class: 'note' }, 'Quality, crowd density and name labels apply from the next game. The window size is the browser window; fullscreen uses the display resolution, and Render resolution scales the 3D buffer.')));
    if (tab === 'Camera') mount(body, h('div', { class: 'card' },
      select('Default camera', s.camera, CAM_MODES.map(c => [c.id, c.label] as [CamMode, string]), v => { s.camera = v; apply(); }),
      slider('Zoom (distance)', s.camZoom, 0.6, 1.5, 0.05, v => { s.camZoom = v; apply(); }, v => v.toFixed(2)),
      slider('Height', s.camHeight, 0.5, 1.6, 0.05, v => { s.camHeight = v; apply(); }, v => v.toFixed(2)),
      h('div', { class: 'note' }, 'In game, C cycles cameras and V plays an instant replay of the last 6 seconds.')));
    if (tab === 'Gameplay') mount(body, h('div', { class: 'card' },
      select('Default difficulty', s.difficulty, DIFFS, v => { s.difficulty = v; apply(); }),
      slider('Quarter length', s.periodMinutes, 2, 8, 1, v => { s.periodMinutes = v; apply(); }, v => `${v} min`),
      toggle('Shot meter', s.shotMeter, v => { s.shotMeter = v; apply(); }),
      toggle('Auto substitutions for your team', s.autoSubs, v => { s.autoSubs = v; apply(); }),
      select('Game speed', s.gameSpeed, [[1, 'Normal'], [2, 'Fast (2x simulation)']], v => { s.gameSpeed = v; apply(); }),
      toggle('Autosave (season modes)', s.autosave, v => { s.autosave = v; apply(); }),
      h('h2', null, 'Default sliders'),
      Object.keys(tuning.sliders).map(k => slider(k.replace(/_/g, ' '), s.sliders[k] ?? 50, 0, 100, 1, v => { s.sliders[k] = v; apply(); }))));
    if (tab === 'Audio') mount(body, h('div', { class: 'card' },
      (['master', 'sfx', 'crowd', 'band', 'pa', 'commentary'] as const).map(k => slider(k === 'sfx' ? 'Sound effects' : k === 'pa' ? 'PA announcer' : k[0].toUpperCase() + k.slice(1), s.audio[k], 0, 1, 0.05, v => { s.audio[k] = v; apply(); }, v => `${Math.round(v * 100)}%`)),
      toggle('Spoken PA / commentary (browser speech voices)', s.audio.speech, v => { s.audio.speech = v; apply(); }),
      h('div', { class: 'note' }, 'All sounds are synthesised in the browser; nothing is sampled from real broadcasts. Spoken lines use your system\'s speech voices when available.')));
    if (tab === 'Controls') {
      const b = app.input.bindings;
      const rows = ACTIONS.map(a => h('tr', null,
        h('td', { class: 'l' }, a.label),
        h('td', { class: 'l' }, b.keys[a.id].join(', ') || '—', ' ', btn('Set key', () => capture(a.id, 'key'), 'small')),
        h('td', { class: 'l' }, b.pad[a.id].length ? b.pad[a.id].map(padName).join(', ') : '—', ' ', btn('Set button', () => capture(a.id, 'pad'), 'small'))));
      const capture = (a: Action, kind: 'key' | 'pad'): void => {
        app.toast(kind === 'key' ? 'Press a key…' : 'Press a controller button…', 3);
        app.input.capture = (code): void => {
          if (kind === 'key' && typeof code === 'string') b.keys[a] = [code];
          else if (kind === 'pad' && typeof code === 'number') b.pad[a] = [code];
          app.input.save(); draw();
        };
      };
      mount(body, h('div', { class: 'card' },
        h('div', { class: 'note' }, `Controller: ${app.input.padName || 'none detected (press a button on a connected Xbox or PlayStation controller)'}`),
        h('table', null, h('tr', null, h('th', { class: 'l' }, 'Action'), h('th', { class: 'l' }, 'Keyboard'), h('th', { class: 'l' }, 'Controller')), rows),
        h('div', { class: 'row', style: 'margin-top:10px' }, btn('Reset to defaults', () => { app.input.reset(); draw(); }, 'small')),
        h('div', { class: 'note' }, 'Left stick moves (relative to the camera). Mouse: menus only; on-court mouse control is not implemented.')));
    }
    if (tab === 'Accessibility') mount(body, h('div', { class: 'card' },
      slider('Text size', s.textScale, 0.85, 1.5, 0.05, v => { s.textScale = v; apply(); }, v => `${Math.round(v * 100)}%`),
      toggle('Colour-blind friendly meter and highlights (blue/orange)', s.colorblind, v => { s.colorblind = v; apply(); document.body.classList.toggle('cb', v); }),
      toggle('Reduce motion (no camera shake, no sliding graphics)', s.reduceMotion, v => { s.reduceMotion = v; apply(); document.body.classList.toggle('rm', v); }),
      toggle('Show controls hint in game', s.showHint, v => { s.showHint = v; apply(); }),
      h('div', { class: 'note warn' }, 'Not in this build: localisation (English only) and screen-reader support for the 3D view.')));
  };
  draw();
  return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('div', { class: 'row' }, back(app), h('h1', null, 'Settings')), tabBar, body));
}
const padName = (i: number): string => ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', 'View / Share', 'Menu / Options', 'L3', 'R3', 'D-up', 'D-down', 'D-left', 'D-right'][i] ?? `Button ${i}`;

// ------------------------------------------------------------------ team database
const RATING_KEYS = Object.keys(allSchools()[0].ratings) as (keyof School['ratings'])[];
/** Searchable database of every school and its program ratings. */
export function teamsScreen(app: App): HTMLElement {
  const f = { q: '', cls: 'all', region: 'all' };
  const list = h('tbody'); const detail = h('div', { class: 'card', style: 'min-width:360px;max-width:440px;overflow-y:auto' });
  const regions = [...new Set(allSchools().map(s => s.region))].sort();
  const show = (s: School): void => mount(detail,
    h('div', { style: `border-top:5px solid ${s.colors.primary};padding-top:6px` }),
    h('div', { style: 'font-size:22px;font-weight:900' }, `${s.name} ${s.mascot}`),
    h('div', { class: 'note' }, `${s.city} · ${s.region} · ${s.conference} · Class ${s.classification}`),
    h('div', { class: 'note' }, 'Verified: ', ...(['colors', 'conference', 'classification', 'venue'] as const).map(k => h('span', { class: `tag ${s.verified[k] ? 'ok' : 'est'}` }, `${k}${s.verified[k] ? '' : '?'}`))),
    h('div', { style: 'margin:6px 0' }, 'Colors ', h('span', { class: 'swatch', style: `background:${s.colors.primary}` }), h('span', { class: 'swatch', style: `background:${s.colors.secondary}` })),
    h('div', { class: 'note' }, `Venue: ${s.venue.name} — ${s.venue.archetype}, capacity ~${s.venue.capacity}${s.venue.capacity_verified ? '' : ' (estimate)'}`),
    h('div', { class: 'note' }, `Coach philosophy: pace ${s.coach.pace}, 3PT rate ${s.coach.three_point_rate}, pressure ${s.coach.pressure}, zone ${s.coach.zone_rate}, patience ${s.coach.patience}`),
    s.rivals.length ? h('div', { class: 'note' }, `Rivals: ${s.rivals.map(r => allSchools().find(x => x.id === r)?.name ?? r).join(', ')}`) : null,
    h('h2', null, 'Program ratings'), h('div', { class: 'note warn' }, s.ratings_source),
    h('table', null, RATING_KEYS.map(k => h('tr', null, h('td', { class: 'l' }, k.replace(/_/g, ' ')), h('td', null, s.ratings[k]), h('td', { style: 'width:120px' }, h('div', { class: 'bar' }, h('i', { style: `width:${s.ratings[k]}%` })))))));
  const draw = (): void => {
    const rows = schoolsSorted().filter(s => (f.cls === 'all' || s.classification === f.cls) && (f.region === 'all' || s.region === f.region) && (!f.q || `${s.name} ${s.city} ${s.mascot} ${s.conference}`.toLowerCase().includes(f.q.toLowerCase())));
    mount(list, rows.map(s => h('tr', { class: 'click', onclick: () => show(s), tabindex: '0', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') show(s); } },
      h('td', { class: 'l' }, h('span', { class: 'swatch', style: `background:${s.colors.primary}` }), ` ${s.name}`), h('td', { class: 'l' }, s.mascot), h('td', null, s.classification), h('td', { class: 'l' }, s.conference), h('td', null, s.ratings.overall))));
  };
  draw(); show(allSchools().find(s => s.id === 'glenbard-west')!);
  return h('div', { class: 'menu full' }, h('div', { class: 'page' },
    h('div', { class: 'row' }, back(app), h('h1', null, 'Team Database'), h('span', { class: 'note' }, `${allSchools().length} programs · ${dbSeason}`)),
    h('div', { class: 'row', style: 'margin:8px 0' },
      h('input', { type: 'search', placeholder: 'Search school, city, mascot, conference', style: 'width:320px', oninput: (e: Event) => { f.q = (e.target as HTMLInputElement).value; draw(); } }),
      select('Class', f.cls, [['all', 'All'], ['1A', '1A'], ['2A', '2A'], ['3A', '3A'], ['4A', '4A']], v => { f.cls = v; draw(); }),
      select('Region', f.region, [['all', 'All'], ...regions.map(r => [r, r] as [string, string])], v => { f.region = v; draw(); })),
    h('div', { class: 'row', style: 'flex:1;overflow:hidden;align-items:stretch' },
      h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, h('th', { class: 'l' }, 'School'), h('th', { class: 'l' }, 'Mascot'), h('th', null, 'Class'), h('th', { class: 'l' }, 'Conference'), h('th', null, 'OVR'))), list)),
      detail),
    h('div', { class: 'note', style: 'margin-top:6px' }, dbDisclaimer)));
}

// ------------------------------------------------------------------ saves
/** Save/load slots with import/export. */
export function savesScreen(app: App): HTMLElement {
  const body = h('div');
  const draw = (): void => mount(body, h('table', null,
    h('tr', null, h('th', { class: 'l' }, 'Slot'), h('th', { class: 'l' }, 'Save'), h('th', { class: 'l' }, 'Saved'), h('th', null, 'Size'), h('th', null, '')),
    listSlots().map(sl => h('tr', null, h('td', { class: 'l' }, sl.slot === 'auto' ? 'Autosave' : `Slot ${sl.slot}`), h('td', { class: 'l' }, sl.label), h('td', { class: 'l' }, sl.savedAt ? new Date(sl.savedAt).toLocaleString() : ''), h('td', null, sl.bytes ? `${Math.round(sl.bytes / 1024)} KB` : ''),
      h('td', null, sl.bytes ? [btn('Load', () => load(sl.slot), 'small'), ' ', btn('Export', () => { const f = readSave(sl.slot); if (f) exportSave(f); }, 'small'), ' ', btn('Delete', () => { if (confirm('Delete this save?')) { deleteSave(sl.slot); draw(); } }, 'small')] : '')))));
  const load = (slot: string): void => {
    const f = readSave(slot); if (!f) { app.toast('That save could not be read.'); return; }
    app.world = f.world; app.worldMode = f.mode; app.worldSlot = slot === 'auto' ? '1' : slot;
    app.go(f.mode === 'roadtostate' ? 'roadtostate' : f.mode === 'career' ? 'career' : 'dynasty', { loaded: true });
  };
  const importFile = h('input', { type: 'file', accept: '.json,application/json', onchange: async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return;
    try { const f = validate(JSON.parse(await file.text())); if (!f) throw new Error('not a Hardwood 27 save'); app.world = f.world; app.worldMode = f.mode; app.go(f.mode === 'roadtostate' ? 'roadtostate' : f.mode === 'career' ? 'career' : 'dynasty', { loaded: true }); }
    catch (err) { app.toast(`Import failed: ${(err as Error).message}`); }
  } });
  draw();
  return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('div', { class: 'row' }, back(app), h('h1', null, 'Saves')),
    h('div', { class: 'sub' }, 'Dynasty, Road to State and MyCareer files are stored in this browser (localStorage). Export a file to back it up or move it to another computer.'),
    h('div', { class: 'card' }, body), h('div', { class: 'row', style: 'margin-top:12px' }, h('label', { class: 'field' }, h('span', null, 'Import save file'), importFile))));
}

// ------------------------------------------------------------------ about
/** About, data sources and honest status. */
export function aboutScreen(app: App): HTMLElement {
  return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('div', { class: 'row' }, back(app), h('h1', null, 'About, Data & Credits')),
    h('div', { class: 'scroll' }, h('div', { class: 'cols' },
      h('div', { class: 'card' }, h('h2', null, 'What this is'),
        h('p', { class: 'note' }, 'Illinois Hardwood 27 is an independent, unofficial high-school basketball game. It is not affiliated with or endorsed by the IHSA, the NFHS, any school, conference or media outlet. School names, cities and colors are used descriptively; no school logos are reproduced — center-court marks, banners and uniforms are original designs.'),
        h('p', { class: 'note' }, 'Every player, coach and student is fictional and procedurally generated. No real student-athlete names, likenesses or personal data are used. Commentators, the PA announcer, the "Hardwood Wire" news outlet and social-media handles are fictional; no real reporter is quoted.')),
      h('div', { class: 'card' }, h('h2', null, 'Data honesty'),
        h('p', { class: 'note' }, dbDisclaimer),
        h('p', { class: 'note' }, 'Program ratings are game-balance estimates built from a hand-assigned program tier, venue type and capacity, plus deterministic variation. They never use demographic data. Each school marks which facts (colors, conference, class, venue) were checked against a source; see docs/data-verification.md.'),
        h('p', { class: 'note' }, 'Rules: NFHS basketball with IHSA modifications. The 35-second shot clock is the IHSA rule for varsity from 2026-27; the 2023-24 NFHS bonus change (two shots from the 5th team foul each quarter) is used. Sources are listed in data/match_rules.json and the docs.')),
      h('div', { class: 'card' }, h('h2', null, 'Built with'),
        h('p', { class: 'note' }, 'three.js (MIT) for 3D, TypeScript, Vite. Every model, texture, animation and sound is generated by code at load — no downloaded art or audio assets.')),
      h('div', { class: 'card' }, h('h2', null, 'Not in this build'),
        h('ul', { class: 'note' }, h('li', null, 'Student Manager mode'), h('li', null, 'Historical rosters/seasons (rules-era exhibitions only)'), h('li', null, 'Online play, a Windows installer or .exe (this is a browser game)'), h('li', null, 'Motion-captured animation (all animation is procedural)'), h('li', null, 'Localisation (English only)')))))));
}

// ------------------------------------------------------------------ pause
/** Pause menu with substitutions, strategy, box score and settings. */
export function pauseScreen(app: App): HTMLElement {
  const m = app.match!;
  const userTeam = m.teams.find(t => t.setup.control === 'user');
  const page = h('div', { class: 'page scroll' });
  const show = (what: string): void => {
    if (what === 'box') mount(page, boxScore(m));
    if (what === 'subs' && userTeam) {
      let out: MP | null = null;
      const draw = (): void => mount(page, h('h1', null, 'Substitutions'), h('div', { class: 'sub' }, 'Pick a player on the floor, then a bench player. Subs enter at the next dead ball (NFHS).'),
        h('table', null, h('tr', null, ['Player', 'Pos', 'OVR', 'Energy', 'Fouls', 'PTS', ''].map(x => h('th', { class: 'l' }, x))),
          userTeam.players.map(p => h('tr', { class: `${p.onCourt ? 'me' : ''} click`, onclick: () => {
            if (p.onCourt) { out = p; app.toast(`${p.name} out — choose who comes in`, 1.5); }
            else if (out) { m.requestSub(userTeam.idx, out, p); app.toast(`${p.name} will check in for ${out.name}`); out = null; draw(); }
          } }, h('td', { class: 'l' }, `${p.onCourt ? '● ' : ''}#${p.p.number} ${p.p.first} ${p.p.last}${userTeam.subQueue.some(([, i]) => i === p) ? ' (checking in)' : ''}`), h('td', { class: 'l' }, p.p.pos), h('td', { class: 'l' }, overall(p.p)),
            h('td', { class: 'l' }, h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(p.energy * 100)}%` }))), h('td', { class: 'l' }, p.fouls), h('td', { class: 'l' }, m.box.teams[userTeam.idx].players[p.p.id].pts), h('td', null, '')))));
      draw();
    }
    if (what === 'strategy' && userTeam) {
      mount(page, h('h1', null, 'Strategy'), h('div', { class: 'card' },
        select('Defense', userTeam.scheme, [['man', 'Man-to-man'], ['zone23', '2-3 zone'], ['zone32', '3-2 zone'], ['zone131', '1-3-1 zone']] as [Scheme, string][], v => { userTeam.scheme = v; }),
        toggle('Full-court press', userTeam.press, v => { userTeam.press = v; }),
        slider('Tempo', userTeam.tempo, 0, 100, 5, v => { userTeam.tempo = v; }, v => (v < 35 ? 'Slow' : v > 65 ? 'Push' : 'Normal')),
        btn('Call pick-and-roll next trip', () => { userTeam.calledPlay = 'pnr'; app.toast('Pick-and-roll called'); }, 'small'),
        h('div', { class: 'note' }, `Timeouts left: ${userTeam.timeouts}. Call one in game with T (only with the ball or at a dead ball).`)));
    }
    if (what === 'camera') mount(page, h('h1', null, 'Camera'), h('div', { class: 'card' },
      select('Camera', app.view!.cam.mode, CAM_MODES.map(c => [c.id, c.label] as [CamMode, string]), v => { app.view!.cam.mode = v; app.settings.camera = v; app.applySettings(); }),
      slider('Zoom', app.view!.cam.zoom, 0.6, 1.5, 0.05, v => { app.view!.cam.zoom = v; app.settings.camZoom = v; app.applySettings(); }),
      slider('Height', app.view!.cam.height, 0.5, 1.6, 0.05, v => { app.view!.cam.height = v; app.settings.camHeight = v; app.applySettings(); })));
    if (what === 'audio') mount(page, h('h1', null, 'Audio'), h('div', { class: 'card' },
      (['master', 'sfx', 'crowd', 'band', 'pa', 'commentary'] as const).map(k => slider(k, app.settings.audio[k], 0, 1, 0.05, v => { app.settings.audio[k] = v; app.applySettings(); }, v => `${Math.round(v * 100)}%`)),
      toggle('Spoken PA / commentary', app.settings.audio.speech, v => { app.settings.audio.speech = v; app.applySettings(); })));
    if (what === 'controls') mount(page, h('h1', null, 'Controls'), h('div', { class: 'card note', style: 'font-size:14px;line-height:1.8' },
      'Move: WASD / arrows / left stick · Sprint: Shift / RT · Shoot: hold Space / X(Square), release at the top of the jump (green band on the meter) · Drive to the rim and shoot for a layup; sprint + shoot near the rim for a dunk', h('br'),
      'Pass: J / A(Cross) toward the stick direction · Bounce pass: K / B(Circle) · Lob: U / Y(Triangle) · Dribble move: L / LT + direction (side = crossover, back = retreat, forward = hesitation)', h('br'),
      'Defense: switch J / Q / A · steal K / E / B · jump/block Space / F / X · Timeout: T / View · Camera: C · Replay: V · Pause: Esc / Menu'));
  };
  show(userTeam ? 'subs' : 'box');
  return h('div', { class: 'pause' }, h('div', { class: 'side' },
    h('div', { class: 'logo' }, h('div', { class: 'b', style: 'font-size:38px' }, 'Paused')),
    btn('Resume', () => app.setPaused(false), 'primary'),
    btn('Instant replay', () => { app.setPaused(false); if (app.view?.startReplay(6)) app.hud?.setReplay(true); }),
    userTeam ? btn('Substitutions', () => show('subs')) : null,
    userTeam ? btn('Strategy', () => show('strategy')) : null,
    userTeam ? btn(`Call timeout (${userTeam.timeouts})`, () => { if (m.callTimeout(userTeam.idx)) { app.setPaused(false); } else app.toast('You can only call timeout with the ball or at a dead ball.'); }) : null,
    btn('Box score', () => show('box')),
    btn('Camera', () => show('camera')),
    btn('Audio', () => show('audio')),
    btn('Controls', () => show('controls')),
    btn('Quit to menu', () => { const done = app.matchOpts?.onDone; if (done && !confirm('Quit this game? It will be simulated to the end instead.')) return; if (done) { simToEnd(m); done(m); } else app.go('title'); })),
  page);
}

/** Simulates the rest of a match at full speed (headless). */
export function simToEnd(m: Match): void {
  for (const t of m.teams) t.setup.control = 'cpu';
  for (let i = 0; i < 60 * 60 * 60 && m.phase !== 'final'; i++) m.step(1 / 60);
}

// ------------------------------------------------------------------ box score / postgame
/** Box score tables plus team comparison. */
export function boxScore(m: Match): HTMLElement {
  const names: Record<string, string> = {};
  for (const p of m.players) names[p.p.id] = `#${p.p.number} ${p.p.first} ${p.p.last}`;
  const team = (i: 0 | 1): HTMLElement => {
    const t = m.box.teams[i], s = m.teams[i].setup.school, tot = totals(t);
    const pct = (a: number, b: number): string => (b ? `${Math.round(100 * a / b)}%` : '—');
    return h('div', { class: 'card', style: `border-top:4px solid ${s.colors.primary};margin-bottom:12px` },
      h('div', { style: 'font-weight:900;font-size:18px' }, `${s.name} ${s.mascot} — ${teamPoints(t)}`),
      h('table', null, h('tr', null, ['Player', 'MIN', 'PTS', 'FG', '3PT', 'FT', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF', '+/-'].map(x => h('th', null, x))),
        m.teams[i].players.map(p => { const l = t.players[p.p.id]; return h('tr', null, h('td', { class: 'l' }, names[p.p.id], ' ', h('span', { class: 'note' }, `${p.p.pos} ${gradeLabel(p.p.grade)} ${fmtHeight(p.p.heightIn)}`)), h('td', null, Math.round(l.sec / 60)), h('td', null, l.pts), h('td', null, `${l.fgm}-${l.fga}`), h('td', null, `${l.tpm}-${l.tpa}`), h('td', null, `${l.ftm}-${l.fta}`), h('td', null, l.oreb), h('td', null, l.dreb), h('td', null, l.ast), h('td', null, l.stl), h('td', null, l.blk), h('td', null, l.tov), h('td', null, l.pf), h('td', null, l.pm > 0 ? `+${l.pm}` : l.pm)); }),
        h('tr', null, h('td', { class: 'l' }, h('b', null, 'Totals')), h('td', null, ''), h('td', null, tot.pts), h('td', null, `${tot.fgm}-${tot.fga} (${pct(tot.fgm, tot.fga)})`), h('td', null, `${tot.tpm}-${tot.tpa} (${pct(tot.tpm, tot.tpa)})`), h('td', null, `${tot.ftm}-${tot.fta} (${pct(tot.ftm, tot.fta)})`), h('td', null, tot.oreb), h('td', null, tot.dreb), h('td', null, tot.ast), h('td', null, tot.stl), h('td', null, tot.blk), h('td', null, tot.tov), h('td', null, tot.pf), h('td', null, ''))));
  };
  const adv = [advanced(m.box, 0), advanced(m.box, 1)];
  const ab = [abbrev(m.cfg.home.school), abbrev(m.cfg.away.school)];
  const line = (lab: string, f: (a: typeof adv[0], t: 0 | 1) => string): HTMLElement => h('tr', null, h('td', { class: 'l' }, lab), h('td', null, f(adv[1], 1)), h('td', null, f(adv[0], 0)));
  const tb = m.box.teams;
  const quarters = Math.max(tb[0].byPeriod.length, tb[1].byPeriod.length);
  return h('div', null,
    h('div', { class: 'cols' },
      h('div', { class: 'card' }, h('h2', null, 'Scoring by period'), h('table', null, h('tr', null, h('th', { class: 'l' }, ''), ...Array.from({ length: quarters }, (_, i) => h('th', null, i < m.rules.periods ? `${i + 1}` : `OT${i - m.rules.periods + 1}`)), h('th', null, 'T')),
        ([1, 0] as const).map(i => h('tr', null, h('td', { class: 'l' }, ab[i]), ...Array.from({ length: quarters }, (_, q) => h('td', null, tb[i].byPeriod[q] ?? 0)), h('td', null, h('b', null, teamPoints(tb[i]))))))),
      h('div', { class: 'card' }, h('h2', null, 'Team analytics'), h('table', null, h('tr', null, h('th', { class: 'l' }, ''), h('th', null, ab[1]), h('th', null, ab[0])),
        line('Possessions (est.)', a => a.poss.toFixed(0)), line('Off. rating', a => a.ortg.toFixed(1)), line('eFG%', a => `${(a.efg * 100).toFixed(1)}`), line('True shooting %', a => `${(a.ts * 100).toFixed(1)}`),
        line('AST/TO', a => a.astTo.toFixed(2)), line('Points in paint', (_, t) => String(tb[t].paint)), line('2nd-chance pts', (_, t) => String(tb[t].secondChance)), line('Fast-break pts', (_, t) => String(tb[t].fastBreak)), line('Bench pts', (_, t) => String(tb[t].bench)))),
      h('div', { class: 'card' }, h('h2', null, 'Shot chart'), shotChart(m))),
    team(1), team(0),
    btn('Export box score (CSV)', () => download(`box-${m.cfg.away.school.id}-at-${m.cfg.home.school.id}.csv`, boxToCsv(m.box, names)), 'small'));
}

function shotChart(m: Match): HTMLElement {
  const c = h('canvas', { width: 300, height: 290, class: 'shotchart' });
  const g = c.getContext('2d')!;
  const S = 6.2, ox = 150, oy = 270; // feet -> px, basket near the bottom
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
  g.strokeRect(ox - 6 * S, oy - 19 * S + 4.75 * S, 12 * S, 19 * S - 4.75 * S + 20);
  g.beginPath(); g.arc(ox, oy, 19.75 * S, Math.PI + 0.27, -0.27); g.stroke();
  g.beginPath(); g.arc(ox, oy, 0.75 * S, 0, Math.PI * 2); g.stroke();
  for (const [i, col] of [[0, m.cfg.home.school.colors.primary], [1, m.cfg.away.school.colors.primary]] as const) for (const s of m.box.teams[i].shots) {
    const x = ox + s.v * S, y = oy - (s.u - 5.25) * S * 0.98;
    g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    if (s.made) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); g.stroke(); } else { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
  }
  return h('div', null, c, h('div', { class: 'note' }, '● made  ✕ missed (both teams, folded onto one half court)'));
}

/** Postgame summary. */
export function postgameScreen(app: App, arg?: unknown): HTMLElement {
  const m = arg as Match;
  const [hs, as] = m.score();
  const w = hs > as ? m.cfg.home.school : m.cfg.away.school;
  // Player of the game: game score.
  let best = m.players[0], bv = -99;
  for (const p of m.players) { const l = m.box.teams[p.team].players[p.p.id]; const gs = l.pts + 0.4 * l.fgm - 0.7 * l.fga - 0.4 * (l.fta - l.ftm) + 0.7 * l.oreb + 0.3 * l.dreb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov; if (gs > bv) { bv = gs; best = p; } }
  const bl = m.box.teams[best.team].players[best.p.id];
  return h('div', { class: 'menu full' }, h('div', { class: 'page' },
    h('div', { class: 'row' }, h('h1', null, `Final: ${m.cfg.away.school.name} ${as}, ${m.cfg.home.school.name} ${hs}`)),
    h('div', { class: 'sub' }, `${w.name} wins${m.period > m.rules.periods ? ' in overtime' : ''}. Player of the game: ${best.p.first} ${best.p.last} (${bl.pts} pts, ${bl.oreb + bl.dreb} reb, ${bl.ast} ast).`),
    h('div', { class: 'scroll' }, boxScore(m)),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('div', { style: 'width:240px' }, btn('Main menu', () => app.go('title'), 'primary')), h('div', { style: 'width:240px' }, btn('Play again', () => app.go('playnow'))))));
}
