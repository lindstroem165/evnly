/** Kurze zufällige ID – funktioniert auch ohne secure context (z. B. http im WLAN). */
export function uid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID();
    } catch {
      /* nicht verfügbar */
    }
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
