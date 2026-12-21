import type { CSSProperties } from 'react';
import type { WeaponSpec } from '../lib/weapons';

interface WeaponOverlayProps {
  weapon: WeaponSpec;
  shotSeq: number;
  isReloading: boolean;
  inCover: boolean;
}

/**
 * First-person perspective 3D-shaded SVG viewmodels angled forward toward the center crosshair.
 */
function PistolFpsView() {
  return (
    <svg viewBox="0 0 420 340" className="h-auto w-[min(44vw,320px)] drop-shadow-[0_22px_28px_rgba(0,0,0,0.92)]">
      <defs>
        <linearGradient id="pistolSlideTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#6a717d" />
          <stop offset="45%" stopColor="#343840" />
          <stop offset="100%" stopColor="#17191d" />
        </linearGradient>
        <linearGradient id="pistolSide" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#1d2026" />
          <stop offset="60%" stopColor="#2e333c" />
          <stop offset="100%" stopColor="#121417" />
        </linearGradient>
        <linearGradient id="gloveGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a2826" />
          <stop offset="100%" stopColor="#121110" />
        </linearGradient>
      </defs>

      {/* Foreshortened barrel & recoil spring guide pointing toward crosshair (top-left) */}
      <ellipse cx="118" cy="86" rx="10" ry="8" fill="#0d0e11" stroke="#4d535e" strokeWidth="2" />
      <circle cx="118" cy="86" r="4.5" fill="#050507" />

      {/* Slide perspective top plane (narrow at front, wide at rear) */}
      <polygon
        points="110,74 134,70 256,122 204,142"
        fill="url(#pistolSlideTop)"
        stroke="#0e1013"
        strokeWidth="2"
      />
      {/* Slide right/outer side plane */}
      <polygon
        points="256,122 258,164 202,190 204,142"
        fill="url(#pistolSide)"
        stroke="#0e1013"
        strokeWidth="2"
      />
      {/* Slide left/inner side plane */}
      <polygon
        points="110,74 204,142 202,190 112,108"
        fill="#1a1d22"
        stroke="#0e1013"
        strokeWidth="2"
      />

      {/* Ejection port on top-right bevel */}
      <polygon points="154,90 184,102 174,112 145,98" fill="#0c0d10" stroke="#575e6b" strokeWidth="1" />

      {/* Rear serrations */}
      {[212, 222, 232, 242].map((x, i) => (
        <line
          key={x}
          x1={x}
          y1={138 - i * 4}
          x2={x - 2}
          y2={176 - i * 4}
          stroke="#101216"
          strokeWidth="3"
        />
      ))}

      {/* Front & Rear Tritium Iron Sights */}
      <polygon points="118,68 124,67 125,75 117,76" fill="#181a1f" />
      <circle cx="121" cy="70" r="1.8" fill="#84ff9e" />
      {/* Rear sight U-notch */}
      <polygon points="200,126 212,121 214,135 202,140" fill="#1a1c21" stroke="#0d0e11" />
      <polygon points="232,113 246,108 248,122 234,127" fill="#1a1c21" stroke="#0d0e11" />
      <circle cx="207" cy="129" r="1.8" fill="#84ff9e" />
      <circle cx="240" cy="116" r="1.8" fill="#84ff9e" />

      {/* Lower polymer frame & Picatinny rail */}
      <polygon points="114,108 202,190 256,164 252,188 184,218 116,126" fill="#16181c" stroke="#0b0c0e" strokeWidth="2" />

      {/* Grip & Tactical Gloved Hands */}
      <polygon points="206,184 260,168 308,338 228,338" fill="#1b1c20" stroke="#0b0c0e" strokeWidth="2" />
      {/* Right hand fingers wrapping grip */}
      <path
        d="M214,198 C258,194 294,216 324,258 L358,338 L226,338 C206,294 202,240 214,198 Z"
        fill="url(#gloveGrad)"
        stroke="#383532"
        strokeWidth="2"
      />
      {/* Knuckle armor detail */}
      <path d="M236,232 Q264,228 286,246" fill="none" stroke="#47433e" strokeWidth="4" strokeLinecap="round" />
      <path d="M230,258 Q260,254 282,272" fill="none" stroke="#47433e" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function CarbineFpsView() {
  return (
    <svg viewBox="0 0 460 350" className="h-auto w-[min(48vw,360px)] drop-shadow-[0_22px_30px_rgba(0,0,0,0.92)]">
      <defs>
        <linearGradient id="m4Metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#585f6b" />
          <stop offset="45%" stopColor="#292d34" />
          <stop offset="100%" stopColor="#121418" />
        </linearGradient>
        <linearGradient id="m4Fde" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#6e6250" />
          <stop offset="50%" stopColor="#423b30" />
          <stop offset="100%" stopColor="#1f1c17" />
        </linearGradient>
      </defs>

      {/* Suppressor / flash hider pointing forward toward crosshair */}
      <polygon points="88,62 110,56 154,84 132,94" fill="#1b1d22" stroke="#0d0e11" strokeWidth="2" />
      <ellipse cx="96" cy="64" rx="10" ry="7" fill="#090a0c" stroke="#464b54" strokeWidth="2" />

      {/* M-LOK Handguard receding in perspective */}
      <polygon points="128,84 162,74 268,128 220,148" fill="url(#m4Fde)" stroke="#11100e" strokeWidth="2" />
      <polygon points="128,84 220,148 220,192 128,118" fill="#2c2720" stroke="#11100e" strokeWidth="2" />
      <polygon points="268,128 272,174 220,192 220,148" fill="#3a332a" stroke="#11100e" strokeWidth="2" />

      {/* Top Picatinny rail spine */}
      <polygon points="136,78 156,73 298,140 274,150" fill="#23262c" />

      {/* Upper & Lower Receiver */}
      <polygon points="220,148 274,132 372,188 308,214" fill="url(#m4Metal)" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="220,148 308,214 306,274 218,194" fill="#1c1f24" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="372,188 378,248 306,274 308,214" fill="#282c33" stroke="#0d0e11" strokeWidth="2" />

      {/* Holographic / Red-Dot Optic in perspective */}
      <polygon points="232,110 262,100 302,124 270,136" fill="#1c1f24" stroke="#0b0c0e" strokeWidth="2" />
      <polygon points="232,110 270,136 270,162 232,134" fill="#15181c" stroke="#0b0c0e" strokeWidth="2" />
      {/* Optic glass & glowing red reticle */}
      <polygon points="242,116 266,132 266,152 242,134" fill="#132630" stroke="#39434f" strokeWidth="1.5" />
      <circle cx="254" cy="134" r="3" fill="#ff3b3b" />

      {/* Charging handle & Buffer tube */}
      <polygon points="318,218 378,196 456,246 456,310 342,276" fill="#202328" stroke="#0c0d10" strokeWidth="2" />

      {/* Gloved Support Hand & Grip */}
      <path d="M150,142 C180,152 204,174 214,206 L192,226 C168,200 144,180 136,162 Z" fill="#242220" stroke="#3b3733" strokeWidth="2" />
      <path d="M294,250 C338,244 378,272 404,350 L292,350 C278,308 278,270 294,250 Z" fill="#1f1e1c" stroke="#383532" strokeWidth="2" />
    </svg>
  );
}

function ShotgunFpsView() {
  return (
    <svg viewBox="0 0 460 350" className="h-auto w-[min(48vw,360px)] drop-shadow-[0_22px_30px_rgba(0,0,0,0.92)]">
      <defs>
        <linearGradient id="sgBarrel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#656d7a" />
          <stop offset="50%" stopColor="#2c3138" />
          <stop offset="100%" stopColor="#121418" />
        </linearGradient>
      </defs>

      {/* Barrel & under-tube pointing forward */}
      <polygon points="88,58 108,52 246,124 218,138" fill="url(#sgBarrel)" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="94,76 112,70 236,138 214,152" fill="#202328" stroke="#0d0e11" strokeWidth="2" />
      <ellipse cx="96" cy="59" rx="9" ry="7" fill="#090a0c" stroke="#535963" strokeWidth="2" />
      <circle cx="101" cy="53" r="3" fill="#ff9f43" />

      {/* Ribbed tactical pump forend */}
      <polygon points="154,104 184,92 252,130 220,148" fill="#262320" stroke="#0e0d0c" strokeWidth="2" />
      <polygon points="154,104 220,148 218,184 154,132" fill="#1a1816" stroke="#0e0d0c" strokeWidth="2" />

      {/* Heavy steel receiver */}
      <polygon points="220,136 268,120 374,180 314,206" fill="url(#sgBarrel)" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="220,136 314,206 312,262 218,180" fill="#1b1e23" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="374,180 378,236 312,262 314,206" fill="#272b32" stroke="#0d0e11" strokeWidth="2" />

      {/* Stock & Grip */}
      <polygon points="322,226 378,204 458,266 458,348 340,288" fill="#23201d" stroke="#0d0c0b" strokeWidth="2" />
      <path d="M294,244 C338,242 374,270 398,350 L290,350 C276,304 276,266 294,244 Z" fill="#1e1c1a" stroke="#3a3632" strokeWidth="2" />
    </svg>
  );
}

function MarksmanFpsView() {
  return (
    <svg viewBox="0 0 460 350" className="h-auto w-[min(48vw,360px)] drop-shadow-[0_22px_30px_rgba(0,0,0,0.92)]">
      <defs>
        <linearGradient id="dmrBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5c6370" />
          <stop offset="50%" stopColor="#2b2f37" />
          <stop offset="100%" stopColor="#121417" />
        </linearGradient>
      </defs>

      {/* Long suppressor */}
      <polygon points="74,56 96,50 156,82 132,94" fill="#1a1d22" stroke="#0c0d10" strokeWidth="2" />
      <ellipse cx="83" cy="57" rx="9" ry="7" fill="#07080a" stroke="#474d57" strokeWidth="2" />

      {/* Free-float handguard & receiver */}
      <polygon points="128,82 160,72 370,184 316,210" fill="url(#dmrBody)" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="128,82 316,210 314,264 128,116" fill="#1c1f25" stroke="#0d0e11" strokeWidth="2" />
      <polygon points="370,184 376,240 314,264 316,210" fill="#272b32" stroke="#0d0e11" strokeWidth="2" />

      {/* Precision Scope Tube + Ocular Bell */}
      <polygon points="196,86 224,76 318,128 286,142" fill="#191c20" stroke="#0b0c0e" strokeWidth="2" />
      <ellipse cx="304" cy="136" rx="22" ry="18" fill="#14161a" stroke="#3d434d" strokeWidth="2.5" />
      <ellipse cx="304" cy="136" rx="15" ry="12" fill="#10202b" />
      <line x1="292" y1="136" x2="316" y2="136" stroke="#84ff9e" strokeWidth="1" opacity="0.7" />
      <line x1="304" y1="126" x2="304" y2="146" stroke="#84ff9e" strokeWidth="1" opacity="0.7" />

      {/* Stock & Grip */}
      <polygon points="324,224 376,204 458,260 458,334 342,282" fill="#22252b" stroke="#0c0d10" strokeWidth="2" />
      <path d="M294,244 C338,242 374,270 398,350 L290,350 C276,304 276,266 294,244 Z" fill="#1e1c1a" stroke="#3a3632" strokeWidth="2" />
    </svg>
  );
}

export function WeaponOverlay({ weapon, shotSeq, isReloading, inCover }: WeaponOverlayProps) {
  const recoilStyle = {
    '--recoil-y': `${weapon.recoilY}px`,
    '--recoil-rot': `${weapon.recoilRot}deg`,
    '--recoil-x': '8px',
  } as CSSProperties;

  const flashRot = `${((shotSeq * 47) % 180) - 90}deg`;

  return (
    <div
      className={`pointer-events-none fixed bottom-[-18px] right-[12%] z-20 transition-all duration-200 ${
        inCover
          ? 'translate-y-32 rotate-12 opacity-40'
          : isReloading
            ? 'translate-y-24 rotate-12 opacity-90'
            : 'translate-y-0 opacity-100'
      }`}
    >
      <div
        key={shotSeq}
        style={recoilStyle}
        className={shotSeq > 0 ? 'animate-recoil relative' : 'relative'}
      >
        {/* Muzzle flash at forward barrel tip */}
        {shotSeq > 0 && !isReloading && !inCover && (
          <div
            style={{ '--flash-rot': flashRot } as CSSProperties}
            className="animate-muzzle absolute left-[18%] top-[14%] h-24 w-24 rounded-full bg-amber-300/90 blur-[2px]"
          >
            <div className="h-full w-full rounded-full bg-[radial-gradient(circle,#fff7cc_0%,#ffb020_42%,rgba(255,90,0,0)_72%)]" />
          </div>
        )}

        {/* Ejected brass shell */}
        {shotSeq > 0 && !isReloading && !inCover && (
          <div className="animate-shell absolute left-[45%] top-[28%] h-2 w-4 rounded-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]" />
        )}

        {weapon.id === 'pistol_9mm' && <PistolFpsView />}
        {weapon.id === 'carbine_556' && <CarbineFpsView />}
        {weapon.id === 'shotgun_12g' && <ShotgunFpsView />}
        {weapon.id === 'marksman_308' && <MarksmanFpsView />}
      </div>
    </div>
  );
}
