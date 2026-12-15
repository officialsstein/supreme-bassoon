// Season-mode screens: Dynasty hub, Road to State and MyCareer. They drive sim/season.ts and
// hand user games to the 3D match; results come back through the same box-score path.
import { type School, allSchools, school } from '../data/db';
import type { App } from '../game/app';
import { quickConfig } from '../match/setup';
import type { Match } from '../match/engine';
import type { CrowdTheme } from '../render/crowd';
import { THEMES } from '../render/crowd';
import { writeSave } from '../save/saves';
import { makePlayer, type Player, assignNumbers, fmtHeight, gradeLabel, overall, sortRoster } from '../sim/players';
import {
  type Bracket, type BracketGame, CLASSES, type ClassId, type Game, type World, advanceWeek, applyResult, effSchool, leaders, makeBracket, newWorld,
  nextBracketGame, offseason, rankings, recordBracket, rosterFor, simBracketGame, simBracketUntilUser, simWeek, standings, userGame,
} from '../sim/season';
import { makeRng, hashStr } from '../core/rng';
import { btn, h, mount, select, toggle } from './dom';
import { simToEnd } from './screens';

const nm = (id: string): string => allSchools().find(s => s.id === id)?.name ?? id;
const sch = (id: string): School => allSchools().find(s => s.id === id)!;
const rec = (w: World, id: string): string => { const r = w.records[id]; return r ? `${r.w}-${r.l}` : ''; };
const themeFor = (s: School, rival: boolean): CrowdTheme => (rival ? 'black-out' : THEMES[(hashStr(s.id) >>> 0) % THEMES.length]);
const back = (app: App): HTMLElement => h('button', { class: 'btn small', 'data-back': '1', onclick: () => app.go('title') }, '◂ Menu');

/** Starts a 3D game between two schools of the world, returning results to `done`. */
function playWorldGame(app: App, homeId: string, awayId: string, label: string, done: (m: Match) => void, neutral = false): void {
  const w = app.world!;
  const H = effSchool(w, sch(homeId)), A = effSchool(w, sch(awayId));
  const userHome = homeId === w.userSchool;
  const career = app.worldMode === 'career' ? (w.userRoster?.find(p => p.id.includes('-me-'))?.id) : undefined;
  const cfg = quickConfig({
    homeId, awayId, seed: hashStr(`${w.seed}:${w.year}:${label}:${homeId}`) >>> 0, difficulty: app.settings.difficulty, periodMinutes: app.settings.periodMinutes,
    homeControl: userHome ? 'user' : 'cpu', awayControl: userHome ? 'cpu' : 'user', homeRoster: rosterFor(w, H), awayRoster: rosterFor(w, A),
    crowd: neutral ? 0.95 : Math.min(1, 0.45 + H.ratings.community / 200 + H.ratings.student_section / 250), shotMeter: app.settings.shotMeter, autoSubs: app.settings.autoSubs,
    sliders: app.settings.sliders, userPid: career, neutral,
  });
  cfg.home.school = H; cfg.away.school = A; // dynasty rating changes affect home court, crowd and AI
  cfg.rivalry = H.rivals.includes(awayId) || A.rivals.includes(homeId) ? Math.max(H.ratings.rivalry_intensity, A.ratings.rivalry_intensity) / 100 : 0.2;
  app.startMatch(cfg, { theme: themeFor(H, cfg.rivalry > 0.5), label, onDone: done, pregame: { records: { [homeId]: rec(w, homeId), [awayId]: rec(w, awayId) }, documented: false } });
}

/** Saves the world into the current slot. */
function save(app: App): void {
  const err = writeSave(app.worldSlot, { mode: app.worldMode, label: app.saveLabel(), world: app.world! });
  app.toast(err ?? `Saved to slot ${app.worldSlot}`);
}

