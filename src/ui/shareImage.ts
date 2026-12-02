import { computeState } from '../domain/state';
import { formatDate, matchTitle, playerRows, scorerSummary, scoreText } from '../domain/report';
import { Id, Match, Player } from '../domain/types';

/** Ergebnis als Bild (1080×1350, Hochformat für WhatsApp/Instagram). */
export async function renderShareImage(
  m: Match,
  players: Record<Id, Player>,
  teamName: string,
  withTimes: boolean,
): Promise<Blob> {
  const s = computeState(m, Date.now());
  const rows = withTimes ? playerRows(m, s, players) : [];
  const W = 1080;
  const H = withTimes ? Math.max(1350, 860 + rows.length * 62) : 1080;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const bg = g.createRadialGradient(W, 0, 50, W, 0, W * 1.4);
  bg.addColorStop(0, '#03241A');
  bg.addColorStop(1, '#020F0B');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Logo
  try {
    const img = new Image();
    img.src = new URL('favicon.svg', document.baseURI).href;
    await img.decode();
    g.drawImage(img, W / 2 - 70, 60, 140, 140);
  } catch {
    /* ohne Logo */
  }

  const font = (w: number, px: number) => `${w} ${px}px "Inter Variable", system-ui, sans-serif`;
  const display = (px: number) => `italic 800 ${px}px "Barlow Condensed", "Inter Variable", sans-serif`;
  try {
    await Promise.all([document.fonts.load(display(100)), document.fonts.load(font(700, 40))]);
  } catch {
    /* Systemschrift */
  }
  g.textAlign = 'center';
  g.fillStyle = '#FFFFFF';
  g.font = display(64);
  g.fillText(matchTitle(m, teamName).toUpperCase(), W / 2, 290, W - 80);
  g.fillStyle = '#9FB8AE';
  g.font = font(500, 34);
  g.fillText(formatDate(m.date), W / 2, 345);

  g.fillStyle = '#2FD371';
  g.font = display(260);
  g.fillText(scoreText(m, s), W / 2, 580);

  let y = 680;
  const scorers = scorerSummary(s, players);
  if (scorers.length) {
    g.fillStyle = '#FFFFFF';
    g.font = font(600, 40);
    const txt = '⚽ ' + scorers.map((x) => (x.goals > 1 ? `${x.name} (${x.goals})` : x.name)).join(', ');
    const lines = wrap(g, txt, W - 120);
    lines.forEach((line, i) => g.fillText(line, W / 2, y + i * 52));
    y += 52 * lines.length + 40;
  }

  if (withTimes && rows.length) {
    y += 20;
    const max = Math.max(1, ...rows.map((r) => r.min));
    g.textAlign = 'left';
    for (const r of rows) {
      g.fillStyle = '#FFFFFF';
      g.font = font(600, 34);
      g.fillText(r.name, 80, y + 34, 300);
      g.fillStyle = '#0A2A20';
      g.fillRect(400, y + 6, 480, 34);
      g.fillStyle = '#2FD371';
      g.fillRect(400, y + 6, (480 * r.min) / max, 34);
      g.fillStyle = '#FFFFFF';
      g.textAlign = 'right';
      g.fillText(`${r.min}′`, W - 80, y + 34);
      g.textAlign = 'left';
      y += 62;
    }
  }
  g.textAlign = 'center';
  g.fillStyle = '#5F7C71';
  g.font = font(500, 28);
  g.fillText('evnly – faire Spielzeit für alle', W / 2, H - 50);

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild fehlgeschlagen'))), 'image/png'));
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > max && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** Teilen über das System-Menü (WhatsApp …), sonst Download/Zwischenablage. */
export async function shareFile(blob: Blob, filename: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}

export async function shareText(text: string): Promise<'shared' | 'copied'> {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
