import type { CSSProperties } from 'react';
import type { WeaponSpec } from '../lib/weapons';

interface WeaponOverlayProps {
  weapon: WeaponSpec;
  shotSeq: number;
  isReloading: boolean;
  inCover: boolean;
}

function PistolView() {
  return (
    <svg viewBox="0 0 420 280" className="w-[min(46vw,340px)] h-auto drop-shadow-[0_18px_28px_rgba(0,0,0,0.85)]">
      <defs>
        <linearGradient id="gunMetal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4f545c" />
          <stop offset="35%" stopColor="#272a30" />
          <stop offset="100%" stopColor="#14161a" />
        </linearGradient>
        <linearGradient id="slideTop" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#1c1f24" />
          <stop offset="50%" stopColor="#5d636e" />
          <stop offset="100%" stopColor="#2a2e35" />
        </linearGradient>
      </defs>
      {/* Tactical glove / support hand silhouette */}
      <path d="M210 278 C215 215 245 182 292 184 L365 205 L385 278 Z" fill="#1b1c1f" stroke="#2d3035" strokeWidth="2" />
      {/* Grip */}
      <path d="M225 148 L295 156 L328 278 L252 278 Z" fill="#1d1f23" stroke="#0d0e11" strokeWidth="2" />
      <path d="M250 185 L292 190 M255 204 L297 209 M260 223 L302 228" stroke="#30343c" strokeWidth="3" strokeLinecap="round" />
      {/* Trigger guard & trigger */}
      <path d="M180 148 L230 152 L222 188 L184 184 Z" fill="none" stroke="#1f2228" strokeWidth="8" strokeLinejoin="round" />
      <path d="M204 152 Q212 168 205 178" fill="none" stroke="#626873" strokeWidth="4" strokeLinecap="round" />
      {/* Lower frame & rail */}
      <path d="M118 118 L290 124 L292 156 L118 148 Z" fill="#202328" stroke="#0f1114" strokeWidth="2" />
      <rect x="128" y="138" width="12" height="5" rx="1" fill="#0d0f12" />
      <rect x="148" y="139" width="12" height="5" rx="1" fill="#0d0f12" />
      {/* Slide */}
      <path d="M108 82 L292 92 L296 128 L108 118 Z" fill="url(#gunMetal)" stroke="#0f1114" strokeWidth="2" />
      <path d="M110 82 L290 92 L288 99 L110 89 Z" fill="url(#slideTop)" />
      {/* Ejection port */}
      <rect x="195" y="92" width="44" height="12" rx="1" transform="rotate(3 195 92)" fill="#111316" stroke="#454a54" strokeWidth="1" />
      {/* Slide serrations */}
      {[252, 260, 268, 276, 284].map((x) => (
        <line key={x} x1={x} y1="95" x2={x - 3} y2="122" stroke="#15171b" strokeWidth="2.5" />
      ))}
      {/* Iron sights */}
      <rect x="115" y="74" width="10" height="9" rx="1" fill="#181a1f" />
      <circle cx="120" cy="77" r="1.5" fill="#7dffb2" />
      <rect x="275" y="83" width="12" height="10" rx="1" fill="#181a1f" />
      <circle cx="281" cy="87" r="1.5" fill="#7dffb2" />
    </svg>
  );
}

