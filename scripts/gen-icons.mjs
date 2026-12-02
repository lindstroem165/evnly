// Erzeugt aus design/evnly.svg alle App-Icons + die Pfade für das Header-Logo.
// Aufruf: npm run icons
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';

const src = fs.readFileSync('design/evnly.svg', 'utf8');
const defs = src.match(/<defs>[\s\S]*<\/defs>/)[0];
const paths = [...src.matchAll(/<path[^>]*\/>/g)].map((m) => m[0]);
const whiteD = paths[0].match(/ d="([^"]+)"/)[1];
const barDs = paths.slice(1).map((p) => p.match(/ d="([^"]+)"/)[1]);

// Weißen Pfad in Ball (oben) und Schriftzug (unten) trennen.
const sub = whiteD.split(/(?=M)/);
const maxY = (d) => Math.max(...[...d.matchAll(/[-\d.]+\s([-\d.]+)/g)].map((m) => +m[1]));
const ballD = sub.filter((d) => maxY(d) < 680).join('');
const textD = sub.filter((d) => maxY(d) >= 680).join('');

const out = 'public/icons';
fs.mkdirSync(out, { recursive: true });
const png = (svg, size, file) =>
  fs.writeFileSync(file, new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng());

// Inhalt (Ball, Balken, Schrift) ohne Kachel
const content = `<path fill="#FFFFFF" fill-rule="evenodd" d="${whiteD}"/>${barDs
  .map((d) => `<path fill="url(#speed)" d="${d}"/>`)
  .join('')}`;
const bgRect = (rx) => `<rect width="1254" height="1254" rx="${rx}" fill="url(#bg)"/>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254">${defs}${body}</svg>`;

// 1) Standard-Icons: Original mit abgerundeter Kachel
fs.copyFileSync('design/evnly.svg', 'public/favicon.svg');
png(src, 192, `${out}/icon-192.png`);
png(src, 512, `${out}/icon-512.png`);
png(src, 32, `${out}/favicon-32.png`);
// 2) Apple Touch Icon: vollflächig (iOS rundet selbst ab)
png(svg(bgRect(0) + content), 180, `${out}/apple-touch-icon.png`);
// 3) Maskable: vollflächig, Inhalt in die 80%-Sicherheitszone skaliert
const cx = 646, cy = 546; // Mitte des Inhalts
const s = 0.72;
png(
  svg(bgRect(0) + `<g transform="translate(627 627) scale(${s}) translate(${-cx} ${-cy})">${content}</g>`),
  512,
  `${out}/maskable-512.png`,
);

// 4) Pfade für das Header-Logo als TS-Modul
fs.writeFileSync(
  'src/ui/logoPaths.ts',
  `// generiert von scripts/gen-icons.mjs – nicht von Hand ändern\n` +
    `export const BALL_D = ${JSON.stringify(ballD)};\n` +
    `export const TEXT_D = ${JSON.stringify(textD)};\n` +
    `export const BAR_DS = ${JSON.stringify(barDs)};\n`,
);
console.log('Icons erzeugt in', out);