// ------------------------------------------------------------------ school picker
function schoolPicker(app: App, title: string, sub: string, onPick: (id: string, slot: string) => void, extra?: HTMLElement): HTMLElement {
  let cls: ClassId | 'all' = 'all', q = '', slot = '1';
  const list = h('div', { class: 'cols' });
  const draw = (): void => mount(list, [...allSchools()].filter(s => (cls === 'all' || s.classification === cls) && (!q || `${s.name} ${s.city}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .map(s => h('button', { class: 'btn', style: `border-left-color:${s.colors.primary}`, onclick: () => onPick(s.id, slot) }, `${s.name} ${s.mascot}`, h('small', null, `${s.classification} · ${s.conference} · OVR ${s.ratings.overall} · ${s.venue.name}`))));
  draw();
  return h('div', { class: 'menu full' }, h('div', { class: 'page' },
    h('div', { class: 'row' }, back(app), h('h1', null, title)), h('div', { class: 'sub' }, sub),
    h('div', { class: 'row' }, h('input', { type: 'search', placeholder: 'Search', oninput: (e: Event) => { q = (e.target as HTMLInputElement).value; draw(); } }),
      select('Class', cls, [['all', 'All'], ...CLASSES.map(c => [c, c] as [ClassId, string])], v => { cls = v; draw(); }),
      select('Save slot', slot, [['1', 'Slot 1'], ['2', 'Slot 2'], ['3', 'Slot 3']], v => { slot = v; })),
    extra ?? null,
    h('div', { class: 'scroll', style: 'margin-top:10px' }, list)));
}

// ------------------------------------------------------------------ dynasty
/** Dynasty: pick a program, or continue the loaded world. */
export function dynastyScreen(app: App, arg?: unknown): HTMLElement {
  const loaded = (arg as { loaded?: boolean } | undefined)?.loaded || (app.world && app.worldMode === 'dynasty');
  if (loaded && app.world) return dynastyHub(app);
  return schoolPicker(app, 'New Dynasty', 'Take over a program. You coach every game (or sim it); seasons roll into offseasons with graduation, progression and incoming freshmen.', (id, slot) => {
    app.world = newWorld(2027, id, (Math.random() * 1e9) >>> 0); app.worldMode = 'dynasty'; app.worldSlot = slot;
    app.autosave(); app.go('dynasty', { loaded: true });
  });
}

let hubTab = 'Home';
/** The season hub shared by Dynasty and MyCareer. */
export function dynastyHub(app: App): HTMLElement {
  const w = app.world!; const me = w.userSchool!; const S = effSchool(w, sch(me));
  const body = h('div', { class: 'scroll' });
  const tabsEl = h('div', { class: 'tabs' });
  const status = h('div', { class: 'sub' });
  const actions = h('div', { class: 'row', style: 'margin:6px 0 10px' });
  const tabs = ['Home', 'Schedule', 'Roster', 'Program', 'Rankings', 'Standings', 'State Series', 'News', 'Leaders', 'History'];
  const refresh = (): void => { app.autosave(); app.go(app.worldMode === 'career' ? 'career' : 'dynasty', { loaded: true }); };
  const ug = userGame(w);
  const bracket = w.brackets[sch(me).classification];
  const userBG = bracket ? simBracketPeek(w, bracket) : null;
  const rank = rankings(w, sch(me).classification, 999).findIndex(r => r.id === me) + 1;
  status.textContent = `${S.name} ${S.mascot} · ${w.year - 1}-${String(w.year).slice(2)} · ${w.phase === 'regular' ? `Week ${w.week}` : w.phase} · Record ${rec(w, me)} · Class ${S.classification} rank #${rank}`;
  // Actions by phase.
  const acts: HTMLElement[] = [];
  if (w.phase === 'preseason') acts.push(btn('Start season ▸', () => { advanceWeek(w); refresh(); }, 'primary small'));
  if (w.phase === 'regular') {
    if (ug) {
      const opp = ug.home === me ? ug.away : ug.home;
      acts.push(btn(`Play: ${ug.home === me ? 'vs' : 'at'} ${nm(opp)} ▸`, () => playWorldGame(app, ug.home, ug.away, ug.label ?? `Week ${w.week}`, m => { applyResult(w, ug, { box: m.box, score: m.score(), ot: Math.max(0, m.period - m.rules.periods) }, true); finishGame(app, m); }), 'primary small'));
      acts.push(btn('Sim this game', () => { simWeek(w, true); app.toast(resultText(w, ug)); refresh(); }, 'small'));
    } else acts.push(btn('Advance week ▸', () => { advanceWeek(w); refresh(); }, 'primary small'));
    acts.push(btn('Sim to postseason', () => { for (let i = 0; i < 30 && w.phase === 'regular'; i++) { simWeek(w, true); advanceWeek(w); } refresh(); }, 'small'));
  }
  if (w.phase === 'postseason' && bracket) {
    if (userBG) acts.push(btn(`Play ${bracket.rounds[userBG.round] ?? 'state series'}: vs ${nm(userBG.a === me ? userBG.b! : userBG.a!)} ▸`, () => playBracket(app, bracket, userBG), 'primary small'),
      btn('Sim this game', () => { simBracketGame(w, bracket, userBG); refresh(); }, 'small'));
    else acts.push(btn('Sim rest of the state series', () => { for (const c of CLASSES) { const b = w.brackets[c]!; for (let i = 0; i < 300; i++) { const g = nextBracketGame(b); if (!g) break; simBracketGame(w, b, g); } } refresh(); }, 'primary small'));
    if (CLASSES.every(c => w.brackets[c]?.champion)) acts.push(btn('Go to offseason ▸', () => { w.phase = 'offseason'; refresh(); }, 'primary small'));
  }
  if (w.phase === 'offseason') acts.push(btn('Run offseason (graduation, progression, freshmen) ▸', () => { const log = offseason(w); hubTab = 'Roster'; app.toast(`${log.length} roster moves — new season`); refresh(); }, 'primary small'));
  acts.push(btn('Save', () => save(app), 'small'));
  mount(actions, acts);

  const draw = (): void => {
    mount(tabsEl, tabs.map(t => h('button', { class: t === hubTab ? 'on' : '', onclick: () => { hubTab = t; draw(); } }, t)));
    switch (hubTab) {
      case 'Home': {
        const next = w.games.filter(g => !g.result && (g.home === me || g.away === me)).slice(0, 4);
        const last = w.games.filter(g => g.result && (g.home === me || g.away === me)).slice(-4).reverse();
        mount(body, h('div', { class: 'cols' },
          h('div', { class: 'card' }, h('h2', null, 'Up next'), next.length ? next.map(g => h('div', null, `Wk ${g.week}: ${g.home === me ? 'vs' : 'at'} ${nm(g.home === me ? g.away : g.home)} (${rec(w, g.home === me ? g.away : g.home)})`, g.kind !== 'nonconference' ? h('span', { class: 'tag' }, g.label ?? g.kind) : null)) : h('div', { class: 'note' }, 'No games left on the regular-season schedule.')),
          h('div', { class: 'card' }, h('h2', null, 'Recent'), last.map(g => h('div', null, resultText(w, g)))),
          h('div', { class: 'card' }, h('h2', null, 'Feed'), w.news.slice(-6).reverse().map(newsItem))));
        break;
      }
      case 'Schedule': mount(body, h('table', null, h('tr', null, ['Wk', 'Opponent', 'Type', 'Result'].map(x => h('th', { class: 'l' }, x))),
        w.games.filter(g => g.home === me || g.away === me).map(g => h('tr', null, h('td', { class: 'l' }, g.week), h('td', { class: 'l' }, `${g.home === me ? 'vs' : 'at'} ${nm(g.home === me ? g.away : g.home)}`), h('td', { class: 'l' }, g.label ?? g.kind), h('td', { class: 'l' }, g.result ? resultText(w, g, true) : ''))))); break;
      case 'Roster': {
        const roster = rosterFor(w, S);
        mount(body, h('table', null, h('tr', null, ['#', 'Name', 'Pos', 'Yr', 'Ht', 'Wt', 'OVR', 'POT', 'SPD', 'HND', 'PAS', '3PT', 'MID', 'CLS', 'DEF', 'REB', 'GPA', 'PPG', 'From'].map(x => h('th', { class: 'l' }, x))),
          roster.map(p => { const st = w.playerStats[p.id]; return h('tr', { class: p.id.includes('-me-') ? 'me' : '' }, h('td', { class: 'l' }, p.number), h('td', { class: 'l' }, `${p.first} ${p.last}`), h('td', { class: 'l' }, p.pos), h('td', { class: 'l' }, gradeLabel(p.grade)), h('td', { class: 'l' }, fmtHeight(p.heightIn)), h('td', { class: 'l' }, p.weightLb),
            h('td', { class: 'l' }, h('b', null, overall(p))), h('td', { class: 'l' }, p.r.potential), h('td', { class: 'l' }, p.r.speed), h('td', { class: 'l' }, p.r.handle), h('td', { class: 'l' }, p.r.passing), h('td', { class: 'l' }, p.r.three), h('td', { class: 'l' }, p.r.mid), h('td', { class: 'l' }, p.r.close), h('td', { class: 'l' }, Math.round((p.r.perim_d + p.r.post_d) / 2)), h('td', { class: 'l' }, p.r.dreb),
            h('td', { class: `l ${p.gpa < 2 ? 'warn' : ''}` }, p.gpa.toFixed(2)), h('td', { class: 'l' }, st ? (st.pts / st.gp).toFixed(1) : '—'), h('td', { class: 'l' }, p.hometown)); })),
          h('div', { class: 'note' }, 'Players are fictional. GPA under 2.0 is flagged as an eligibility risk; academic support ratings move GPA each offseason. College interest is shown at graduation.'));
        break;
      }
      case 'Program': {
        const base = sch(me);
        mount(body, h('div', { class: 'card' }, h('div', { class: 'note warn' }, base.ratings_source),
          h('table', null, h('tr', null, h('th', { class: 'l' }, 'Rating'), h('th', null, 'Now'), h('th', null, 'Change'), h('th', { class: 'l' }, 'What it does in game')),
            (Object.keys(S.ratings) as (keyof School['ratings'])[]).map(k => { const d = S.ratings[k] - base.ratings[k]; return h('tr', null, h('td', { class: 'l' }, k.replace(/_/g, ' ')), h('td', null, S.ratings[k]), h('td', null, d ? (d > 0 ? `+${d}` : d) : ''), h('td', { class: 'l note' }, RATING_EFFECT[k])); }))));
        break;
      }
      case 'Rankings': {
        let cls: ClassId | 'all' = sch(me).classification;
        const t = h('div');
        const d2 = (): void => mount(t, h('table', null, h('tr', null, ['#', 'School', 'Class', 'Record', 'Rating'].map(x => h('th', { class: 'l' }, x))),
          rankings(w, cls, 25).map((r, i) => h('tr', { class: r.id === me ? 'me' : '' }, h('td', { class: 'l' }, i + 1), h('td', { class: 'l' }, nm(r.id)), h('td', { class: 'l' }, sch(r.id).classification), h('td', { class: 'l' }, `${r.rec.w}-${r.rec.l}`), h('td', { class: 'l' }, Math.round(r.elo))))));
        d2();
        mount(body, select('Class', cls, [['all', 'All classes'], ...CLASSES.map(c => [c, c] as [ClassId, string])], v => { cls = v; d2(); }), h('div', { class: 'note' }, 'Computer rankings from game results (Elo with home court and margin), not a media poll.'), t);
        break;
      }
      case 'Standings': mount(body, h('h2', null, S.conference), h('table', null, h('tr', null, ['School', 'Conf', 'Overall', 'PF', 'PA', 'Streak'].map(x => h('th', { class: 'l' }, x))),
        standings(w, S.conference).map(r => h('tr', { class: r.id === me ? 'me' : '' }, h('td', { class: 'l' }, nm(r.id)), h('td', { class: 'l' }, `${r.rec.cw}-${r.rec.cl}`), h('td', { class: 'l' }, `${r.rec.w}-${r.rec.l}`), h('td', { class: 'l' }, r.rec.pf), h('td', { class: 'l' }, r.rec.pa), h('td', { class: 'l' }, r.rec.streak > 0 ? `W${r.rec.streak}` : r.rec.streak < 0 ? `L${-r.rec.streak}` : ''))))); break;
      case 'State Series': {
        let cls: ClassId = sch(me).classification;
        const t = h('div');
        const d2 = (): void => { const b = w.brackets[cls]; mount(t, b ? bracketView(b, me) : h('div', { class: 'note' }, 'The state series bracket is drawn when the regular season ends.')); };
        d2(); mount(body, select('Class', cls, CLASSES.map(c => [c, c] as [ClassId, string]), v => { cls = v; d2(); }), t);
        break;
      }
      case 'News': mount(body, w.news.slice().reverse().slice(0, 80).map(newsItem)); break;
      case 'Leaders': mount(body, h('table', null, h('tr', null, ['Player', 'School', 'GP', 'PPG'].map(x => h('th', { class: 'l' }, x))),
        leaders(w, 20).map(l => { const s = allSchools().find(x => l.pid.startsWith(x.id)); const p = s ? rosterFor(w, s).find(x => x.id === l.pid) : undefined; return h('tr', null, h('td', { class: 'l' }, p ? `${p.first} ${p.last}` : l.pid), h('td', { class: 'l' }, s?.name ?? ''), h('td', { class: 'l' }, l.gp), h('td', { class: 'l' }, l.ppg.toFixed(1))); }))); break;
      case 'History': mount(body, w.history.length ? h('table', null, h('tr', null, ['Season', 'Your record', ...CLASSES.map(c => `${c} champion`)].map(x => h('th', { class: 'l' }, x))),
        w.history.map(y => h('tr', null, h('td', { class: 'l' }, `${y.year - 1}-${String(y.year).slice(2)}`), h('td', { class: 'l' }, y.userRecord ?? ''), ...CLASSES.map(c => h('td', { class: 'l' }, y.champions[c] ? nm(y.champions[c]) : ''))))) : h('div', { class: 'note' }, 'Completed seasons appear here.')); break;
    }
  };
  draw();
  return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('div', { class: 'row' }, back(app), h('h1', null, app.worldMode === 'career' ? 'MyCareer' : 'Dynasty')), status, actions, tabsEl, body));
}

function simBracketPeek(w: World, b: Bracket): BracketGame | null {
  if (b.champion && (!b.third || b.third.winner)) return null;
  return simBracketUntilUser(w, b);
}

function playBracket(app: App, b: Bracket, g: BracketGame): void {
  const w = app.world!;
  const neutral = g.round >= b.rounds.length - 2;
  playWorldGame(app, g.a!, g.b!, `Class ${b.cls} ${g === b.third ? 'Third Place' : b.rounds[g.round]}${neutral ? ' · State Finals, Champaign (neutral)' : ''}`, m => {
    const [hs, as] = m.score();
    recordBracket(w, b, g, hs, as, m.box, Math.max(0, m.period - m.rules.periods));
    finishGame(app, m);
  }, neutral);
}

/** After a world game: autosave and show the postgame with a return to the hub. */
function finishGame(app: App, m: Match): void {
  app.autosave();
  app.go('postgame', m);
  const cont = btn('Continue ▸', () => app.go(app.worldMode === 'roadtostate' ? 'roadtostate' : app.worldMode === 'career' ? 'career' : 'dynasty', { loaded: true }), 'primary');
  const row = app.ui.querySelector('.row:last-child'); if (row) mount(row as HTMLElement, h('div', { style: 'width:260px' }, cont));
}

function resultText(w: World, g: Game, short = false): string {
  if (!g.result) return '';
  const me = w.userSchool;
  const [hs, as] = g.result.score;
  const mine = g.home === me ? hs : g.away === me ? as : Math.max(hs, as), theirs = g.home === me ? as : g.away === me ? hs : Math.min(hs, as);
  const wl = me && (g.home === me || g.away === me) ? (mine > theirs ? 'W' : 'L') : '';
  if (short) return `${wl} ${mine}-${theirs}${g.result.ot ? ' OT' : ''}${g.result.played ? '' : ' (sim)'}`;
  return `${wl} ${nm(g.away)} ${as} @ ${nm(g.home)} ${hs}${g.result.ot ? ' (OT)' : ''}`;
}

function newsItem(n: World['news'][number]): HTMLElement {
  return h('div', { class: `news ${n.kind}` }, n.text, h('small', null, `${n.author}${n.week ? ` · week ${n.week}` : ''}`));
}

/** Bracket rendering (rounds left to right). */
export function bracketView(b: Bracket, me: string | null, maxRounds = 6): HTMLElement {
  const first = Math.max(0, b.rounds.length - maxRounds);
  const rounds = b.rounds.map((name, r) => ({ name, r, games: b.games.filter(g => g.round === r) })).slice(first);
  const line = (id: string | null, seed: number, win: string | null, score?: number): HTMLElement =>
    h('div', { class: `${win && id === win ? 'w' : win ? 'lo' : ''} ${id === me ? 'me' : ''}` }, h('span', null, id ? `${seed ? `(${seed}) ` : ''}${nm(id)}` : 'TBD'), h('span', null, score ?? ''));
  return h('div', null,
    first > 0 ? h('div', { class: 'note' }, `Showing the last ${maxRounds} rounds of ${b.rounds.length}; earlier rounds: ${b.rounds.slice(0, first).join(', ')} (${b.games.filter(g => g.round < first && g.winner).length} played).`) : null,
    h('div', { class: 'bracket' }, rounds.map(R => h('div', { class: 'round' }, h('h3', null, R.name),
      R.games.map(g => h('div', { class: 'bg' }, line(g.a, g.seedA, g.winner, g.score?.[0]), line(g.b, g.seedB, g.winner, g.score?.[1])))))),
    b.third ? h('div', { style: 'max-width:240px;margin-top:8px' }, h('div', { class: 'note' }, 'Third place'), h('div', { class: 'bg' }, line(b.third.a, 0, b.third.winner, b.third.score?.[0]), line(b.third.b, 0, b.third.winner, b.third.score?.[1]))) : null,
    b.champion ? h('h2', null, `Champion: ${nm(b.champion)}`) : null,
    h('div', { class: 'note' }, 'Seeding is statewide by rating with byes to a power of two. The real IHSA assigns schools to regional and sectional sites geographically; that assignment is not modeled.'));
}

// ------------------------------------------------------------------ road to state
/** Road to State: jump straight into an IHSA-style state series with your school. */
export function roadToStateScreen(app: App, arg?: unknown): HTMLElement {
  const loaded = (arg as { loaded?: boolean } | undefined)?.loaded;
  const w = app.world;
  if (loaded && w && app.worldMode === 'roadtostate' && w.userSchool) {
    const me = w.userSchool, cls = sch(me).classification, b = w.brackets[cls]!;
    const g = simBracketPeek(w, b);
    const done = !g;
    const out = h('div', null);
    const eliminated = !g && b.champion !== me;
    return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('div', { class: 'row' }, back(app), h('h1', null, `Road to State — Class ${cls}`)),
      h('div', { class: 'sub' }, done ? (b.champion === me ? `STATE CHAMPIONS! ${nm(me)} wins Class ${cls}.` : eliminated ? `${nm(me)}'s run is over. ${b.champion ? `Champion: ${nm(b.champion)}.` : ''}` : '') : `Next: ${b.rounds[g.round] ?? 'Third place'} vs ${nm(g.a === me ? g.b! : g.a!)}`),
      h('div', { class: 'row', style: 'margin-bottom:10px' },
        g ? btn('Play ▸', () => playBracket(app, b, g), 'primary small') : null,
        g ? btn('Sim game', () => { simBracketGame(w, b, g); app.autosave(); app.go('roadtostate', { loaded: true }); }, 'small') : null,
        done && !b.champion ? btn('Sim to the end', () => { for (let i = 0; i < 300; i++) { const x = nextBracketGame(b); if (!x) break; simBracketGame(w, b, x); } app.go('roadtostate', { loaded: true }); }, 'small') : null,
        btn('Save', () => save(app), 'small')),
      h('div', { class: 'scroll' }, bracketView(b, me)), out));
  }
  // Setup: pick school, seeding mode.
  let manual = false;
  const extra = h('div', null, toggle('Manual seeding (reorder the seeds before the draw)', false, v => { manual = v; }));
  return schoolPicker(app, 'Road to State', 'Pick a school. Its class bracket is drawn from every school in that class, seeded from program strength, and you play your way from the first round to the state final.', (id, slot) => {
    const nw = newWorld(2027, id, (Math.random() * 1e9) >>> 0);
    nw.phase = 'postseason'; nw.week = 15;
    const cls = sch(id).classification;
    for (const c of CLASSES) nw.brackets[c] = makeBracket(nw, c);
    app.world = nw; app.worldMode = 'roadtostate'; app.worldSlot = slot;
    if (manual) { app.ui.replaceChildren(seedEditor(app, cls)); return; }
    app.autosave(); app.go('roadtostate', { loaded: true });
  }, extra);
}

