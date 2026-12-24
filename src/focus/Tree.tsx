type Props = {
  progress: number; // 0 = seed, 1 = grown tree
  color: string;
  withered?: boolean;
  burned?: boolean; // charred trunk, no leaves: the fire got it
  size?: number;
  className?: string;
};

const clamp = (n: number) => Math.min(Math.max(n, 0), 1);
const ease = (t: number) => 1 - (1 - t) ** 3;

/** Forest-style tree that grows with focus time: seed → sprout → sapling → full crown. */
export function Tree({ progress, color, withered, burned, size = 120, className = '' }: Props) {
  if (burned) {
    return (
      <svg viewBox="0 0 100 100" width={size} height={size} className={`tree is-burned ${className}`} aria-hidden>
        <ellipse cx="50" cy="93" rx="22" ry="4.5" fill="#2a2522" opacity=".7" />
        <path d="M46 93 L48 40 L52 40 L54 93 Z" fill="#1c1917" />
        <path d="M49.5 62 q -10 -6 -15 -17" stroke="#1c1917" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M50.5 52 q 9 -5 13 -15" stroke="#1c1917" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M50 40 l -2 -9 M50 40 l 3 -7" stroke="#1c1917" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M49 70 l 2 6 M51 55 l -1.5 5" stroke="#57534e" strokeWidth=".8" />
        <circle cx="47" cy="91" r="1" fill="#f97316" opacity=".8" />
      </svg>
    );
  }
  const p = clamp(progress);
  const sprout = ease(clamp(p / 0.25)); // 0–25%: stem and two leaves
  const trunk = ease(clamp((p - 0.15) / 0.55)); // trunk grows from 15% to 70%
  const crown = ease(clamp((p - 0.35) / 0.65)); // crown fills from 35% to 100%
  const leaf = withered ? '#8a7a5c' : color;
  const dark = withered ? '#5e5240' : `color-mix(in srgb, ${color} 70%, #0b1a0f)`;
  const light = withered ? '#a2927a' : `color-mix(in srgb, ${color} 65%, #ffffff)`;
  const trunkH = 6 + trunk * 42;
  const topY = 92 - trunkH;

  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`tree ${withered ? 'is-withered' : ''} ${className}`} aria-hidden>
      <ellipse cx="50" cy="93" rx={14 + crown * 16} ry="4" fill="rgba(0,0,0,.28)" />
      <path d="M30 93 Q50 86 70 93 Z" fill={withered ? '#5b4a36' : '#6b4f35'} />
      {p < 0.06 && <ellipse cx="50" cy="89" rx="3.2" ry="2.4" fill="#8b6a45" />}

      {/* stem + first leaves */}
      {sprout > 0 && trunk < 0.4 && (
        <g style={{ opacity: 1 - trunk * 2.5 }}>
          <path d={`M50 92 Q50 ${92 - sprout * 10} 50 ${92 - sprout * 16}`} stroke={dark} strokeWidth="2" fill="none" strokeLinecap="round" />
          <ellipse cx={50 - 5 * sprout} cy={92 - sprout * 15} rx={5 * sprout} ry={2.6 * sprout} fill={leaf} transform={`rotate(-25 ${50 - 5 * sprout} ${92 - sprout * 15})`} />
          <ellipse cx={50 + 5 * sprout} cy={92 - sprout * 17} rx={5 * sprout} ry={2.6 * sprout} fill={light} transform={`rotate(25 ${50 + 5 * sprout} ${92 - sprout * 17})`} />
        </g>
      )}

      {/* trunk with two branches */}
      {trunk > 0 && (
        <g>
          <path d={`M47 92 L48.5 ${topY} L51.5 ${topY} L53 92 Z`} fill={withered ? '#4d3d2c' : '#7a5636'} />
          {trunk > 0.5 && (
            <>
              <path d={`M50 ${topY + trunkH * 0.45} q -9 -5 -13 -12`} stroke="#7a5636" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              <path d={`M50 ${topY + trunkH * 0.3} q 8 -4 12 -11`} stroke="#7a5636" strokeWidth="2" fill="none" strokeLinecap="round" />
            </>
          )}
        </g>
      )}

      {/* crown: overlapping blobs that inflate */}
      {crown > 0 && (
        <g transform={`translate(50 ${topY + 2}) scale(${crown}) translate(-50 ${-(topY + 2)})`} style={{ transformBox: 'view-box' }}>
          <circle cx="36" cy={topY + 4} r="14" fill={dark} />
          <circle cx="64" cy={topY + 2} r="15" fill={dark} />
          <circle cx="50" cy={topY - 10} r="19" fill={leaf} />
          <circle cx="38" cy={topY - 2} r="12" fill={leaf} />
          <circle cx="62" cy={topY - 4} r="13" fill={leaf} />
          <circle cx="44" cy={topY - 16} r="7" fill={light} opacity=".75" />
          <circle cx="58" cy={topY - 12} r="4.5" fill={light} opacity=".55" />
        </g>
      )}
    </svg>
  );
}
