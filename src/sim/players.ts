// Fictional student-athletes. No real minors, no personal data: names are combined from
// generic lists, hometowns come from the school's own area, ratings from program ratings.
import { type Rng, chance, irange, normal, pick, range } from '../core/rng';
import type { School } from '../data/db';

/** Player ratings, 25-99. */
export interface PlayerRatings {
  speed: number; accel: number; strength: number; vertical: number; stamina: number;
  handle: number; passing: number; close: number; mid: number; three: number; ft: number;
  layup: number; dunk: number; perim_d: number; post_d: number; steal: number; block: number;
  oreb: number; dreb: number; iq: number; consistency: number; potential: number;
}
export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
/** Appearance parameters for the procedural 3D model. */
export interface PlayerLook {
  skin: number; hair: number; hairColor: number; build: number; headband: boolean;
  armSleeve: 0 | 1 | -1; legSleeve: boolean; kneeSleeve: boolean; tape: boolean; sockHeight: number; shoe: number;
}
/** A fictional player. */
export interface Player {
  id: string; first: string; last: string; number: number; grade: 9 | 10 | 11 | 12; pos: Position;
  heightIn: number; weightLb: number; wingspanIn: number; hometown: string;
  r: PlayerRatings; look: PlayerLook; morale: number;
  /** Fictional college interest: list of offers by level. */
  offers: string[];
  /** Season and career stat lines live in sim/stats; this tracks academic eligibility. */
  gpa: number;
}

const FIRST = ['Aaron','Adrian','Aiden','Alex','Andre','Anthony','Ben','Blake','Brandon','Brendan','Caleb','Cameron','Carlos','Carter','Chris','Cole','Connor','Darius','David','Deon','Derek','Diego','Dominic','Drew','Dylan','Elijah','Eli','Emmanuel','Eric','Ethan','Evan','Gabe','Grant','Hassan','Henry','Isaiah','Ivan','Jack','Jacob','Jalen','Jamal','James','Jason','Javier','Jaylen','Jordan','Josh','Julian','Justin','Kai','Kevin','Kyle','Lamar','Leo','Liam','Logan','Lucas','Luis','Malik','Marcus','Mario','Mason','Matt','Max','Micah','Miles','Mohammed','Nate','Nick','Noah','Omar','Owen','Patrick','Quinn','Rashad','Ryan','Sam','Sean','Seth','Terrell','Theo','Tommy','Trevor','Tyler','Victor','Will','Xavier','Zach','Andrzej','Mateo','Kenji','Arjun','Nikola','Tomas','Darnell','Keegan','Ruben','Isaac','Jonah'];
const LAST = ['Adams','Allen','Alvarez','Anderson','Baker','Banks','Bell','Brooks','Brown','Bryant','Burke','Campbell','Carter','Castillo','Chen','Clark','Coleman','Collins','Cooper','Cruz','Davis','Diaz','Dixon','Doyle','Edwards','Ellis','Evans','Fischer','Fleming','Flores','Foster','Garcia','Gibson','Gomez','Graham','Grant','Green','Hall','Harris','Hayes','Henderson','Hill','Holmes','Howard','Hughes','Jackson','James','Jenkins','Johnson','Jones','Kelly','Kim','Kowalski','Lee','Lewis','Lopez','Marshall','Martin','Martinez','McCarthy','Miller','Mitchell','Moore','Morgan','Murphy','Nguyen','Nowak','O\'Brien','Owens','Parker','Patel','Perez','Peterson','Phillips','Price','Ramirez','Reed','Reyes','Richardson','Rivera','Roberts','Robinson','Rogers','Ross','Russell','Sanders','Schultz','Scott','Simmons','Smith','Stewart','Sullivan','Taylor','Thomas','Thompson','Turner','Walker','Ward','Washington','Watson','White','Williams','Wilson','Wright','Young','Zielinski'];