function CarbineView() {
  return (
    <svg viewBox="0 0 500 280" className="w-[min(56vw,430px)] h-auto drop-shadow-[0_18px_28px_rgba(0,0,0,0.88)]">
      <defs>
        <linearGradient id="carbineMetal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#464b54" />
          <stop offset="45%" stopColor="#23262b" />
          <stop offset="100%" stopColor="#121417" />
        </linearGradient>
      </defs>
      {/* Barrel & flash hider */}
      <rect x="38" y="86" width="95" height="12" rx="2" fill="#1b1d22" />
      <rect x="24" y="83" width="18" height="18" rx="2" fill="#2c3037" stroke="#101215" />
      {/* Handguard with M-LOK slots */}
      <path d="M126 76 L262 82 L262 126 L126 118 Z" fill="url(#carbineMetal)" stroke="#0f1114" strokeWidth="2" />
      {[140, 166, 192, 218].map((x) => (
        <rect key={x} x={x} y="96" width="16" height="6" rx="2" fill="#101216" />
      ))}
      {/* Red dot optic on rail */}
      <rect x="280" y="60" width="44" height="22" rx="2" fill="#1f2228" stroke="#0d0e11" strokeWidth="2" />
      <rect x="292" y="64" width="22" height="13" rx="1" fill="#152028" />
      <circle cx="303" cy="70.5" r="2.2" fill="#ff3b3b" />
      {/* Upper + lower receiver */}
      <path d="M262 80 L388 88 L392 146 L262 138 Z" fill="url(#carbineMetal)" stroke="#0f1114" strokeWidth="2" />
      {/* Picatinny top rail */}
      <rect x="130" y="75" width="248" height="6" fill="#3a3f47" />
      {/* Magazine */}
      <path d="M254 136 L296 138 L280 232 L240 226 Z" fill="#1e2126" stroke="#0d0f12" strokeWidth="2" />
      {/* Pistol grip */}
      <path d="M332 142 L370 146 L398 258 L350 256 Z" fill="#191b1f" stroke="#0d0f12" strokeWidth="2" />
      {/* Buffer tube / stock */}
      <path d="M388 94 L496 102 L496 144 L390 132 Z" fill="#23262b" stroke="#0f1114" strokeWidth="2" />
      {/* Hand silhouette */}
      <path d="M210 278 C215 210 245 162 290 162 L350 185 L370 278 Z" fill="#191a1e" />
    </svg>
  );
}

function ShotgunView() {
  return (
    <svg viewBox="0 0 500 280" className="w-[min(56vw,430px)] h-auto drop-shadow-[0_18px_28px_rgba(0,0,0,0.9)]">
      <defs>
        <linearGradient id="sgSteel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#585e68" />
          <stop offset="40%" stopColor="#2b2f36" />
          <stop offset="100%" stopColor="#14161a" />
        </linearGradient>
      </defs>
      {/* Twin barrel / mag tube */}
      <rect x="26" y="84" width="268" height="16" rx="2" fill="url(#sgSteel)" stroke="#0f1114" strokeWidth="2" />
      <rect x="44" y="104" width="242" height="14" rx="2" fill="#202328" stroke="#0f1114" strokeWidth="2" />
      {/* Pump forend */}
      <rect x="136" y="101" width="96" height="28" rx="4" fill="#1d1b18" stroke="#0e0d0b" strokeWidth="2" />
      {[150, 162, 174, 186, 198, 210, 222].map((x) => (
        <line key={x} x1={x} y1="104" x2={x} y2="126" stroke="#3b362f" strokeWidth="3" />
      ))}
      {/* Receiver */}
      <path d="M276 82 L392 90 L396 144 L276 136 Z" fill="url(#sgSteel)" stroke="#0f1114" strokeWidth="2" />
      {/* Ejection port */}
      <rect x="308" y="96" width="48" height="16" rx="2" fill="#111316" stroke="#474d56" />
      {/* Stock */}
      <path d="M392 102 L498 128 L498 202 L386 144 Z" fill="#22201d" stroke="#100f0d" strokeWidth="2" />
      {/* Grip / hand */}
      <path d="M322 138 L372 146 L402 276 L342 276 Z" fill="#191b1f" />
      {/* Bead front sight */}
      <circle cx="34" cy="80" r="4" fill="#ff9f43" stroke="#111" strokeWidth="1" />
    </svg>
  );
}

