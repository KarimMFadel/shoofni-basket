import { useId, useState } from 'react';
import { t } from '../lang';
import boy from '../art/player-boy.webp';
import girl from '../art/player-girl.webp';
import type { Player } from '../api';
import { digits } from '../format';
import { positions } from '../words';
import { Icon } from './icon';

/** The player's photo, or the painting when there is none or its link has run out. The name is always beside it, and the painting says that it isn't them. */
export function Face({ of, photo }: { of: Player['category']; photo?: string }) {
  const [broken, setBroken] = useState<string>();
  const own = photo !== broken && photo;
  return (
    <div className={own ? 'face own' : 'face'}>
      <img src={own || (of === 'girls' ? girl : boy)} alt="" onError={() => setBroken(photo)} />
      {!own && (
        <span className="none">
          <Icon name="user" />
          <span>{t('من غير صورة', 'No photo')}</span>
        </span>
      )}
    </div>
  );
}

type Position = Player['position'];
/** Where each position stands on the half court below, as in the app, and its usual number. The court never turns with the language. */
const spots: Record<Position, [x: number, y: number, number: number]> = {
  point_guard: [150, 208, 1],
  shooting_guard: [248, 158, 2],
  small_forward: [52, 158, 3],
  power_forward: [208, 78, 4],
  center: [94, 58, 5],
};

function Floor({ at, also = [] }: { at?: Position; also?: Position[] }) {
  const [x, y, number] = at ? spots[at] : [0, 0, 0],
    names = [at, ...also].map((p) => p && positions[p]).join(t('، ', ', '));
  return (
    <svg
      className="court"
      viewBox="0 0 300 250"
      {...(at ? { role: 'img', 'aria-label': t(`المكان في الملعب: ${names}`, `Place on the court: ${names}`) } : { 'aria-hidden': true })}
    >
      <rect className="floor" width="300" height="250" rx="10" />
      <rect className="key" x="101" y="1" width="98" height="115" />
      <path
        className="line"
        d="M1,1H299V249H1ZM101,1V116H199V1M150,80a36,36 0 1 0 0,72a36,36 0 1 0 0,-72M18,1V52A134,134 0 0 0 282,52V1M132,22H168M150,24a7,7 0 1 0 0,14a7,7 0 1 0 0,-14M112,249A38,38 0 0 1 188,249"
      />
      {also.map((p) => (
        <g key={p} className="also">
          <circle cx={spots[p][0]} cy={spots[p][1]} r="20" />
          <text x={spots[p][0]} y={spots[p][1] + 9} textAnchor="middle" fontSize="26">
            {digits(spots[p][2])}
          </text>
        </g>
      ))}
      {at && (
        <>
          <circle className="halo" cx={x} cy={y} r="36" />
          <circle className="dot" cx={x} cy={y} r="22" />
          <text x={x} y={y + 10} textAnchor="middle" fontSize="30">
            {digits(number)}
          </text>
        </>
      )}
    </svg>
  );
}

/** The main position is filled, and the others are rings. */
export const Court = ({ at, also }: { at?: Position; also?: Position[] }) => <Floor at={at} also={also} />;

interface CourtPickProps {
  label: string;
  value: Position | undefined;
  onChange: (value: Position) => void;
  error?: string | false;
}

/** The five positions, chosen by where the player stands. */
export function CourtPick({ label, value, onChange, error }: CourtPickProps) {
  const id = useId();
  return (
    <fieldset className="pick" aria-describedby={error ? `${id}-hint` : undefined} aria-invalid={error ? true : undefined}>
      <legend>{label}</legend>
      <p className="quiet">{t('دوس على المكان في الملعب', 'Press the place on the court')}</p>
      {error && (
        <p id={`${id}-hint`} className="problem">
          {error}
        </p>
      )}
      <div className="spots">
        <Floor />
        {(Object.keys(spots) as Position[]).map((key) => {
          const [x, y, number] = spots[key];
          return (
            <label key={key} style={{ left: `${x / 3}%`, top: `${y / 2.5}%` }}>
              <input type="radio" name={id} checked={value === key} onChange={() => onChange(key)} />
              <i aria-hidden="true">{digits(number)}</i>
              <span>{positions[key]}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
