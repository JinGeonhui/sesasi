import type { Environment } from './http.ts';
// Never fall back to the daily-memo bot's token or signing key.
export function workNoteEnvironment(env:Environment):Environment {
  const keys:Record<string,string>={DISCORD_BOT_TOKEN:'DISCORD_NOTES_BOT_TOKEN',DISCORD_APPLICATION_ID:'DISCORD_NOTES_APPLICATION_ID',DISCORD_APPLICATION_PUBLIC_KEY:'DISCORD_NOTES_APPLICATION_PUBLIC_KEY'};
  return key=>env(keys[key]??key);
}
