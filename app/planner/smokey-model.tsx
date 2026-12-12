import { useEffect, useRef, useState } from 'react';
export default function SmokeyModel() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let visible=true;
    const update=()=>el.contentWindow?.postMessage({type:'sesasi-character-visibility',visible},location.origin);
    const observer = new IntersectionObserver(([entry]) => {visible=entry.isIntersecting;update();});
    observer.observe(el);
    const receive = (event: MessageEvent) => { if (event.source === el.contentWindow && event.origin === location.origin) {
      if (event.data?.type === 'sesasi-smokey-ready') { setStatus('ready'); update(); }
      if (event.data?.type === 'sesasi-smokey-error') setStatus('error');
    } };
    window.addEventListener('message', receive);
    return () => { observer.disconnect(); window.removeEventListener('message', receive); };
  }, []);
  return <span className="db-smokey-art" aria-hidden="true"><iframe ref={frame} src="/models/smokey/viewer.html" title="스모키 모션" tabIndex={-1}/>{status !== 'ready' && <span className="db-character-status">{status === 'error' ? '스모키를 불러오지 못했어요. 눌러서 안내 보기' : '스모키를 불러오는 중…'}</span>}</span>;
}
