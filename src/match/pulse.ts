// Stadium pulse: the home crowd's energy, 0 (library quiet) to 1 (student section on the
// floor). It rises on home baskets, dunks, blocks, steals and runs, sags when the visitors
// score, and has a floor set by the venue (student section, home-court rating, attendance)
// that rises late in a close game. Pure: fed match events and time, no rendering, so the
// small gameplay effect it carries (pressure on visiting free throws) stays deterministic.
import type { MatchEvent } from './types';

/** Tuning (data/match_tuning.json `pulse`). */
export interface PulseTune {
  base_floor: number; venue_weight: number; decay_per_sec: number; late_close_bonus: number;
  home_score: number; home_three: number; home_dunk: number; home_and1: number; home_block: number; home_steal: number;
  run_per_point: number; away_score: number; away_run_per_point: number; home_ft_miss: number; away_ft_miss: number;
  ft_pressure_max: number; chant_at: number; roar_at: number;
}

/** Home-crowd energy meter. */
export class Pulse {
  /** Current level 0..1. */
  level: number;
  /** Venue floor 0..1 before the late-game bonus. */
  readonly floor: number;
  private late = 0;

  /**
   * @param k tuning
   * @param studentSection home program's student-section rating 0-99
   * @param homeCourt home program's home-court rating 0-99
   * @param fill attendance fill 0..1
   */
  constructor(private k: PulseTune, studentSection: number, homeCourt: number, fill: number) {
    const venue = ((studentSection + homeCourt) / 2 - 40) / 59;
    this.floor = Math.max(0.05, Math.min(0.6, k.base_floor + k.venue_weight * venue * fill));
    this.level = this.floor;
  }

  /** Applies one match event. */
  onEvent(e: MatchEvent): void {
    const k = this.k;
    let d = 0;
    switch (e.t) {
      case 'score':
        if (e.team === 0) d = k.home_score + (e.three ? k.home_three : 0) + (e.dunk ? k.home_dunk : 0) + (e.and1 ? k.home_and1 : 0);
        else d = -k.away_score;
        break;
      case 'block': d = e.team === 0 ? k.home_block : 0; break;
      case 'steal': d = e.team === 0 ? k.home_steal : 0; break;
      case 'run': d = e.team === 0 ? e.pts * k.run_per_point : -e.pts * k.away_run_per_point; break;
      case 'ft': if (!e.made) d = e.team === 1 ? k.away_ft_miss : -k.home_ft_miss; break;
      default: return;
    }
    this.level = Math.max(0, Math.min(1, this.level + d));
  }

  /**
   * Advances time.
   * @param lateClose 0..1: how late and close the game is (1 = final minute, one possession).
   */
  tick(dt: number, lateClose: number): void {
    this.late = lateClose;
    const fl = this.currentFloor();
    this.level = fl + (this.level - fl) * Math.exp(-dt * this.k.decay_per_sec);
  }

  /** Floor including the late-and-close bonus. */
  currentFloor(): number { return Math.min(0.95, this.floor + this.late * this.k.late_close_bonus); }

  /** Extra free-throw pressure 0..ft_pressure_max on the VISITING shooter. */
  ftPressure(): number { return this.level * this.k.ft_pressure_max; }

  /** True while the student section should be chanting. */
  chanting(): boolean { return this.level >= this.k.chant_at; }

  /** True at roar level (whole building up). */
  roaring(): boolean { return this.level >= this.k.roar_at; }
}