function seedEditor(app: App, cls: ClassId): HTMLElement {
  const w = app.world!; const seeds = [...w.brackets[cls]!.seeds];
  const list = h('tbody');
  const draw = (): void => mount(list, seeds.map((id, i) => h('tr', { class: id === w.userSchool ? 'me' : '' }, h('td', { class: 'l' }, i + 1), h('td', { class: 'l' }, nm(id)), h('td', null,
    btn('▲', () => { if (i > 0) { [seeds[i - 1], seeds[i]] = [seeds[i], seeds[i - 1]]; draw(); } }, 'small'), ' ', btn('▼', () => { if (i < seeds.length - 1) { [seeds[i + 1], seeds[i]] = [seeds[i], seeds[i + 1]]; draw(); } }, 'small')))));
  draw();
  return h('div', { class: 'menu full' }, h('div', { class: 'page' }, h('h1', null, `Seed Class ${cls}`), h('div', { class: 'sub' }, 'Move schools up or down, then draw the bracket.'),
    h('div', { class: 'row' }, h('div', { style: 'width:240px' }, btn('Draw bracket ▸', () => { w.brackets[cls] = makeBracket(w, cls, seeds); app.autosave(); app.go('roadtostate', { loaded: true }); }, 'primary'))),
    h('div', { class: 'scroll' }, h('table', null, list))));
}

