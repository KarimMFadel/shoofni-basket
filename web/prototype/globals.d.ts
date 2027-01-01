declare module 'virtual:consent-texts' {
  const texts: { kind: string; version: number; body: string; body_en: string; valid_days: number }[];
  export default texts;
}
/** What the built site finds in place of the browser's own, one for each time it starts. See run.ts. */
declare const site: import('./run').Site;