function MarksmanView() {
  return (
    <svg viewBox="0 0 520 280" className="w-[min(58vw,450px)] h-auto drop-shadow-[0_18px_28px_rgba(0,0,0,0.9)]">
      <defs>
        <linearGradient id="dmrMetal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#525861" />
          <stop offset="40%" stopColor="#262a30" />
          <stop offset="100%" stopColor="#121417" />
        </linearGradient>
      </defs>
      {/* Suppressor */}
      <rect x="14" y="88" width="76" height="18" rx="3" fill="#1a1c20" stroke="#0d0f12" strokeWidth="2" />
      {/* Barrel & long handguard */}
      <rect x="88" y="92" width="184" height="10" fill="#2c3037" />
      <path d="M124 80 L282 86 L282 126 L124 118 Z" fill="url(#dmrMetal)" stroke="#0f1114" strokeWidth="2" />
      {/* Long-range optic scope */}
      <rect x="224" y="54" width="132" height="22" rx="4" fill="#181a1f" stroke="#0c0d10" strokeWidth="2" />
      <rect x="210" y="48" width="24" height="34" rx="3" fill="#252930" stroke="#0c0d10" strokeWidth="2" />
      <rect x="348" y="50" width="20" height="30" rx="2" fill="#252930" stroke="#0c0d10" strokeWidth="2" />
      <rect x="262" y="74" width="12" height="12" fill="#1f2228" />
      <rect x="318" y="74" width="12" height="12" fill="#1f2228" />
      {/* Receiver */}
      <path d="M280 84 L402 92 L406 146 L280 138 Z" fill="url(#dmrMetal)" stroke="#0f1114" strokeWidth="2" />
      {/* Straight 20-rd DMR mag */}
      <path d="M284 138 L322 140 L314 218 L276 214 Z" fill="#202328" stroke="#0d0f12" strokeWidth="2" />
      {/* Grip & stock */}
      <path d="M350 144 L388 148 L412 260 L368 258 Z" fill="#191b1f" stroke="#0d0f12" strokeWidth="2" />
      <path d="M402 96 L512 106 L512 158 L404 138 Z" fill="#23262b" stroke="#0f1114" strokeWidth="2" />
    </svg>
  );
}

export function WeaponOverlay({ weapon, shotSeq, isReloading, inCover }: WeaponOverlayProps) {
  const recoilStyle = {
    '--recoil-y': `${weapon.recoilY}px`,
    '--recoil-rot': `${weapon.recoilRot}deg`,
    '--recoil-x': '4px',
  } as CSSProperties;

  const flashRot = `${((shotSeq * 47) % 180) - 90}deg`;

  return (
    <div
      className={`pointer-events-none fixed bottom-[-10px] right-[8%] z-20 transition-all duration-200 ${
        inCover ? 'translate-y-28 opacity-40 rotate-6' : isReloading ? 'translate-y-20 rotate-12 opacity-90' : 'translate-y-0 opacity-100'
      }`}
    >
      <div
        key={shotSeq}
        style={recoilStyle}
        className={shotSeq > 0 ? 'animate-recoil relative' : 'relative'}
      >
        {/* Muzzle flash */}
        {shotSeq > 0 && !isReloading && !inCover && (
          <div
            style={{ '--flash-rot': flashRot } as CSSProperties}
            className="animate-muzzle absolute left-[18%] top-[28%] h-24 w-24 rounded-full bg-amber-300/90 blur-[2px]"
          >
            <div className="h-full w-full rounded-full bg-[radial-gradient(circle,#fff7cc_0%,#ffb020_42%,rgba(255,90,0,0)_72%)]" />
          </div>
        )}

        {/* Ejected brass shell */}
        {shotSeq > 0 && !isReloading && !inCover && (
          <div className="animate-shell absolute left-[52%] top-[34%] h-2 w-4 rounded-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]" />
        )}

        {weapon.id === 'pistol_9mm' && <PistolView />}
        {weapon.id === 'carbine_556' && <CarbineView />}
        {weapon.id === 'shotgun_12g' && <ShotgunView />}
        {weapon.id === 'marksman_308' && <MarksmanView />}
      </div>
    </div>
  );
}