// ------------------------------------------------------------------ MyCareer
/** MyCareer (early): create one fictional player, join a program, control only him in games. */
export function careerScreen(app: App, arg?: unknown): HTMLElement {
  const loaded = (arg as { loaded?: boolean } | undefined)?.loaded || (app.world && app.worldMode === 'career');
  if (loaded && app.world) return dynastyHub(app);
  const o = { first: 'Alex', last: 'Rivera', pos: 'PG' as Player['pos'], height: 74 };
  const extra = h('div', { class: 'card', style: 'margin-top:8px' }, h('div', { class: 'note' }, 'Create your (fictional) player, then pick the school he enrolls at as a freshman. In games you control only him; the CPU plays everyone else.'),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', null, 'First'), h('input', { type: 'text', value: o.first, maxLength: 14, oninput: (e: Event) => { o.first = (e.target as HTMLInputElement).value || 'Alex'; } })),
      h('label', { class: 'field' }, h('span', null, 'Last'), h('input', { type: 'text', value: o.last, maxLength: 16, oninput: (e: Event) => { o.last = (e.target as HTMLInputElement).value || 'Rivera'; } })),
      select('Position', o.pos, [['PG', 'PG'], ['SG', 'SG'], ['SF', 'SF'], ['PF', 'PF'], ['C', 'C']], v => { o.pos = v; }),
      select('Height', o.height, Array.from({ length: 16 }, (_, i) => [68 + i, fmtHeight(68 + i)] as [number, string]), v => { o.height = v; })),
    h('div', { class: 'note warn' }, 'Early version: season stats, progression, college interest and the full season/state series work; career-specific story beats, practice and skill points are not built yet.'));
  return schoolPicker(app, 'MyCareer', 'Pick your high school.', (id, slot) => {
    const w = newWorld(2027, id, (Math.random() * 1e9) >>> 0);
    const s = sch(id);
    const me = makePlayer(makeRng(w.seed), s, o.pos, 9, s.ratings.roster * 0.75 + 4, `${id}-me-${w.seed}`);
    me.first = o.first.slice(0, 14); me.last = o.last.slice(0, 16); me.heightIn = o.height; me.number = -1;
    const roster = w.userRoster!.filter(p => p.grade !== 9).slice(0, 12);
    roster.push(me); assignNumbers(makeRng(w.seed + 1), roster);
    w.userRoster = sortRoster(roster);
    app.world = w; app.worldMode = 'career'; app.worldSlot = slot;
    app.autosave(); app.go('career', { loaded: true });
  }, extra);
}

