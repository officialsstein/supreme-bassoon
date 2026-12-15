// The PA and the booth must be audible: speech is unlocked on the first tap (iOS needs that),
// plays at the role level (not master x role), the crowd ducks hard under it, and old saves
// on the quiet defaults move to the new ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Announcer } from '../../../src/audio/announcer';
import { defaultAudio } from '../../../src/audio/audio';
import { defaultSettings, migrateSettings } from '../../../src/save/saves';

class FakeUtterance { volume = 1; rate = 1; pitch = 1; voice: unknown = null; lang = ''; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(public text: string) {} }
let spoken: FakeUtterance[] = [];

beforeEach(() => {
  spoken = [];
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('speechSynthesis', { speaking: false, paused: false, getVoices: () => [], addEventListener: () => {}, speak: (u: FakeUtterance) => spoken.push(u), cancel: () => {}, resume: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

describe('announcer audibility', () => {
  it('unlock() speaks one silent utterance, once', () => {
    const a = new Announcer(() => ({ enabled: true, master: 0.8, pa: 1, commentary: 1 }), () => {});
    a.unlock(); a.unlock();
    expect(spoken).toHaveLength(1);
    expect(spoken[0].volume).toBe(0);
  });

  it('speaks at the role level, not scaled down again by the master volume', () => {
    const a = new Announcer(() => ({ enabled: true, master: 0.6, pa: 1, commentary: 0.9 }), () => {});
    a.push([{ text: 'Bucket!', voice: 'pa' }]); a.update(1e9);
    expect(spoken[0].volume).toBe(1);
  });

  it('master at zero silences speech', () => {
    const a = new Announcer(() => ({ enabled: true, master: 0, pa: 1, commentary: 1 }), () => {});
    a.push([{ text: 'Bucket!', voice: 'pa' }]); a.update(1e9);
    expect(spoken[0].volume).toBe(0);
  });

  it('defaults put the voices on top of the crowd', () => {
    const d = defaultAudio();
    expect(d.pa).toBe(1); expect(d.commentary).toBe(1);
    expect(d.duck).toBeGreaterThanOrEqual(0.75);
  });

  it('moves saves on the old quiet defaults to the new ones, but keeps hand-set levels', () => {
    const d = defaultSettings(false);
    const old = migrateSettings(d, { audio: { ...d.audio, pa: 0.8, commentary: 0.7, duck: 0.55 } });
    expect(old.audio.pa).toBe(1); expect(old.audio.commentary).toBe(1); expect(old.audio.duck).toBe(d.audio.duck);
    const custom = migrateSettings(d, { audio: { ...d.audio, pa: 0.4, commentary: 0.7, duck: 0.3 } });
    expect(custom.audio.pa).toBe(0.4); expect(custom.audio.duck).toBe(0.3);
  });
});
