// Voice ranking: picks neural English voices, keeps novelty and non-English voices out, and
// gives the PA and the caller different voices when it can.
import { describe, expect, it } from 'vitest';
import { availableVoices, chooseVoices, scoreVoice, type VoiceLike } from '../../../src/audio/voices';

const v = (name: string, lang = 'en-US'): VoiceLike => ({ name, lang, localService: true, default: false });
const LIST = [v('Microsoft Guy Online (Natural) - English (United States)'), v('Microsoft Aria Online (Natural) - English (United States)'), v('Microsoft David - English (United States)'), v('Bubbles'), v('Google Deutsch', 'de-DE'), v('Google UK English Male', 'en-GB')];

describe('speech voice selection', () => {
  it('ranks a neural voice above a basic one', () => {
    expect(scoreVoice(LIST[0], 'pa')).toBeGreaterThan(scoreVoice(LIST[2], 'pa'));
  });

  it('excludes novelty and non-English voices', () => {
    expect(scoreVoice(v('Bubbles'), 'pa')).toBe(-Infinity);
    expect(scoreVoice(v('Google Deutsch', 'de-DE'), 'commentary')).toBe(-Infinity);
    expect(availableVoices(LIST)).not.toContain('Bubbles');
  });

  it('gives the PA and commentary different voices', () => {
    const c = chooseVoices(LIST);
    expect(c.pa).toBe(LIST[0].name);
    expect(c.commentary).toBe(LIST[1].name);
  });

  it('honours a voice the player picked', () => {
    expect(chooseVoices(LIST, { pa: LIST[5].name }).pa).toBe(LIST[5].name);
  });

  it('falls back to the browser default when there is no English voice', () => {
    expect(chooseVoices([v('Google Deutsch', 'de-DE')])).toEqual({ pa: null, commentary: null, analyst: null });
  });
});

describe('analyst voice', () => {
  it('gets a third voice when the system has one', () => {
    const c = chooseVoices([v('Microsoft Guy Online (Natural) - English (United States)'), v('Microsoft Aria Online (Natural) - English (United States)'), v('Microsoft Davis Online (Natural) - English (United States)')]);
    expect(new Set([c.pa, c.commentary, c.analyst]).size).toBe(3);
  });

  it('shares the caller voice when there are only two', () => {
    const c = chooseVoices([v('Microsoft Guy Online (Natural) - English (United States)'), v('Microsoft Aria Online (Natural) - English (United States)')]);
    expect(c.analyst).toBe(c.commentary);
  });
});