/** Rating -> in-game effect (shown on the Program tab; also docs/game/program-ratings.md). */
export const RATING_EFFECT: Record<keyof School['ratings'], string> = {
  overall: 'Preseason rating (Elo start), offseason drift',
  roster: 'Talent level of generated rosters',
  offense: 'Quick-sim shot quality for this program',
  defense: 'Quick-sim shot quality allowed',
  coaching: 'Team strength in simulated games',
  development: 'Offseason player growth',
  tradition: 'Preseason rating; freshman pipeline; grows with wins',
  history: 'Freshman pipeline; grows with titles (banners)',
  facilities: 'Offseason skill growth (practice facilities); improved by boosters',
  weight_room: 'Strength/athletic growth and weight gain',
  training: 'Athletic growth in the offseason',
  academic_support: 'GPA drift (eligibility)',
  academic_environment: 'GPA drift (eligibility)',
  community: 'Home attendance',
  student_section: 'Home attendance and crowd energy',
  home_court: 'Home-court advantage in sim',
  boosters: 'Chance of facility/weight-room upgrades',
  stability: 'Coaching carousel: chance a coach leaves',
  media: 'News coverage; college exposure',
  recruiting_exposure: 'College interest for your seniors',
  youth: 'Quality of incoming freshmen',
  schedule_difficulty: 'Strength of non-conference opponents',
  culture: 'IQ / consistency growth',
  rivalry_intensity: 'Rivalry-game crowd and theme',
};
void school;
