import { useId } from 'react';
import type { AccomplishmentTier } from '../core/accomplishment';

interface AccomplishmentCrestProps {
  tier: AccomplishmentTier;
  size?: 'hero' | 'badge';
  animated?: boolean;
}

const AP_TICKS = Array.from({ length: 24 }, (_, i) => i * 15);
const EQ_TICKS = Array.from({ length: 12 }, (_, i) => i * 30);

export function AccomplishmentCrest({
  tier,
  size = 'hero',
  animated = false,
}: AccomplishmentCrestProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `kf-crest-g-${uid}`;
  const gradAltId = `kf-crest-a-${uid}`;
  const dim = size === 'hero' ? 120 : 44;
  const cls = [
    'kf-crest',
    `kf-crest--${size}`,
    `kf-crest--${tier}`,
    animated ? 'kf-crest--anim' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      className={cls}
      width={dim}
      height={dim}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      data-testid="accomplishment-crest"
      data-tier={tier}
    >
      <defs>
        <linearGradient id={gradId} x1="16" y1="12" x2="104" y2="108" gradientUnits="userSpaceOnUse">
          {tier === 'all-perfect' && (
            <>
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="48%" stopColor="#F4F2ED" />
              <stop offset="100%" stopColor="#FDE047" />
            </>
          )}
          {tier === 'full-combo-s' && (
            <>
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="60%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#F59E0B" />
            </>
          )}
          {tier === 'full-combo' && (
            <>
              <stop offset="0%" stopColor="#A5F3FC" />
              <stop offset="100%" stopColor="#38BDF8" />
            </>
          )}
          {tier === 'clear-high' && (
            <>
              <stop offset="0%" stopColor="#86EFAC" />
              <stop offset="100%" stopColor="#22C55E" />
            </>
          )}
          {tier === 'clear-pass' && (
            <>
              <stop offset="0%" stopColor="#FCD34D" />
              <stop offset="100%" stopColor="#F59E0B" />
            </>
          )}
          {tier === 'failed' && (
            <>
              <stop offset="0%" stopColor="#FF5A4E" />
              <stop offset="100%" stopColor="#991B1B" />
            </>
          )}
        </linearGradient>
        <linearGradient id={gradAltId} x1="108" y1="16" x2="12" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>

      {tier === 'all-perfect' && (
        <g>
          <g className="kf-crest-spin-slow" style={{ transformOrigin: '60px 60px' }}>
            <circle cx="60" cy="60" r="52" stroke={`url(#${gradId})`} strokeWidth="1.2" opacity="0.55" />
            {AP_TICKS.map((deg) => (
              <line
                key={deg}
                x1="60"
                y1={deg % 45 === 0 ? '4' : '7'}
                x2="60"
                y2="12"
                stroke={deg % 90 === 0 ? '#FDE047' : '#F4F2ED'}
                strokeWidth={deg % 90 === 0 ? '2' : '1'}
                opacity={deg % 45 === 0 ? '0.95' : '0.45'}
                transform={`rotate(${deg} 60 60)`}
              />
            ))}
          </g>
          <polygon
            points="60,15 70,40 94,26 80,50 105,60 80,70 94,94 70,80 60,105 50,80 26,94 40,70 15,60 40,50 26,26 50,40"
            fill={`url(#${gradId})`}
            fillOpacity="0.18"
            stroke={`url(#${gradId})`}
            strokeWidth="2"
            strokeLinejoin="miter"
          />
          <polygon points="60,29 81,60 60,91 39,60" stroke="#F4F2ED" strokeWidth="1.6" fill={`url(#${gradId})`} fillOpacity="0.24" />
          <polygon points="60,42 73,60 60,78 47,60" fill={`url(#${gradId})`} />
          <polygon points="60,52 66,60 60,68 54,60" fill="#050507" />
        </g>
      )}

      {tier === 'full-combo-s' && (
        <g>
          <circle cx="60" cy="60" r="50" stroke={`url(#${gradAltId})`} strokeWidth="1.2" strokeDasharray="6 4" opacity="0.7" />
          <polyline points="20,40 42,60 20,80" stroke={`url(#${gradId})`} strokeWidth="4" strokeLinecap="square" />
          <polyline points="30,30 50,60 30,90" stroke={`url(#${gradAltId})`} strokeWidth="2.4" strokeLinecap="square" opacity="0.9" />
          <polyline points="100,40 78,60 100,80" stroke={`url(#${gradId})`} strokeWidth="4" strokeLinecap="square" />
          <polyline points="90,30 70,60 90,90" stroke={`url(#${gradAltId})`} strokeWidth="2.4" strokeLinecap="square" opacity="0.9" />
          <polygon points="60,22 84,60 60,98 36,60" fill={`url(#${gradId})`} fillOpacity="0.18" stroke={`url(#${gradId})`} strokeWidth="2.2" />
          <polygon points="60,36 73,60 60,84 47,60" fill={`url(#${gradAltId})`} fillOpacity="0.28" stroke="#F4F2ED" strokeWidth="1.4" />
          <line x1="60" y1="22" x2="60" y2="98" stroke="#F4F2ED" strokeWidth="1" opacity="0.55" />
          <circle cx="60" cy="60" r="5.5" fill="#FDE047" />
        </g>
      )}

      {tier === 'full-combo' && (
        <g>
          <polygon
            points="60,12 102,36 102,84 60,108 18,84 18,36"
            stroke={`url(#${gradId})`}
            strokeWidth="2.2"
            fill={`url(#${gradId})`}
            fillOpacity="0.1"
          />
          <polygon points="44,32 68,46 68,74 44,88 20,74 20,46" stroke="#A5F3FC" strokeWidth="2" opacity="0.7" />
          <polygon points="76,32 100,46 100,74 76,88 52,74 52,46" stroke={`url(#${gradId})`} strokeWidth="2" opacity="0.88" />
          <rect x="30" y="56" width="60" height="8" rx="1" fill="#050507" stroke={`url(#${gradId})`} strokeWidth="2" />
          <line x1="12" y1="60" x2="30" y2="60" stroke="#A5F3FC" strokeWidth="2" />
          <line x1="90" y1="60" x2="108" y2="60" stroke="#A5F3FC" strokeWidth="2" />
          <circle cx="60" cy="60" r="3.5" fill="#F4F2ED" />
        </g>
      )}

      {tier === 'clear-high' && (
        <g>
          <circle cx="60" cy="60" r="48" stroke={`url(#${gradId})`} strokeWidth="1.8" opacity="0.85" />
          <circle cx="60" cy="60" r="38" stroke="#86EFAC" strokeWidth="1" strokeDasharray="3 5" opacity="0.55" />
          {EQ_TICKS.map((deg) => (
            <line key={deg} x1="60" y1="6" x2="60" y2={deg % 90 === 0 ? '18' : '12'} stroke={`url(#${gradId})`} strokeWidth={deg % 90 === 0 ? '2.4' : '1.2'} transform={`rotate(${deg} 60 60)`} />
          ))}
          <polyline points="38,62 53,77 84,44" stroke={`url(#${gradId})`} strokeWidth="6" strokeLinecap="square" strokeLinejoin="miter" />
          <polyline points="38,62 53,77 84,44" stroke="#F4F2ED" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" opacity="0.85" />
        </g>
      )}

      {tier === 'clear-pass' && (
        <g>
          <path d="M 18 52 A 44 44 0 0 1 102 52" stroke={`url(#${gradId})`} strokeWidth="3.2" strokeLinecap="square" />
          <path d="M 102 68 A 44 44 0 0 1 18 68" stroke={`url(#${gradId})`} strokeWidth="3.2" strokeLinecap="square" opacity="0.7" />
          <path d="M 28 54 A 33 33 0 0 1 92 54" stroke="#FCD34D" strokeWidth="1.4" strokeDasharray="6 4" opacity="0.6" />
          <line x1="20" y1="60" x2="100" y2="60" stroke="#F4F2ED" strokeWidth="1.2" opacity="0.3" />
          <rect x="34" y="54" width="6" height="12" fill={`url(#${gradId})`} opacity="0.55" />
          <rect x="46" y="48" width="6" height="24" fill={`url(#${gradId})`} opacity="0.8" />
          <rect x="57" y="44" width="6" height="32" fill="#FCD34D" />
          <rect x="68" y="48" width="6" height="24" fill={`url(#${gradId})`} opacity="0.8" />
          <rect x="80" y="54" width="6" height="12" fill={`url(#${gradId})`} opacity="0.55" />
        </g>
      )}

      {tier === 'failed' && (
        <g>
          <circle cx="60" cy="60" r="50" stroke="#FF3D2E" strokeWidth="1.4" strokeDasharray="5 7" opacity="0.65" />
          <polygon points="56,16 19,58 49,71 58,28" fill="#7F1D1D" fillOpacity="0.35" stroke={`url(#${gradId})`} strokeWidth="2.4" />
          <polygon points="65,104 101,62 71,49 62,92" fill="#7F1D1D" fillOpacity="0.28" stroke={`url(#${gradId})`} strokeWidth="2.4" />
          <line x1="16" y1="90" x2="104" y2="29" stroke="#FF3D2E" strokeWidth="2" opacity="0.95" />
          <line x1="26" y1="94" x2="94" y2="47" stroke="#F4F2ED" strokeWidth="0.9" opacity="0.45" />
        </g>
      )}
    </svg>
  );
}
