export const characterNames = { label: '레이블', smokey: '스모키' };
export type CharacterId = keyof typeof characterNames;
export type CharacterPreference = { enabled: boolean; character: CharacterId };
export const defaultCharacter: CharacterPreference = { enabled: true, character: 'label' };
export function parseCharacter(raw: string): CharacterPreference {
  try { const value = JSON.parse(raw); return { enabled: value.enabled !== false, character: Object.hasOwn(characterNames, value.character) ? value.character : 'label' }; }
  catch { return defaultCharacter; }
}

type State = { selection: CharacterPreference; revision: number; ready: boolean; pending: boolean; error: string };
export const initialCharacterState: State = { selection: defaultCharacter, revision: 0, ready: false, pending: false, error: '' };
type Transport = {
  load: () => Promise<{ value: string | null; revision: number } | undefined>;
  save: (value: string, revision: number) => Promise<number>;
};

// Survives route changes, so the selected figure appears before its save finishes.
export function createCharacterState(transport: Transport) {
  let state = initialCharacterState, generation = 0;
  let saveError = '';
  let loading: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const publish = (next: State) => { state = next; listeners.forEach(listener => listener()); };
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async load() {
      if (state.pending) return;
      if (loading) return loading;
      const sequence = ++generation;
      loading = (async () => {
        try {
          const row = await transport.load();
          if (sequence === generation) publish({ selection: parseCharacter(row?.value ?? ''), revision: row?.revision ?? 0, ready: true, pending: false, error: saveError });
        } catch {
          if (sequence === generation) publish({ ...state, error: '캐릭터 설정을 불러오지 못했어요. 연결 후 다시 시도해 주세요.' });
        }
      })();
      try { await loading; } finally { loading = undefined; }
    },
    async save(selection: CharacterPreference) {
      if (!state.ready || state.pending) return false;
      const previous = state;
      ++generation;
      saveError = '';
      publish({ ...state, selection, pending: true, error: '' });
      try {
        const revision = await transport.save(JSON.stringify(selection), previous.revision);
        publish({ selection, revision, ready: true, pending: false, error: '' });
        return true;
      } catch (error) {
        saveError = `캐릭터 설정을 저장하지 못해 이전 모습으로 되돌렸어요. ${error instanceof Error ? error.message : '다시 선택해 주세요.'}`;
        publish({ ...previous, pending: false, error: saveError });
        return false;
      }
    },
  };
}
