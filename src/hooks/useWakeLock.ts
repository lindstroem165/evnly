import { useEffect } from 'react';

/** Hält das Display an, solange `active` – auch nach Rückkehr aus dem Hintergrund. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const request = async () => {
      try {
        if (document.visibilityState !== 'visible') return;
        const l = await navigator.wakeLock.request('screen');
        if (alive) lock = l;
        else void l.release();
      } catch {
        /* z. B. Energiesparmodus – dann eben nicht */
      }
    };
    void request();
    const onVis = () => void request();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, [active]);
}

export function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS kann das nicht */
  }
}
