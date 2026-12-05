"use client";

import Image from "next/image";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

const REACTIONS = ["action", "shy", "surprise", "smile", "think"] as const;
type Reaction = typeof REACTIONS[number];
// Keep idle as the main pose, with an occasional original expression.
const ambientDelay = () => 20_000 + Math.random() * 20_000;
export type LabelModelHandle = { react(): void };

type Slot = { data: { name: string }; setAttachment(attachment: null): void };
type SpinePlayer = {
  skeleton: { slots: Slot[] } | null;
  animationState: {
    getCurrent(track: number): { animation: { name: string } } | null;
    setAnimation(track: number, name: string, loop: boolean): unknown;
    addAnimation(track: number, name: string, loop: boolean, delay: number): unknown;
  } | null;
  error: boolean;
  disposed: boolean;
  stopRendering(): void;
  drawFrame(requestNextFrame?: boolean): void;
  dispose(): void;
};
type SpineConfig = {
  binaryUrl: string;
  atlasUrl: string;
  animation: string;
  alpha: boolean;
  backgroundColor: string;
  premultipliedAlpha: boolean;
  showControls: boolean;
  showLoading: boolean;
  viewport: { x: number; y: number; width: number; height: number; transitionTime: number; padLeft: string; padRight: string; padTop: string; padBottom: string };
  frame(player: SpinePlayer): void;
  update(player: SpinePlayer): void;
  draw(): void;
  error(player: SpinePlayer): void;
};
type SpineRuntime = { SpinePlayer: new (parent: HTMLElement, config: SpineConfig) => SpinePlayer };
let runtimePromise: Promise<SpineRuntime> | undefined;

function loadRuntime() {
  const runtimeWindow = window as Window & { spine?: SpineRuntime };
  if (runtimeWindow.spine) return Promise.resolve(runtimeWindow.spine);
  // Share a pending load across remounts, including date changes during loading.
  // Every mounted model receives completion, even if the first one has gone away.
  runtimePromise ??= new Promise<SpineRuntime>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/spine/spine-player-4.1.56.js";
    script.async = true;
    script.onload = () => runtimeWindow.spine
      ? resolve(runtimeWindow.spine)
      : reject(new Error("Spine runtime unavailable"));
    script.onerror = () => {
      script.remove();
      reject(new Error("Spine runtime failed to load"));
    };
    document.head.appendChild(script);
  }).catch(error => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

/** The pinned 4.1 runtime matches Label's original 4.1.20 skeleton. */
export default function LabelModel({ ref }: { ref?: Ref<LabelModelHandle> }) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const playReaction = useRef<(() => void) | null>(null);
  useImperativeHandle(ref, () => ({ react: () => playReaction.current?.() }), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let runtime: SpineRuntime | null = null;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let player: SpinePlayer | null = null;
    let scenery: Slot[] | null = null;
    let inView = false;
    let failed = false;
    let disposed = false;
    let frame = 0;
    let lastFrame = 0;
    let nextReaction = 0;
    let pendingReaction: Reaction | null = null;
    let lastReaction: Reaction | null = null;
    let nextAmbientAt = 0;

    playReaction.current = () => {
      if (disposed || failed || motion.matches) return;
      pendingReaction = REACTIONS[nextReaction];
      nextReaction = (nextReaction + 1) % REACTIONS.length;
    };

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function release() {
      stop();
      host!.dataset.ready = "false";
      if (player && !player.disposed) player.dispose();
      player = null;
      scenery = null;
      pendingReaction = null;
      host!.replaceChildren();
    }

    function fail() {
      failed = true;
      release();
    }

    function tick(time: number) {
      frame = 0;
      if (disposed || failed || !inView || document.hidden || motion.matches) return;
      // Limit rendering to 30 fps, including on high refresh rate phones.
      if (time - lastFrame >= 1000 / 30) {
        lastFrame = time;
        player?.drawFrame(false);
      }
      if (!failed) frame = requestAnimationFrame(tick);
    }

    function sync() {
      stop();
      if (disposed || failed) return;
      if (motion.matches) { release(); return; }
      if (!inView || document.hidden || !runtime) return;
      if (!player) {
        try {
          player = new runtime.SpinePlayer(host!, {
            binaryUrl: "/models/label/c582_00.skel",
            atlasUrl: "/models/label/c582_00.atlas",
            animation: "idle",
            alpha: true,
            backgroundColor: "#00000000",
            premultipliedAlpha: true,
            showControls: false,
            showLoading: false,
            // Combined bounds of idle and all five reactions without scenery.
            // Keep one camera framing, including the wider hair movement in action.
            viewport: { x: -525, y: -125, width: 1205, height: 2270, transitionTime: 0, padLeft: "0%", padRight: "0%", padTop: "0%", padBottom: "0%" },
            frame(current) {
              if (!current.animationState) return;
              if (!pendingReaction && performance.now() >= nextAmbientAt) {
                nextAmbientAt = performance.now() + ambientDelay();
                // Automatic expressions never interrupt clicks or memo editing,
                // and don't trigger speech. Resume with a fresh delay after a pause.
                if (inView && !document.hidden && !motion.matches
                  && current.animationState.getCurrent(0)?.animation.name === "idle"
                  && !document.querySelector("dialog[open]")) {
                  const choices = REACTIONS.filter(name => name !== lastReaction);
                  pendingReaction = choices[Math.floor(Math.random() * choices.length)];
                }
              }
              if (!pendingReaction) return;
              // A new reaction replaces the previous queue on the same track.
              // Queue idle using the clip duration, so no wall-clock timer can drift.
              current.animationState.setAnimation(0, pendingReaction, false);
              current.animationState.addAnimation(0, "idle", true, 0);
              lastReaction = pendingReaction;
              pendingReaction = null;
              nextAmbientAt = performance.now() + ambientDelay();
            },
            update(current) {
              scenery ??= current.skeleton!.slots.filter(({ data: { name } }) =>
                name === "BG" || name.startsWith("skull") || name.startsWith("foot_sha"));
              // Animation keys can restore attachments, so hide scenery after each update.
              scenery.forEach(slot => slot.setAttachment(null));
            },
            draw() { host!.dataset.ready = "true"; },
            error(current) { player = current; },
          });
          player.stopRendering();
          // 4.1 throws on load/render errors even with an error callback. Catch both
          // our frames and the player's initial/resize frame to retain the original PNG.
          const drawFrame = player.drawFrame.bind(player);
          player.drawFrame = (requestNextFrame = false) => {
            try { drawFrame(requestNextFrame); } catch { fail(); }
          };
        } catch { fail(); return; }
      }
      lastFrame = 0;
      nextAmbientAt = performance.now() + ambientDelay();
      frame = requestAnimationFrame(tick);
    }

    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(host);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    loadRuntime().then(value => {
      if (disposed) return;
      runtime = value;
      sync();
    }).catch(() => { if (!disposed) fail(); });
    return () => {
      disposed = true;
      playReaction.current = null;
      observer.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      release();
    };
  }, []);

  return <span className="db-assistant-art" aria-hidden="true">
      <span ref={hostRef} className="db-assistant-model"/>
      <Image src="/images/assistant/character.png" width={830} height={1896} alt="" unoptimized loading="eager" draggable={false}/>
    </span>;
}
