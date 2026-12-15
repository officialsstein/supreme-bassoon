// School logos from the player's LOCAL logo pack (assets/logos-local, built by
// tools/fetch-logos.mjs). The pack is not part of the repository or the released file; with it
// absent every lookup returns null and callers draw the game's original marks instead.
import pack from 'virtual:logo-pack';

const images = new Map<string, HTMLImageElement>();

/** True when this build includes a local logo pack. */
export function hasLogoPack(): boolean { return Object.keys(pack).length > 0; }

/** Decodes every logo in the pack once; resolves when all are ready (failures are skipped). */
export function loadLogos(): Promise<void> {
  return Promise.all(Object.entries(pack).map(([id, url]) => new Promise<void>((done) => {
    const img = new Image();
    img.onload = () => { images.set(id, img); done(); };
    img.onerror = () => done();
    img.src = url;
  }))).then(() => undefined);
}

/** The decoded logo for a school, or null (no pack, or no logo listed for that school). */
export function logoImage(id: string): HTMLImageElement | null { return images.get(id) ?? null; }

/** The logo's data URI for DOM use (menus, scorebug), or null. */
export function logoUrl(id: string): string | null { return pack[id] ?? null; }
