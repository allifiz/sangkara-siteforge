"use client";

import { useCallback, useEffect, useRef } from "react";

/** A refresh that arrives in flight is coalesced into the next request. */
export function useSerialPoll(
  load: (signal: AbortSignal) => Promise<number | null>,
) {
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let pending = false;

    async function run() {
      clearTimeout(timer);
      if (controller.signal.aborted || document.hidden) return;
      if (inFlight) {
        pending = true;
        return;
      }
      inFlight = true;
      let delay: number | null;
      try {
        delay = await load(controller.signal);
      } catch {
        delay = 4000;
      } finally {
        inFlight = false;
      }
      if (controller.signal.aborted) return;
      if (pending) {
        pending = false;
        void run();
      } else if (delay !== null) {
        timer = setTimeout(run, delay);
      }
    }

    const kick = () => {
      void run();
    };
    refresh.current = kick;
    kick();
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("online", kick);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", kick);
      window.removeEventListener("online", kick);
    };
  }, [load]);

  return useCallback(() => refresh.current(), []);
}
