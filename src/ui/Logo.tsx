import { BALL_D, BAR_DS, TEXT_D } from './logoPaths';

/** Logo ohne Kachel; Weiß folgt der Textfarbe, damit es in beiden Themes funktioniert. */
export function Logo({ height = 28, wordmark = true }: { height?: number; wordmark?: boolean }) {
  const vb = wordmark ? '120 180 1050 735' : '280 180 780 470';
  const [, , w, h] = vb.split(' ').map(Number);
  return (
    <svg
      viewBox={vb}
      height={height}
      width={(height * w) / h}
      role="img"
      aria-label="evnly"
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id="evnly-speed" x1="0" y1="0" x2="1" y2=".35">
          <stop offset="0" stopColor="#69E974" />
          <stop offset="1" stopColor="#28D06F" />
        </linearGradient>
      </defs>
      <path fill="currentColor" fillRule="evenodd" d={BALL_D} />
      {wordmark && <path fill="currentColor" fillRule="evenodd" d={TEXT_D} />}
      {BAR_DS.map((d) => (
        <path key={d} fill="url(#evnly-speed)" d={d} />
      ))}
    </svg>
  );
}
