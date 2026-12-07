"use client";

// The 3D rail view. three is imported only when this component mounts, and it mounts only when the
// box is close to the viewport - the same pattern HeroLanyard uses, because three is ~170 KB gz and
// must not enter the entry chunk.
//
// The engine is plain TypeScript with no React in it (rail3d/engine.ts). This file owns the clock,
// the canvas host and nothing else.

import { useEffect, useRef, useState } from "react";
import { loadNetwork, type Network, type Station } from "./rail3d/network";
import type { Engine } from "./rail3d/engine";
import type { Train } from "./rail3d/trains";

type Props = {
  /** Class for the canvas box; defaults to the same box the 2D map uses. */
  className?: string;
  /** Called when a train is clicked, for a card outside the canvas. */
  onTrain?: (train: Train | null) => void;
  /** Called when a station is clicked. Trains win a tie. */
  onStation?: (station: Station | null) => void;
  /** Simulated clock, in seconds since midnight. Omit to run live. */
  clockSeconds?: number;
  weekday?: number;
};

export default function Rail3D({
  className = "relative h-[70vh] max-h-180 min-h-96 overflow-hidden rounded-xl",
  onTrain,
  onStation,
  clockSeconds,
  weekday = 1,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string>("");
  const [count, setCount] = useState(0);

  // Mount the engine once, when the box is near the viewport.
  useEffect(() => {
    const box = host.current;
    if (!box) return;

    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setState("loading");

        // Dynamic import keeps three out of the initial chunk.
        Promise.all([import("./rail3d/engine"), loadNetwork()])
          .then(([{ createEngine }, net]: [{ createEngine: typeof import("./rail3d/engine").createEngine }, Network]) => {
            if (cancelled || !host.current) return;
            const engine = createEngine(host.current, net, {
              onPick: (t) => onTrain?.(t),
              onStation: (s) => onStation?.(s),
              onReady: () => setState("ready"),
            });
            engineRef.current = engine;
            setCount(engine.trains().length);
          })
          .catch((err: unknown) => {
            if (cancelled) return;
            console.error("rail3d: could not start", err);
            setError(err instanceof Error ? err.message : "Could not load the 3D map.");
            setState("error");
          });
      },
      { rootMargin: "300px" },
    );
    io.observe(box);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [onTrain]);

  // Drive the clock. Live mode ticks once a second; a fixed clock re-renders when it changes.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let raf = 0;
    let last = -1;

    const tick = () => {
      const now =
        clockSeconds ?? (() => {
          const d = new Date(Date.now() + 8 * 3600e3);
          return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
        })();
      if (now !== last) {
        last = now;
        engine.setTime(now, weekday);
        const n = engine.trains().length;
        setCount((prev) => (prev === n ? prev : n));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, clockSeconds, weekday]);

  // Tear down on unmount.
  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  return (
    <div className={className}>
      <div ref={host} className="absolute inset-0" aria-label="Peta rel 3D" role="img" />

      {state !== "ready" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-gray-950/40 text-sm text-white">
          {state === "error" ? error : "Memuatkan peta 3D…"}
        </div>
      )}

      {state === "ready" && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/55 px-3 py-1.5 font-mono text-xs text-white/90 tabular-nums">
          {count} tren bergerak
        </div>
      )}
    </div>
  );
}
