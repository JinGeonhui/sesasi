import { useEffect, useRef, useState } from 'react';

// Vercel exposes public HTML under a clean URL, unlike next dev. Inline only the
// static shell so neither HTML rewrites nor a trailing slash affect the model.
const viewerDocument = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%}</style></head><body><canvas aria-label="스모키"></canvas><script src="/vendor/spine/spine-webgl-3.8.js"></script><script src="/models/smokey/viewer.js"></script></body></html>`;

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
  return <span className="db-smokey-art" aria-hidden="true"><iframe ref={frame} srcDoc={viewerDocument} title="스모키 모션" tabIndex={-1}/>{status !== 'ready' && <span className="db-character-status">{status === 'error' ? '스모키를 불러오지 못했어요. 눌러서 안내 보기' : '스모키를 불러오는 중…'}</span>}</span>;
}
