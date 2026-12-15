/** Local logo pack (see vite.config.ts): school id -> PNG data URI; empty in the release build. */
declare module 'virtual:logo-pack' {
  const logos: Record<string, string>;
  export default logos;
}