/** Nearby communities per region; the school's own city is always weighted most. */
const REGION_TOWNS: Record<string, string[]> = {
  'West Suburbs': ['Glen Ellyn','Lombard','Wheaton','Downers Grove','Lisle','Naperville','Elmhurst','Villa Park','Hinsdale','Western Springs','La Grange','Oak Brook','Westmont','Clarendon Hills','Darien','Woodridge','Aurora','Warrenville','Carol Stream','Glendale Heights','Bloomingdale','Addison','Oak Park','River Forest','Maywood','Bellwood'],
  'North Shore': ['Winnetka','Wilmette','Kenilworth','Northbrook','Glenview','Evanston','Skokie','Highland Park','Deerfield','Lake Forest','Lincolnshire','Buffalo Grove','Park Ridge','Des Plaines','Niles','Arlington Heights','Mount Prospect','Palatine','Barrington','Libertyville','Gurnee','Rolling Meadows','Morton Grove'],
  'Chicago Public League': ['Chatham','Bronzeville','Hyde Park','Kenwood','Beverly','Morgan Park','Englewood','Austin','Garfield Park','Humboldt Park','Logan Square','Lincoln Park','Lakeview','North Center','Edgewater','Rogers Park','Archer Heights','Brighton Park','Pilsen','South Shore','Auburn Gresham','Roseland','Jefferson Park','Portage Park','Ashburn'],
  'Chicago Catholic': ['Beverly','Mount Greenwood','Oak Lawn','Evergreen Park','Burbank','Chicago Ridge','Orland Park','Bridgeport','Lincoln Park','Edison Park','Niles','Oak Park','Elmwood Park','La Grange','Hinsdale','Western Springs','Homewood','Tinley Park','Naperville','Wilmette','Hyde Park','Chatham'],
  'South Suburbs': ['Homewood','Flossmoor','Olympia Fields','Harvey','Dolton','Chicago Heights','Park Forest','Richton Park','Matteson','Country Club Hills','Hazel Crest','Oak Lawn','Frankfort','Mokena','New Lenox','Lockport','Homer Glen','Joliet','Shorewood','Bolingbrook','Romeoville','Tinley Park','Lansing'],
  'Central Illinois': ['Normal','Bloomington','Peoria','Peoria Heights','East Peoria','Washington','Metamora','Germantown Hills','Champaign','Savoy','Urbana','Springfield','Chatham','Rochester','Decatur','Forsyth','Danville','Mahomet','Pontiac','Morton','Eureka','Monticello'],
  'Western Illinois': ['Moline','Rock Island','East Moline','Milan','Silvis','Coal Valley','Quincy','Macomb','Galesburg','Taylor Ridge','Annawan','Geneseo'],
  'Metro East': ['Edwardsville','Glen Carbon','Belleville','Swansea','Shiloh','O\'Fallon','Collinsville','Maryville','East St. Louis','Cahokia Heights','Fairview Heights','Granite City','Madison','Troy'],
  'Northern Illinois': ['Rockford','Loves Park','Machesney Park','Cherry Valley','DeKalb','Sycamore','Maple Park','Elburn','Sugar Grove','Geneva','Batavia','St. Charles','Wayne','Yorkville','Galena','Lena','Byron','Seneca','Scales Mound'],
  'Southern Illinois': ['Teutopolis','Effingham','Pinckneyville','Nashville','Breese','Carlyle','Okawville','Paris','Robinson','Olney','Mount Vernon','Du Quoin'],
};
const PRIVATE_CONFS = ['Catholic League', 'East Suburban Catholic', 'Independent'];

/** Is this a private/parochial school (wider geographic draw)? */
export function isPrivate(s: School): boolean {
  return PRIVATE_CONFS.includes(s.conference) || s.venue.archetype === 'catholic';
}

/** Picks a plausible hometown: public schools draw mostly from their own city. */
export function hometownFor(rng: Rng, s: School): string {
  const towns = REGION_TOWNS[s.region] ?? [s.city];
  const own = isPrivate(s) ? 0.3 : 0.72;
  if (chance(rng, own)) return s.city === 'Chicago' ? `Chicago (${pick(rng, towns)})` : s.city;
  const t = pick(rng, towns);
  return s.region === 'Chicago Public League' ? `Chicago (${t})` : t;
}

const clampR = (v: number): number => Math.max(25, Math.min(99, Math.round(v)));
const POS_HEIGHT: Record<Position, [number, number]> = { PG: [70, 2.2], SG: [73, 2.2], SF: [76, 2.0], PF: [78, 1.8], C: [80, 2.0] };

/**
 * Creates one fictional player.
 * @param quality 0-99 program-driven talent level (roster/youth ratings).
 * @example const p = makePlayer(rng, school, 'PG', 11, 72, 'p1');
 */
