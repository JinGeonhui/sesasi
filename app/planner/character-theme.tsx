'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useCharacterPreference } from './character-preference';
import { characterThemes } from './character-themes';

export default function CharacterTheme({ children }: { children: ReactNode }) {
  const { selection } = useCharacterPreference();
  // Keep the selected palette even when the character itself is hidden.
  return <div className="planner-theme" data-theme={selection.character}
    style={characterThemes[selection.character] as CSSProperties}>{children}</div>;
}
