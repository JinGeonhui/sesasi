import { useEffect, useSyncExternalStore } from 'react';
import { getCloudAuth, getServerCloudAuth, subscribeCloudAuth } from './cloud';
import { importLegacyPlanner } from './legacy-import';
import { listRecords, saveRecord } from './record-store';
import { createCharacterState, initialCharacterState } from './character-state';
export { characterNames, defaultCharacter, parseCharacter, type CharacterId, type CharacterPreference } from './character-state';
const key = 'sesasi.character.v1';
const stores = new Map<string, ReturnType<typeof createCharacterState>>();
function accountState(owner: string) {
  if (!stores.has(owner)) stores.set(owner, createCharacterState({
    load: async () => { await importLegacyPlanner(); return (await listRecords<string>('preferences')).find(row => row.key === key); },
    save: (value, revision) => saveRecord('preferences', key, value, revision),
  }));
  return stores.get(owner)!;
}
const serverState = () => initialCharacterState;
export function useCharacterPreference() {
  const auth = useSyncExternalStore(subscribeCloudAuth, getCloudAuth, getServerCloudAuth);
  const owner = auth.session?.user.id ?? '';
  const store = accountState(owner);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, serverState);
  useEffect(() => {
    if (!owner) return;
    const load = () => { void store.load(); };
    load();
    window.addEventListener('focus', load); window.addEventListener('online', load);
    return () => { window.removeEventListener('focus', load); window.removeEventListener('online', load); };
  }, [owner, store]);
  return { ...state, disabled: !owner || !state.ready || state.pending, update: store.save };
}
