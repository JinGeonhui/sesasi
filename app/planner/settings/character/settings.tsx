'use client';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { characterNames, useCharacterPreference, type CharacterId, type CharacterPreference } from '../../character-preference';
import '../../character-settings.css';
export default function CharacterSettings() {
  const pref = useCharacterPreference();
  const router = useRouter();
  function update(value: CharacterPreference) {
    if (pref.disabled) return;
    void pref.update(value);
    router.push('/planner/');
  }
  return <section className="character-settings">
    <Link href="/planner/settings/">설정으로 돌아가기</Link>
    <label className="character-toggle"><span><strong>캐릭터 표시</strong><small>끄면 홈을 메모와 안내 카드 중심으로 표시해요.</small></span>
      <input type="checkbox" role="switch" checked={pref.selection.enabled} disabled={pref.disabled} onChange={e => void update({...pref.selection,enabled:e.target.checked})}/>
    </label>
    <div className="character-options" role="group" aria-label="캐릭터 선택">{(Object.keys(characterNames) as CharacterId[]).map(id =>
      <button key={id} disabled={pref.disabled} aria-pressed={pref.selection.character === id} onClick={() => void update({enabled:true,character:id})}>
        <span className={`character-portrait ${id}`} aria-hidden="true"><Image src={`/images/characters/${id}.${id === 'label' ? 'png' : 'jpg'}`} alt="" width={128} height={128}/></span>
        <strong>{characterNames[id]}</strong><small>{id === 'label' ? '대기 · 다섯 가지 반응 모션' : '기본 모션'}</small>
        <span>{pref.selection.character === id ? '선택됨' : '선택'}</span>
      </button>
    )}</div>
    <p>캐릭터를 누르면 바로 홈에서 바뀐 모습을 볼 수 있어요. 선택은 계정에 자동 저장돼요.</p>
    {pref.error && <p className="db-error" role="alert">{pref.error}</p>}
  </section>;
}
