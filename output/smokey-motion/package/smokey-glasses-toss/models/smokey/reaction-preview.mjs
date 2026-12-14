import { PREVIEW_DURATION } from './reaction.mjs';
const original = document.querySelector('#original');
const reaction = document.querySelector('#reaction');
const slider = document.querySelector('#time');
const play = document.querySelector('#play');
const replay = document.querySelector('#replay');
const closeup = document.querySelector('#closeup');
const handCloseup = document.querySelector('#hand-closeup');
const base = document.querySelector('#base');
const speed = document.querySelector('#speed');
const video = document.querySelector('#video');
const status = document.querySelector('#status');
const label = document.querySelector('#time-label');
const ready = new Set();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let time = 0, playing = false, last = 0, frame = 0, recording = null;
let recordingStart = null;

function finishRecordingStart(rendered) {
  if (!recordingStart) return;
  const pending = recordingStart; recordingStart = null;
  clearTimeout(pending.timer); pending.resolve(rendered);
}

function render() {
  slider.value = String(time);
  label.value = `${time.toFixed(2)}초`;
  for (const element of [original, reaction]) {
    element.contentWindow.postMessage({ type: 'sesasi-smokey-preview', time,
      base: Number(base.value), reaction: element === reaction, closeup: closeup.checked, handCloseup: handCloseup.checked }, location.origin);
  }
}

function stop() {
  playing = false; last = 0; cancelAnimationFrame(frame); play.textContent = '재생';
}

function tick(now) {
  if (!playing) return;
  const delta = last ? Math.min((now - last) / 1000, .1) : 0;
  last = now;
  time = Math.min(PREVIEW_DURATION, time + delta * Number(speed.value));
  render();
  if (recording) recording.draw();
  if (time >= PREVIEW_DURATION) { stop(); if (recording) recording.finish(); return; }
  frame = requestAnimationFrame(tick);
}

function start() {
  if (time >= PREVIEW_DURATION) time = 0;
  playing = true; last = 0; play.textContent = '일시정지'; frame = requestAnimationFrame(tick);
}

play.addEventListener('click', () => playing ? stop() : start());
replay.addEventListener('click', () => { stop(); time = 0; render(); start(); });
slider.addEventListener('input', () => { stop(); time = Number(slider.value); render(); });
closeup.addEventListener('change', () => { if (closeup.checked) handCloseup.checked = false; render(); });
handCloseup.addEventListener('change', () => { if (handCloseup.checked) closeup.checked = false; render(); });
base.addEventListener('change', render);
document.querySelectorAll('[data-time]').forEach(button => button.addEventListener('click', () => {
  stop(); time = Number(button.dataset.time); render();
}));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stop(); finishRecordingStart(false); if (recording) recording.finish(); }
});
reduced.addEventListener('change', () => { if (reduced.matches) stop(); });

addEventListener('message', event => {
  if (event.origin !== location.origin || ![original.contentWindow, reaction.contentWindow].includes(event.source)) return;
  if (event.data?.type === 'sesasi-smokey-frame' && event.data.time === 0 && recordingStart) {
    recordingStart.seen.add(event.source);
    if (recordingStart.seen.size === 2) finishRecordingStart(true);
    return;
  }
  if (event.data?.type === 'sesasi-smokey-error') { status.textContent = '모델을 불러오지 못했어요. 새로고침해 주세요.'; return; }
  if (event.data?.type !== 'sesasi-smokey-ready') return;
  ready.add(event.source);
  if (ready.size !== 2) return;
  play.disabled = replay.disabled = false;
  video.disabled = typeof MediaRecorder === 'undefined';
  status.textContent = '수정 시안 · 원본의 그림체·빛·피부색과 동작의 자연스러움을 함께 비교합니다.';
  render();
  if (!reduced.matches) start();
});

video.addEventListener('click', async () => {
  stop(); time = 0; speed.value = '1';
  const canvas = document.createElement('canvas');
  canvas.width = 1440; canvas.height = 800;
  const context = canvas.getContext('2d');
  const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) { status.textContent = '이 브라우저에서는 영상 저장을 지원하지 않아요.'; return; }
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  const controls = [...document.querySelectorAll('button,input,select')];
  controls.forEach(control => { control.disabled = true; });
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach(track => track.stop());
    const url = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
    const link = document.createElement('a'); link.href = url;
    link.download = `smokey-glasses-toss${closeup.checked ? '-closeup' : ''}.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    controls.forEach(control => { control.disabled = false; });
    status.textContent = '비교 영상을 저장했어요.';
  };
  recording = {
    draw() {
      context.fillStyle = '#efeeec'; context.fillRect(0, 0, 1440, 800);
      context.fillStyle = '#29292e'; context.font = '24px sans-serif';
      context.fillText('원래 모션', 30, 45); context.fillText('안경 던지기 · 새 모션', 750, 45);
      for (const [index, element] of [original, reaction].entries()) {
        const source = element.contentDocument.querySelector('canvas');
        const scale = Math.min(690 / source.width, 710 / source.height);
        const w = source.width * scale, h = source.height * scale;
        context.drawImage(source, index * 720 + (720 - w) / 2, 70 + (710 - h) / 2, w, h);
      }
    },
    finish() {
      finishRecordingStart(false); recording = null;
      if (recorder.state !== 'inactive') recorder.stop();
      else {
        stream.getTracks().forEach(track => track.stop());
        controls.forEach(control => { control.disabled = false; });
        status.textContent = '영상 준비가 중단됐어요. 화면을 표시한 상태에서 다시 저장해 주세요.';
      }
    },
  };
  status.textContent = '비교 영상을 준비하는 중…';
  const initialFrame = new Promise(resolve => {
    recordingStart = { resolve, seen: new Set(), timer: setTimeout(() => finishRecordingStart(false), 5000) };
  });
  render();
  if (!await initialFrame || document.hidden || !recording) { recording?.finish(); return; }
  recording.draw(); recorder.start(); status.textContent = '비교 영상을 저장하는 중…'; start();
});

// Use the same srcDoc shell as the app, including on hosts that rewrite .html URLs.
try {
  const response = await fetch(new URL('./viewer.html?v=standalone-1', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error('Viewer unavailable');
  const shell = (await response.text()).replace('<canvas ', '<canvas data-preview="true" ');
  original.srcdoc = reaction.srcdoc = shell;
} catch {
  status.textContent = '미리보기를 불러오지 못했어요. 새로고침해 주세요.';
}
