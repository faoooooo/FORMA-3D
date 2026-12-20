import React from 'react';

export const StaplePreviewSvg: React.FC<{ subtype: string; color?: string }> = ({
  subtype,
  color = '#6366f1',
}) => {
  switch (subtype) {
    case 'standard_door':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="24" y="4" width="32" height="48" rx="1.5" fill="#2d313b" />
          <rect x="27" y="7" width="26" height="45" fill="#ded6cb" />
          <rect x="31" y="11" width="18" height="16" rx="1" fill="none" stroke="#b9afa2" strokeWidth="1.5" />
          <rect x="31" y="31" width="18" height="15" rx="1" fill="none" stroke="#b9afa2" strokeWidth="1.5" />
          <circle cx="49" cy="30" r="2" fill="#c9a562" />
        </svg>
      );
    case 'double_door':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="14" y="4" width="52" height="48" rx="1.5" fill="#2d313b" />
          <rect x="17" y="7" width="22.5" height="45" fill="#e5e0d8" />
          <rect x="40.5" y="7" width="22.5" height="45" fill="#e5e0d8" />
          <rect x="21" y="11" width="14.5" height="27" fill="#bae6fd" fillOpacity="0.65" stroke="#94a3b8" strokeWidth="1" />
          <rect x="44.5" y="11" width="14.5" height="27" fill="#bae6fd" fillOpacity="0.65" stroke="#94a3b8" strokeWidth="1" />
          <circle cx="37" cy="31" r="1.6" fill="#c9a562" />
          <circle cx="43" cy="31" r="1.6" fill="#c9a562" />
        </svg>
      );
    case 'sliding_door':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="10" y="5" width="60" height="46" rx="1.5" fill="#252830" />
          <rect x="13" y="8" width="27" height="40" fill="#bae6fd" fillOpacity="0.55" stroke="#475569" strokeWidth="1.5" />
          <rect x="40" y="8" width="27" height="40" fill="#e0f2fe" fillOpacity="0.45" stroke="#475569" strokeWidth="1.5" />
          <line x1="18" y1="22" x2="26" y2="14" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" />
          <line x1="46" y1="26" x2="54" y2="18" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" />
          <rect x="36" y="23" width="2" height="10" rx="1" fill="#d4af6a" />
        </svg>
      );
    case 'picture_window':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="12" y="10" width="56" height="34" rx="1.5" fill="#24272e" />
          <rect x="16" y="14" width="48" height="26" fill="url(#winGrad)" />
          <rect x="10" y="44" width="60" height="3.5" rx="1" fill="#e2ddd5" />
          <defs>
            <linearGradient id="winGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#bae6fd" />
              <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.6" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'casement_window':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="16" y="9" width="48" height="35" rx="1.5" fill="#24272e" />
          <rect x="20" y="13" width="18.5" height="27" fill="#bae6fd" fillOpacity="0.7" />
          <rect x="41.5" y="13" width="18.5" height="27" fill="#bae6fd" fillOpacity="0.7" />
          <rect x="14" y="44" width="52" height="3.5" rx="1" fill="#e2ddd5" />
        </svg>
      );
    case 'floor_window':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="14" y="4" width="52" height="48" rx="1" fill="#1e2128" />
          <rect x="17" y="7" width="21.5" height="22" fill="#bae6fd" fillOpacity="0.65" />
          <rect x="41.5" y="7" width="21.5" height="22" fill="#bae6fd" fillOpacity="0.65" />
          <rect x="17" y="32" width="21.5" height="17" fill="#bae6fd" fillOpacity="0.55" />
          <rect x="41.5" y="32" width="21.5" height="17" fill="#bae6fd" fillOpacity="0.55" />
        </svg>
      );
    case 'clerestory_window':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="8" y="18" width="64" height="18" rx="1.5" fill="#24272e" />
          <rect x="11" y="21" width="58" height="12" fill="#bae6fd" fillOpacity="0.75" />
          <rect x="6" y="36" width="68" height="3" rx="1" fill="#e2ddd5" />
        </svg>
      );
    case 'wall_tv':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="10" y="10" width="60" height="36" rx="2.5" fill="#14161b" stroke="#334155" strokeWidth="1.5" />
          <rect x="13" y="13" width="54" height="30" rx="1" fill="#0f172a" />
          <path d="M16 40 L34 22 L46 32 L58 18 L64 24 L64 40 Z" fill="#312e81" fillOpacity="0.55" />
          <circle cx="54" cy="20" r="3" fill="#818cf8" fillOpacity="0.65" />
        </svg>
      );
    case 'stand_tv':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="13" y="8" width="54" height="32" rx="2" fill="#14161b" stroke="#334155" strokeWidth="1.5" />
          <rect x="16" y="11" width="48" height="26" fill="#0f172a" />
          <path d="M26 40 L22 49 M54 40 L58 49" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="18" y1="49" x2="62" y2="49" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'ceiling_light':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <ellipse cx="40" cy="24" rx="20" ry="7" fill="#23262e" />
          <ellipse cx="40" cy="27" rx="16" ry="5" fill="#fef3c7" />
          <path d="M24 30 L14 52 L66 52 L56 30 Z" fill="#fef3c7" fillOpacity="0.16" />
        </svg>
      );
    case 'rug':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <polygon points="18,16 62,16 70,42 10,42" fill="#d5cdc0" stroke="#a89f91" strokeWidth="1.5" />
          <polygon points="22,20 58,20 64,38 16,38" fill="none" stroke="#9b9182" strokeWidth="1" strokeDasharray="3 2" />
        </svg>
      );
    case 'wall_art':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="22" y="6" width="36" height="44" rx="1" fill="#302925" />
          <rect x="25" y="9" width="30" height="38" fill="#f5f0e8" />
          <rect x="30" y="15" width="20" height="24" rx="1" fill={color || '#a45d41'} />
          <circle cx="40" cy="24" r="6" fill="#e8d8c8" fillOpacity="0.7" />
        </svg>
      );
    case 'mirror':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="27" y="4" width="26" height="48" rx="13" fill="#c29e5e" />
          <rect x="29.5" y="6.5" width="21" height="43" rx="10.5" fill="#cbd5e1" />
          <line x1="33" y1="22" x2="46" y2="12" stroke="#ffffff" strokeWidth="2" strokeOpacity="0.85" />
          <line x1="33" y1="30" x2="48" y2="18" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.6" />
        </svg>
      );
    case 'partition_wall':
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <polygon points="14,14 60,8 66,11 66,46 20,50 14,47" fill="#d6cfc4" stroke="#94a3b8" strokeWidth="1" />
          <polygon points="14,14 60,8 60,44 14,47" fill="#e8e2d9" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 80 56" className="w-full h-14">
          <rect x="22" y="12" width="36" height="32" rx="4" fill={color} fillOpacity="0.3" stroke={color} strokeWidth="2" />
        </svg>
      );
  }
};