export function makePlayer(rng: Rng, s: School, pos: Position, grade: 9 | 10 | 11 | 12, quality: number, id: string): Player {
  const [hMean, hSd] = POS_HEIGHT[pos];
  // Younger players are shorter on average; they grow in the offseason.
  const heightIn = Math.round(Math.max(64, Math.min(85, normal(rng, hMean - (12 - grade) * 0.6, hSd))));
  const wingspanIn = Math.round(heightIn + normal(rng, 2, 1.6));
  const weightLb = Math.round(normal(rng, 95 + heightIn * 1.15 + (grade - 9) * 6, 12));
  const gradeAdj = (grade - 12) * 4.5; // seniors are more developed
  const q = (m: number, sd = 7): number => clampR(normal(rng, quality + gradeAdj + m, sd));
  const tall = (heightIn - 74) / 6; // -1 short guard .. +1 big
  const r: PlayerRatings = {
    speed: q(6 - tall * 9), accel: q(6 - tall * 8), strength: q(-4 + tall * 9 + (grade - 9) * 2),
    vertical: q(0), stamina: q(2), handle: q(4 - tall * 12), passing: q(2 - tall * 8),
    close: q(2 + tall * 6), mid: q(-2), three: q(-3 - tall * 9), ft: q(-1, 9),
    layup: q(3), dunk: clampR(q(-22 + tall * 16) - (heightIn < 73 ? 15 : 0)),
    perim_d: q(-1 - tall * 5), post_d: q(-3 + tall * 10), steal: q(-2 - tall * 5), block: q(-8 + tall * 15),
    oreb: q(-5 + tall * 13), dreb: q(-2 + tall * 12), iq: q(0), consistency: q(-2),
    potential: clampR(normal(rng, quality + 6 + (12 - grade) * 2, 9)),
  };
  const skin = rng();
  const look: PlayerLook = {
    skin, hair: irange(rng, 0, 7), hairColor: irange(rng, 0, 4), build: range(rng, 0.85, 1.15),
    headband: chance(rng, 0.12), armSleeve: chance(rng, 0.15) ? (chance(rng, 0.5) ? 1 : -1) : 0,
    legSleeve: chance(rng, 0.1), kneeSleeve: chance(rng, 0.1), tape: chance(rng, 0.25),
    sockHeight: chance(rng, 0.7) ? 1 : 0, shoe: irange(rng, 0, 5),
  };
  return {
    id, first: pick(rng, FIRST), last: pick(rng, LAST), number: -1, grade, pos,
    heightIn, weightLb, wingspanIn, hometown: hometownFor(rng, s), r, look, morale: 70,
    offers: [], gpa: Math.round(Math.max(1.6, Math.min(4.0, normal(rng, 3.1, 0.45))) * 100) / 100,
  };
}

/** Overall rating of a player (position-weighted). */
export function overall(p: Player): number {
  const r = p.r;
  const off = (r.close + r.mid + r.three * (p.pos === 'C' ? 0.3 : 1) + r.layup + r.handle * (p.pos === 'PG' ? 1.4 : 0.7) + r.passing * (p.pos === 'PG' ? 1.3 : 0.6) + r.iq) / (4 + (p.pos === 'C' ? 0.3 : 1) + (p.pos === 'PG' ? 2.7 : 1.3));
  const def = (r.perim_d + r.post_d + r.steal + r.block + r.dreb) / 5;
  const ath = (r.speed + r.strength + r.vertical) / 3;
  return clampR(off * 0.5 + def * 0.3 + ath * 0.2 + 3);
}

const NUMBERS = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 52, 53, 54, 55];

/** Assigns unique jersey numbers (NFHS-legal digits 0-5 only). */
export function assignNumbers(rng: Rng, roster: Player[]): void {
  const used = new Set(roster.filter(p => p.number >= 0).map(p => p.number));
  for (const p of roster) {
    if (p.number >= 0) continue;
    let n = pick(rng, NUMBERS), tries = 0;
    while (used.has(n) && tries++ < 50) n = pick(rng, NUMBERS);
    p.number = n; used.add(n);
  }
}

/**
 * Builds a full varsity roster (13 players) for a school from its program ratings.
 * @example const roster = makeRoster(rng, school('glenbard-west'));
 */
export function makeRoster(rng: Rng, s: School, size = 13): Player[] {
  const base = s.ratings.roster * 0.75 + s.ratings.youth * 0.1 + s.ratings.development * 0.15 - 8;
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'SG', 'SF', 'PF'];
  const grades: (9 | 10 | 11 | 12)[] = [12, 12, 11, 12, 11, 11, 10, 12, 11, 10, 11, 10, 9];
  const roster: Player[] = [];
  for (let i = 0; i < size; i++) {
    roster.push(makePlayer(rng, s, positions[i % positions.length], grades[i % grades.length], base - (i >= 5 ? (i - 4) * 1.6 : 0), `${s.id}-${i}-${Math.floor(rng() * 1e6)}`));
  }
  assignNumbers(rng, roster);
  return sortRoster(roster);
}

/** Starters first (best five across positions), then bench by overall. */
export function sortRoster(roster: Player[]): Player[] {
  const byOvr = [...roster].sort((a, b) => overall(b) - overall(a));
  const starters: Player[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as Position[]) {
    const p = byOvr.find(x => x.pos === pos && !starters.includes(x));
    if (p) starters.push(p);
  }
  for (const p of byOvr) if (starters.length < 5 && !starters.includes(p)) starters.push(p);
  return [...starters, ...byOvr.filter(p => !starters.includes(p))];
}

/** Height as 6'2". */
export const fmtHeight = (inches: number): string => `${Math.floor(inches / 12)}'${inches % 12}"`;
/** Grade label. */
export const gradeLabel = (g: number): string => ({ 9: 'Fr.', 10: 'So.', 11: 'Jr.', 12: 'Sr.' } as Record<number, string>)[g] ?? '';
