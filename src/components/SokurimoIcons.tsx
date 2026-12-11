import React from 'react';

interface IconProps {
  className?: string;
}

// ==========================================
// 0. Brand Instrument Mark (Precision Optical Emblem)
// ==========================================

export const S5InstrumentMark: React.FC<IconProps> = ({className = 'w-8 h-8'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="2" width="36" height="36" rx="8" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.5" />
    <path d="M13 8.5H27L28 11.5H12L13 8.5Z" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
    <rect x="11" y="11.5" width="18" height="16.5" rx="3" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <rect x="14.5" y="13.8" width="11" height="10.2" rx="2.5" fill="#1E293B" />
    <circle cx="20" cy="18.9" r="3.6" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="1.1" />
    <circle cx="20" cy="18.9" r="1.4" fill="#FFFFFF" />
    <rect x="12.5" y="27" width="15" height="5" rx="1.2" fill="#94A3B8" stroke="#1E293B" strokeWidth="1.4" />
    <rect x="15" y="32" width="10" height="2.6" rx="1" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

// ==========================================
// 1. Home Main 6 Tile Colorful Illustrative Icons (Pattern A)
// ==========================================

export const IconJobsTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#FEF9C3" />
    <path
      d="M7 14C7 11.8 8.8 10 11 10H19.2L22.5 13.8H37C39.2 13.8 41 15.6 41 17.8V35C41 37.2 39.2 39 37 39H11C8.8 39 7 37.2 7 35V14Z"
      fill="#FACC15"
      stroke="#1E293B"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <rect x="12" y="13.5" width="24" height="11" rx="2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M16 17H28M16 20H24" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" />
    <path
      d="M7 19.5C7 18.1 8.1 17 9.5 17H38.5C39.9 17 41 18.1 41 19.5V35.2C41 37.3 39.3 39 37.2 39H10.8C8.7 39 7 37.3 7 35.2V19.5Z"
      fill="#0EA5E9"
      stroke="#1E293B"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="M10.5 22.5H37.5" stroke="#BAE6FD" strokeWidth="1.4" strokeOpacity="0.85" />
    <polygon points="22,24.5 29,35.5 15,35.5" fill="#FEF08A" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="22" cy="31.8" r="1.7" fill="#EF4444" />
    <path d="M33.5 21V34" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    <polygon points="33.5,21 41,23.8 33.5,26.8" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

export const IconBrowseTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#EFF6FF" />
    <rect x="8" y="8.5" width="30" height="30" rx="5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
    <path d="M8 13.5C8 10.7 10.2 8.5 13 8.5H33C35.8 8.5 38 10.7 38 13.5V17H8V13.5Z" fill="#4F46E5" stroke="#1E293B" strokeWidth="2" />
    <circle cx="13" cy="12.8" r="1.4" fill="#FACC15" />
    <circle cx="17.5" cy="12.8" r="1.4" fill="#34D399" />
    <path d="M22.5 12.8H33" stroke="#E0E7FF" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="13.5" cy="22" r="2.2" fill="#10B981" />
    <path d="M18.5 22H33" stroke="#334155" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="13.5" cy="28" r="2.2" fill="#F97316" />
    <path d="M18.5 28H30.5" stroke="#64748B" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="13.5" cy="34" r="2.2" fill="#0EA5E9" />
    <path d="M18.5 34H27" stroke="#64748B" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="35.5" cy="34.5" r="6" fill="#FACC15" stroke="#1E293B" strokeWidth="2" />
    <path d="M39.8 38.8L43 42" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="35.5" cy="34.5" r="2.3" fill="#FFFFFF" />
  </svg>
);

export const IconFieldbookTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#FEF9C3" />
    <rect x="11" y="6" width="26" height="36" rx="5.5" fill="#FACC15" stroke="#1E293B" strokeWidth="2" />
    <rect x="13.2" y="8.5" width="21.6" height="31" rx="3.8" fill="#1E293B" />
    <rect x="15.5" y="10.8" width="17" height="12.8" rx="2.2" fill="#0EA5E9" stroke="#E0F2FE" strokeWidth="1" />
    <path d="M17.8 14.5H26.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    <path d="M17.8 18.8H23.5" stroke="#FEF08A" strokeWidth="2" strokeLinecap="round" />
    <circle cx="29" cy="18.6" r="2" fill="#34D399" stroke="#FFFFFF" strokeWidth="1" />
    <rect x="15.5" y="26" width="4.8" height="3.8" rx="1" fill="#94A3B8" />
    <rect x="21.6" y="26" width="4.8" height="3.8" rx="1" fill="#94A3B8" />
    <rect x="27.7" y="26" width="4.8" height="3.8" rx="1" fill="#F97316" />
    <rect x="15.5" y="31.5" width="7.2" height="4.8" rx="1.2" fill="#38BDF8" />
    <rect x="24.2" y="31.5" width="8.3" height="4.8" rx="1.2" fill="#10B981" />
    <path d="M32 6V3.5" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

export const IconObserveTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#FEF9C3" />
    <path d="M18.5 30.5L10.5 42.5" stroke="#EA580C" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M29.5 30.5L37.5 42.5" stroke="#EA580C" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M24 30.5V42.5" stroke="#64748B" strokeWidth="2.6" strokeLinecap="round" />
    <rect x="15.5" y="26.8" width="17" height="4.2" rx="1.4" fill="#334155" stroke="#1E293B" strokeWidth="1.6" />
    <path
      d="M14 13.5V23.5C14 25.5 15.6 27 17.6 27H30.4C32.4 27 34 25.5 34 23.5V13.5C34 11.5 32.5 9.5 30.2 9.5H17.8C15.5 9.5 14 11.5 14 13.5Z"
      fill="#FACC15"
      stroke="#1E293B"
      strokeWidth="2"
    />
    <path d="M18.5 7.5H29.5" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
    <rect x="17.8" y="12.2" width="12.4" height="11.2" rx="3" fill="#1E293B" />
    <circle cx="24" cy="17.8" r="4" fill="#2563EB" stroke="#93C5FD" strokeWidth="1.4" />
    <circle cx="24" cy="17.8" r="1.6" fill="#FFFFFF" />
    <path d="M34 17.8H42.5" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="2.5 2" />
    <circle cx="43" cy="17.8" r="2.2" fill="#EF4444" />
    <circle cx="43" cy="17.8" r="1" fill="#FEF08A" />
  </svg>
);

export const IconCrossSectionTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#E0F2FE" />
    <path
      d="M6.5 22L14.5 24L20 30H28L33.5 24L41.5 21V37C41.5 38.7 40.2 40 38.5 40H9.5C7.8 40 6.5 38.7 6.5 37V22Z"
      fill="#10B981"
      stroke="#1E293B"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="M19 30H29L30.5 33.5H17.5L19 30Z" fill="#475569" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M19.5 30H28.5" stroke="#FACC15" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M24 9.5V39.5" stroke="#EF4444" strokeWidth="2" strokeDasharray="3 2.5" strokeLinecap="round" />
    <circle cx="14.5" cy="24" r="2.6" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="24" cy="30" r="2.6" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1.4" />
    <circle cx="33.5" cy="24" r="2.6" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.6" />
  </svg>
);

export const IconStakeoutTile: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#FFF1F2" />
    <path d="M8 38.5C12 36.2 36 36.2 40 38.5V41H8V38.5Z" fill="#22C55E" />
    <path d="M9 39.5H39" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
    <path d="M20.5 29H27.5V37L24 41.5L20.5 37V29Z" fill="#FACC15" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
    <path d="M20.5 32.5H27.5L31.5 30.5L29.5 34.5H27.5" fill="#EC4899" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
    <circle cx="24" cy="17.5" r="10.5" fill="#EF4444" stroke="#1E293B" strokeWidth="2" />
    <circle cx="24" cy="17.5" r="6.5" fill="#FFFFFF" />
    <circle cx="24" cy="17.5" r="3" fill="#EF4444" />
    <path d="M24 4.5V9.5M24 25.5V29.5M11 17.5H16M32 17.5H37" stroke="#0284C7" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

// ==========================================
// 1b. Home Secondary Tool Icons (Colorful Pattern A)
// ==========================================

export const IconInspectTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#EFF6FF" />
    <circle cx="8.5" cy="17.5" r="3.6" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="23.5" cy="17.5" r="3.6" fill="#F97316" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M12.5 17.5H19.5M14.3 14.8L11.7 17.5L14.3 20.2M17.7 14.8L20.3 17.5L17.7 20.2" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.5 8.5V12.8M23.5 8.5V12.8" stroke="#64748B" strokeWidth="1.7" strokeLinecap="round" />
    <circle cx="8.5" cy="8" r="1.7" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="23.5" cy="8" r="1.7" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconTieTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14.5" fill="#FEF9C3" />
    <path d="M10.5 21.5L22 10M11.5 23.2H21" stroke="#94A3B8" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M23.2 12V20" stroke="#EF4444" strokeWidth="2.2" strokeDasharray="2.5 2" strokeLinecap="round" />
    <polygon points="8.8,18.5 12.8,25 4.8,25" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="23.2" cy="9.2" r="2.9" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="23.2" cy="23.2" r="2.9" fill="#10B981" stroke="#1E293B" strokeWidth="1.6" />
  </svg>
);

export const IconCogoTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#F5F3FF" />
    <path d="M7.5 24.5L24.5 7.5" stroke="#6366F1" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M8 8.5L24 24" stroke="#0EA5E9" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="16" cy="16" r="4.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" />
    <circle cx="16" cy="16" r="1.6" fill="#EF4444" />
    <circle cx="8" cy="8.5" r="2.1" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="24.5" cy="7.5" r="2.1" fill="#818CF8" stroke="#1E293B" strokeWidth="1.3" />
  </svg>
);

export const IconExchangeTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#ECFDF5" />
    <rect x="6.5" y="7" width="19" height="18" rx="4" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M9.5 13H22.5L19 9.8" stroke="#0EA5E9" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M22.5 19H9.5L13 22.2" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconMapTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#EFF6FF" />
    <path
      d="M6.5 10L12.5 7.5L19.5 10.2L25.5 8V22.5L19.5 24.8L12.5 22.1L6.5 24.5V10Z"
      fill="#86EFAC"
      stroke="#1E293B"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <path d="M12.5 7.5V22.1M19.5 10.2V24.8" stroke="#15803D" strokeWidth="1.2" strokeOpacity="0.45" />
    <path d="M7 18.2C11.2 15.2 15.2 19 25 13.8" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
    <path
      d="M17.2 18.5C17.2 18.5 21 14.8 21 12.2C21 10 19.3 8.3 17.2 8.3C15.1 8.3 13.4 10 13.4 12.2C13.4 14.8 17.2 18.5 17.2 18.5Z"
      fill="#EF4444"
      stroke="#1E293B"
      strokeWidth="1.4"
    />
    <circle cx="17.2" cy="12.2" r="1.4" fill="#FFFFFF" />
  </svg>
);

export const IconTraverseTile: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#FFF7ED" />
    <path
      d="M7 35L15 13L24 31L33 13L41 35"
      stroke="#F97316"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <polygon points="7,30 11.5,38.5 2.5,38.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="15" cy="13" r="3.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="24" cy="31" r="3.2" fill="#10B981" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="33" cy="13" r="3.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" />
    <polygon points="41,30 45.5,38.5 36.5,38.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const IconTraverseTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#FFF7ED" />
    <path d="M7.5 22L13 10.5L19 20.5L24.5 10" stroke="#F97316" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="7.5,18.5 10.6,24 4.4,24" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="13" cy="10.5" r="2.4" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="19" cy="20.5" r="2.4" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <polygon points="24.5,6.8 27.6,12.4 21.4,12.4" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

export const IconLevelTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="11.5" fill="#ECFDF5" stroke="#1E293B" strokeWidth="2" />
    <circle cx="16" cy="16" r="8.2" fill="#A7F3D0" stroke="#059669" strokeWidth="1.4" />
    <circle cx="16" cy="16" r="4.5" stroke="#047857" strokeWidth="1.4" />
    <path d="M16 4.5V8M16 24V27.5M4.5 16H8M24 16H27.5" stroke="#1E293B" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="16" cy="16" r="2.8" fill="#22C55E" stroke="#FFFFFF" strokeWidth="1.2" />
  </svg>
);

// ==========================================
// 1c. Hardware Bottom Bar Colorful Illustrative Icons (Pattern A)
// ==========================================

export const HwIconObsSettings: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <path d="M7 9H21M7 14H21M7 19H21" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
    <circle cx="10.5" cy="9" r="2.6" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="17.5" cy="14" r="2.6" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="12.5" cy="19" r="2.6" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" />
  </svg>
);

export const HwIconInstrument: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <path d="M11 17.5L7 24M17 17.5L21 24M14 17.5V24" stroke="#EA580C" strokeWidth="2" strokeLinecap="round" />
    <rect x="8" y="5.5" width="12" height="11.5" rx="3" fill="#FACC15" stroke="#1E293B" strokeWidth="1.7" />
    <circle cx="14" cy="11.2" r="3.2" fill="#1E293B" />
    <circle cx="14" cy="11.2" r="1.7" fill="#38BDF8" />
  </svg>
);

export const HwIconAutoLock: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#EFF6FF" />
    <circle cx="14" cy="14" r="7.5" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="1.9" />
    <polygon points="14,9.5 18.2,14 14,18.5 9.8,14" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M14 3.5V6.5M14 21.5V24.5M3.5 14H6.5M21.5 14H24.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="14" cy="14" r="1.5" fill="#EF4444" />
  </svg>
);

export const HwIconRemoteDial: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <circle cx="14" cy="14" r="9" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" />
    <polygon points="14,6.5 16.5,9.8 11.5,9.8" fill="#0EA5E9" />
    <polygon points="14,21.5 16.5,18.2 11.5,18.2" fill="#0EA5E9" />
    <polygon points="6.5,14 9.8,11.5 9.8,16.5" fill="#10B981" />
    <polygon points="21.5,14 18.2,11.5 18.2,16.5" fill="#10B981" />
    <circle cx="14" cy="14" r="2.6" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const HwIconTargetPole: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect x="1.5" y="1.5" width="25" height="25" rx="7" fill="#0F172A" stroke="#334155" strokeWidth="1.2" />
    <path d="M11 16.5V24" stroke="#CBD5E1" strokeWidth="2.2" strokeLinecap="round" />
    <rect x="6" y="4.5" width="10" height="11.5" rx="2.5" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
    <polygon points="11,6.2 14.5,10.2 11,14.2 7.5,10.2" fill="#0284C7" stroke="#E0F2FE" strokeWidth="0.9" />
    <polygon points="11,6.2 14.5,10.2 11,10.2" fill="#38BDF8" />
    <circle cx="11" cy="10.2" r="1.2" fill="#FFFFFF" />
    <path d="M21 6.5V21.5M18.8 9.2L21 6.3L23.2 9.2M18.8 18.8L21 21.7L23.2 18.8" stroke="#F87171" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const HwIconEdmMode: React.FC<IconProps & {isNonPrism?: boolean}> = ({
  className = 'w-6 h-6',
  isNonPrism = false,
}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill={isNonPrism ? '#FEF2F2' : '#FFFBEB'} />
    <path
      d="M4.5 14H15.5"
      stroke={isNonPrism ? '#DC2626' : '#0284C7'}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeDasharray={isNonPrism ? '2.5 2' : undefined}
    />
    <circle cx="5.5" cy="14" r="2.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
    {isNonPrism ? (
      <>
        <rect x="16.5" y="7" width="6.5" height="14" rx="1.6" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
        <circle cx="18.5" cy="14" r="2.3" fill="#EF4444" fillOpacity="0.28" stroke="#DC2626" strokeWidth="1.2" />
        <circle cx="18.5" cy="14" r="1" fill="#DC2626" />
      </>
    ) : (
      <>
        <polygon points="19.5,7.2 24.5,14 19.5,20.8 14.5,14" fill="#38BDF8" fillOpacity="0.32" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="19.5" cy="14" r="1.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1" />
      </>
    )}
  </svg>
);

// ==========================================
// 2. Traverse Sub-Menu 6 Colorful Diagrams (Pattern A)
// ==========================================

export const IconTravClosed: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FEF9C3" />
    <polygon points="20,7.5 33,16.5 28,31.5 12,31.5 7,16.5" fill="#38BDF8" fillOpacity="0.22" stroke="#0284C7" strokeWidth="2.2" strokeLinejoin="round" />
    <polygon points="20,4 24,10.5 16,10.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="33" cy="16.5" r="2.7" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="28" cy="31.5" r="2.7" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="12" cy="31.5" r="2.7" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="7" cy="16.5" r="2.7" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const IconTravOpen: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#EFF6FF" />
    <path d="M6.5 28.5L14.5 12.5L24.5 26L34 11.5" stroke="#F97316" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="6.5,24 10.5,31 2.5,31" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="14.5" cy="12.5" r="2.7" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="24.5" cy="26" r="2.7" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="34" cy="11.5" r="3" fill="#FFFFFF" stroke="#EF4444" strokeWidth="2.1" />
  </svg>
);

export const IconTravConnecting: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#ECFDF5" />
    <path d="M6.5 28.5L14.5 12.5L26 27L33.5 12.5" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="6.5,24 10.5,31 2.5,31" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="14.5" cy="12.5" r="2.7" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="26" cy="27" r="2.7" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <polygon points="33.5,8 37.5,15 29.5,15" fill="#EF4444" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

export const IconTravTwoPoint: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FFF7ED" />
    <line x1="7" y1="29" x2="33" y2="11.5" stroke="#6366F1" strokeWidth="1.7" strokeDasharray="3 2.5" />
    <path d="M7 29L16 11.5L25 22.5L33 11.5" stroke="#F97316" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="7,24.5 11,31.5 3,31.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="16" cy="11.5" r="2.5" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="25" cy="22.5" r="2.5" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <polygon points="33,7 37,14 29,14" fill="#EF4444" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

export const IconTravThreePoint: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#F5F3FF" />
    <path d="M7.5 31L20 20L32.5 31M20 20V8.5" stroke="#6366F1" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="7.5,26.5 11.5,33.5 3.5,33.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <polygon points="32.5,26.5 36.5,33.5 28.5,33.5" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <polygon points="20,4.5 24,11.5 16,11.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="20" cy="20" r="3.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" />
  </svg>
);

export const IconTravRadial: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FFF1F2" />
    <path d="M20 21L8.5 11M20 21L31.5 11M20 21L32.5 25.5M20 21L20 34M20 21L7.5 26" stroke="#0EA5E9" strokeWidth="2.1" strokeLinecap="round" />
    <polygon points="20,16 24.5,24 15.5,24" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="8.5" cy="11" r="2.6" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="31.5" cy="11" r="2.6" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="32.5" cy="25.5" r="2.6" fill="#F97316" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="20" cy="34" r="2.6" fill="#6366F1" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="7.5" cy="26" r="2.6" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

// ==========================================
// 3. TS Dock & Target Colorful Icons (High-Contrast on Light/Dark Tiles)
// ==========================================

export const DockIconAutoLock: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <circle cx="12" cy="12" r="6.5" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.8" />
    <polygon points="12,8 16,12 12,16 8,12" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M12 2.5V5.2M12 18.8V21.5M2.5 12H5.2M18.8 12H21.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DockIconManualAim: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M3.5 12C5.5 8 8.5 6.5 12 6.5C15.5 6.5 18.5 8 20.5 12C18.5 16 15.5 17.5 12 17.5C8.5 17.5 5.5 16 3.5 12Z" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="3" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="12" cy="12" r="1.2" fill="#FFFFFF" />
  </svg>
);

export const DockIconPrism: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#0F172A" stroke="#334155" strokeWidth="1.1" />
    <line x1="12" y1="16.5" x2="12" y2="21.5" stroke="#CBD5E1" strokeWidth="2.1" strokeLinecap="round" />
    <rect x="10.2" y="15.5" width="3.6" height="2.2" rx="0.6" fill="#64748B" />
    <polygon points="12,3.2 19,7.3 19,14.2 12,16.8 5,14.2 5,7.3" fill="#FACC15" stroke="#B45309" strokeWidth="1.1" strokeLinejoin="round" />
    <polygon points="12,4.8 17.2,8 17.2,13.3 12,15.4 6.8,13.3 6.8,8" fill="#1E293B" stroke="#FDE047" strokeWidth="0.6" strokeLinejoin="round" />
    <polygon points="12,5.8 16,10.3 12,14.6 8,10.3" fill="#0284C7" stroke="#BAE6FD" strokeWidth="0.8" strokeLinejoin="round" />
    <polygon points="12,5.8 16,10.3 12,10.3" fill="#38BDF8" />
    <polygon points="12,5.8 8,10.3 12,10.3" fill="#7DD3FC" />
    <circle cx="12" cy="10.3" r="1.35" fill="#FFFFFF" />
  </svg>
);

export const DockIconNonPrism: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#0F172A" stroke="#334155" strokeWidth="1.1" />
    <polygon points="16,4.5 19.8,6 19.8,19.2 16,17.8" fill="#94A3B8" stroke="#E2E8F0" strokeWidth="0.9" strokeLinejoin="round" />
    <rect x="3.5" y="9.5" width="3.8" height="5" rx="1" fill="#FACC15" stroke="#B45309" strokeWidth="0.9" />
    <line x1="7.3" y1="12" x2="17" y2="12" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
    <line x1="7.3" y1="12" x2="17" y2="12" stroke="#FCA5A5" strokeWidth="0.9" strokeLinecap="round" />
    <circle cx="17.2" cy="12" r="2.8" fill="#EF4444" fillOpacity="0.35" stroke="#F87171" strokeWidth="1.1" />
    <circle cx="17.2" cy="12" r="1.2" fill="#FFFFFF" />
  </svg>
);

export const DockIconSheet: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#0F172A" stroke="#334155" strokeWidth="1.1" />
    <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="2.4" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
    <rect x="6.4" y="6.4" width="11.2" height="11.2" rx="1.2" fill="#FACC15" stroke="#B45309" strokeWidth="0.9" />
    <polygon points="12,7.2 16.8,12 12,16.8 7.2,12" fill="#FEF08A" stroke="#D97706" strokeWidth="0.8" />
    <line x1="12" y1="5.5" x2="12" y2="18.5" stroke="#1E293B" strokeWidth="1.1" />
    <line x1="5.5" y1="12" x2="18.5" y2="12" stroke="#1E293B" strokeWidth="1.1" />
    <circle cx="12" cy="12" r="2.1" fill="#EF4444" stroke="#FFFFFF" strokeWidth="0.9" />
  </svg>
);

export const DockIconLaser: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF1F2" />
    <circle cx="12" cy="12" r="3.4" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" />
    <path d="M12 3.5V6.5M12 17.5V20.5M3.5 12H6.5M17.5 12H20.5M6 6L8.2 8.2M15.8 15.8L18 18M18 6L15.8 8.2M8.2 15.8L6 18" stroke="#EF4444" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const DockIconTracklight: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#ECFDF5" />
    <path d="M9.5 16.5H14.5M10 19H14" stroke="#1E293B" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M12 4.5C9 4.5 7 6.7 7 9.5C7 11.4 8.2 12.7 9 14H15C15.8 12.7 17 11.4 17 9.5C17 6.7 15 4.5 12 4.5Z" fill="#22C55E" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="10.5" cy="9" r="1.4" fill="#FEF08A" />
    <circle cx="13.5" cy="9" r="1.4" fill="#EF4444" />
  </svg>
);

export const DockIconSearch: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <circle cx="11" cy="11" r="5.2" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="2" />
    <polygon points="11,8 13.5,12.5 8.5,12.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M14.8 14.8L19 19" stroke="#1E293B" strokeWidth="2.3" strokeLinecap="round" />
  </svg>
);

export const DockIconFaceFlip: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF7ED" />
    <path d="M7 9.5C8.5 6.8 11.5 5.5 14.8 6.5C16.8 7.1 18.2 8.7 18.8 10.6" stroke="#F97316" strokeWidth="2.1" strokeLinecap="round" />
    <polygon points="19.5,11.5 20.5,7.5 16.5,9.5" fill="#F97316" />
    <path d="M17 14.5C15.5 17.2 12.5 18.5 9.2 17.5C7.2 16.9 5.8 15.3 5.2 13.4" stroke="#0EA5E9" strokeWidth="2.1" strokeLinecap="round" />
    <polygon points="4.5,12.5 3.5,16.5 7.5,14.5" fill="#0EA5E9" />
    <circle cx="12" cy="12" r="2.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const DockIconSlew: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <circle cx="12" cy="12" r="7.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M12 12L15.8 7.5" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="12" cy="6" r="1.2" fill="#FACC15" />
    <circle cx="18" cy="12" r="1.2" fill="#64748B" />
    <circle cx="12" cy="18" r="1.2" fill="#64748B" />
    <circle cx="6" cy="12" r="1.2" fill="#64748B" />
  </svg>
);

export const DockIconConstant: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M12 5.5V12.5M8.5 9H15.5" stroke="#0EA5E9" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M7.5 16.5H16.5" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

export const DockIconBluetooth: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#E0F2FE" />
    <path d="M8.5 8.5L16 15.5L12 19V5L16 8.5L8.5 15.5" stroke="#0284C7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ==========================================
// 4. Hub, Setup, Fieldbook, CrossSection & CAD Illustrative Icons
// ==========================================

export const IconStationSetupIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FEF9C3" />
    <path d="M15 24L9 35M25 24L31 35M20 24V35" stroke="#EA580C" strokeWidth="2.4" strokeLinecap="round" />
    <rect x="13" y="9" width="14" height="14.5" rx="3.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" />
    <circle cx="20" cy="16" r="4" fill="#1E293B" />
    <circle cx="20" cy="16" r="2.2" fill="#0EA5E9" />
    <polygon points="32,7 36,13.5 28,13.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M27 14L31 11" stroke="#EF4444" strokeWidth="1.7" strokeDasharray="2 2" strokeLinecap="round" />
  </svg>
);

export const IconMoveStationIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FFF7ED" />
    <polygon points="10,23 15,31.5 5,31.5" fill="#94A3B8" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <polygon points="29,23 34,31.5 24,31.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M12 16C15.5 10.5 24.5 10.5 28 16" stroke="#0EA5E9" strokeWidth="2.4" strokeLinecap="round" />
    <polygon points="29.5,18 30.5,13 25.5,15.5" fill="#0EA5E9" />
  </svg>
);

export const IconResectionIllust: React.FC<IconProps> = ({className = 'w-8 h-8'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14.5" fill="#EFF6FF" />
    <path d="M7.5 9L16 20M24.5 9L16 20M16 20V27" stroke="#0EA5E9" strokeWidth="2" strokeDasharray="2.5 2" strokeLinecap="round" />
    <circle cx="7.5" cy="9" r="3" fill="#EF4444" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="24.5" cy="9" r="3" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" />
    <polygon points="16,15.5 20.5,23 11.5,23" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

export const IconManualSetupIllust: React.FC<IconProps> = ({className = 'w-8 h-8'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14.5" fill="#ECFDF5" />
    <rect x="7" y="7" width="18" height="18" rx="3" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M10.5 12H16.5M10.5 16H14.5M10.5 20H18" stroke="#0EA5E9" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M18 19L24.5 12.5L27 15L20.5 21.5L17.5 22L18 19Z" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);

export const IconRoundObsIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#EFF6FF" />
    <path d="M9 14C12 9 20 7.5 26.5 10.5C29 11.7 31 14 31.8 16.8" stroke="#0EA5E9" strokeWidth="2.5" strokeLinecap="round" />
    <polygon points="32.5,18.5 34.5,13.5 29,15.5" fill="#0EA5E9" />
    <path d="M31 26C28 31 20 32.5 13.5 29.5C11 28.3 9 26 8.2 23.2" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" />
    <polygon points="7.5,21.5 5.5,26.5 11,24.5" fill="#F97316" />
    <circle cx="20" cy="20" r="5.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" />
    <circle cx="20" cy="20" r="2" fill="#EF4444" />
  </svg>
);

export const IconSingleObsIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#ECFDF5" />
    <circle cx="20" cy="20" r="10.5" fill="#FFFFFF" stroke="#10B981" strokeWidth="2" />
    <path d="M20 7V13M20 27V33M7 20H13M27 20H33" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
    <circle cx="20" cy="20" r="4" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="20" cy="20" r="1.5" fill="#EF4444" />
  </svg>
);

export const IconLongitudinalIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#ECFDF5" />
    <path d="M6 27L14 21L22 23L30 14L35 16V31C35 32.7 33.7 34 32 34H8C6.3 34 5 32.7 5 31V27Z" fill="#22C55E" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M6 22L34 12" stroke="#EF4444" strokeWidth="2" strokeDasharray="3 2" strokeLinecap="round" />
    <circle cx="14" cy="21" r="2.4" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="22" cy="23" r="2.4" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="30" cy="14" r="2.4" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const IconCrossIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#E0F2FE" />
    <path d="M5.5 18L13 21L17 26.5H23L27 21L34.5 17.5V31C34.5 32.7 33.2 34 31.5 34H8.5C6.8 34 5.5 32.7 5.5 31V18Z" fill="#10B981" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M16.5 26.5H23.5" stroke="#FACC15" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M20 8V33" stroke="#EF4444" strokeWidth="1.8" strokeDasharray="2.5 2" strokeLinecap="round" />
    <circle cx="13" cy="21" r="2.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="27" cy="21" r="2.2" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.3" />
  </svg>
);

export const IconRadialCrossIllust: React.FC<IconProps> = ({className = 'w-10 h-10'}) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#FFF7ED" />
    <path d="M8 29L20 21L32 29M20 21L10 12M20 21L30 12" stroke="#F97316" strokeWidth="2.1" strokeLinecap="round" />
    <polygon points="20,16.5 24,23.5 16,23.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="10" cy="12" r="2.5" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="30" cy="12" r="2.5" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="8" cy="29" r="2.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="32" cy="29" r="2.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

// ==========================================
// 5. Data Exchange 9 Colorful Tiles (Pattern A)
// ==========================================

const ExchangeFileBase: React.FC<{
  bg: string;
  badgeColor: string;
  ext: string;
  direction: 'out' | 'in';
  className?: string;
}> = ({bg, badgeColor, ext, direction, className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill={bg} />
    <path d="M12 9.5C12 8.1 13.1 7 14.5 7H27.5L35 14.5V37.5C35 38.9 33.9 40 32.5 40H14.5C13.1 40 12 38.9 12 37.5V9.5Z" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
    <path d="M27 7V15H35" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
    <rect x="14.5" y="18" width="18" height="8" rx="2" fill={badgeColor} />
    <text x="23.5" y="24" textAnchor="middle" fill="#FFFFFF" fontSize="6.5" fontWeight="800" fontFamily="monospace">
      {ext}
    </text>
    <circle cx="36" cy="35" r="7" fill={direction === 'out' ? '#FACC15' : '#0EA5E9'} stroke="#1E293B" strokeWidth="1.8" />
    {direction === 'out' ? (
      <path d="M36 31.5V38.5M33.2 35.5L36 38.5L38.8 35.5" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <path d="M36 38.5V31.5M33.2 34.5L36 31.5L38.8 34.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    )}
  </svg>
);

export const IconFileApaOut: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#FEF9C3" badgeColor="#D97706" ext="APA" direction="out" className={className} />
);
export const IconFileSimaOut: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#FEF9C3" badgeColor="#2563EB" ext="SIM" direction="out" className={className} />
);
export const IconFileCsvOut: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#ECFDF5" badgeColor="#059669" ext="CSV" direction="out" className={className} />
);
export const IconFileApaIn: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#FFF7ED" badgeColor="#EA580C" ext="APA" direction="in" className={className} />
);
export const IconFileSimaIn: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#EFF6FF" badgeColor="#4F46E5" ext="SIM" direction="in" className={className} />
);
export const IconFileCsvIn: React.FC<IconProps> = ({className}) => (
  <ExchangeFileBase bg="#ECFDF5" badgeColor="#10B981" ext="CSV" direction="in" className={className} />
);

export const IconCoordAdd: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#EFF6FF" />
    <circle cx="20" cy="24" r="11" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="2.2" />
    <path d="M20 15.5V32.5M11.5 24H28.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="20" cy="24" r="3" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="34.5" cy="14.5" r="7" fill="#10B981" stroke="#1E293B" strokeWidth="1.8" />
    <path d="M34.5 11.2V17.8M31.2 14.5H37.8" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const IconImportCfg: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#F5F3FF" />
    <rect x="9" y="10" width="30" height="28" rx="5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
    <path d="M14 18H34M14 24H34M14 30H34" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
    <circle cx="20" cy="18" r="3" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="29" cy="24" r="3" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <circle cx="18" cy="30" r="3" fill="#10B981" stroke="#1E293B" strokeWidth="1.6" />
  </svg>
);

export const IconObsCsvOut: React.FC<IconProps> = ({className = 'w-12 h-12'}) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="#ECFDF5" />
    <rect x="9" y="10" width="24" height="27" rx="4" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
    <rect x="9" y="10" width="24" height="7" rx="3" fill="#10B981" stroke="#1E293B" strokeWidth="2" />
    <path d="M13 22H29M13 27H29M13 32H23" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
    <circle cx="35" cy="34" r="7" fill="#FACC15" stroke="#1E293B" strokeWidth="1.8" />
    <path d="M35 30.5V37.5M32.2 34.5L35 37.5L37.8 34.5" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ==========================================
// 6. MeasureTopo 3x3 CAD Menu Colorful Icons (Pattern A)
// ==========================================

export const IconCadLine: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#EFF6FF" />
    <path d="M7 20L14 10L21 18" stroke="#0EA5E9" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="7" cy="20" r="2.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="14" cy="10" r="2.5" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="21" cy="18" r="2.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.5" />
  </svg>
);

export const IconCadPoint: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <circle cx="14" cy="14" r="7" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="1.8" />
    <path d="M14 4.5V9M14 19V23.5M4.5 14H9M19 14H23.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="14" cy="14" r="2.8" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" />
  </svg>
);

export const IconCadRect: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <rect x="7" y="8" width="14" height="12" rx="1.8" fill="#A7F3D0" stroke="#059669" strokeWidth="2" />
    <circle cx="7" cy="8" r="2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="21" cy="8" r="2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="21" cy="20" r="2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="7" cy="20" r="2" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" />
  </svg>
);

export const IconCadParallel: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#F5F3FF" />
    <path d="M6.5 18.5L17.5 7.5" stroke="#6366F1" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M10.5 21.5L21.5 10.5" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="12" cy="13" r="1.8" fill="#FACC15" stroke="#1E293B" strokeWidth="1.1" />
    <circle cx="16" cy="16" r="1.8" fill="#FACC15" stroke="#1E293B" strokeWidth="1.1" />
  </svg>
);

export const IconCadDelete: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FFF1F2" />
    <path d="M8.5 9.5H19.5M11.5 9.5V7.5H16.5V9.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9.5 10H18.5L17.5 20.5H10.5L9.5 10Z" fill="#EF4444" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M12.5 13V17.5M15.5 13V17.5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const IconCadMemo: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <rect x="7" y="6.5" width="12" height="15" rx="2.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M9.5 11H16M9.5 14.5H14.5" stroke="#0EA5E9" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M15.5 18.5L21 13L23 15L17.5 20.5L15 21L15.5 18.5Z" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);

export const IconCadPhotoLink: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <path d="M6.5 11C6.5 9.9 7.4 9 8.5 9H10.5L11.8 7.5H16.2L17.5 9H19.5C20.6 9 21.5 9.9 21.5 11V18.5C21.5 19.6 20.6 20.5 19.5 20.5H8.5C7.4 20.5 6.5 19.6 6.5 18.5V11Z" fill="#10B981" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="14" cy="14.5" r="3.2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="14" cy="14.5" r="1.4" fill="#0EA5E9" />
  </svg>
);

export const IconCadTsSlew: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <circle cx="14" cy="14" r="8" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" />
    <polygon points="14,7.5 16.5,14 14,12.5 11.5,14" fill="#EF4444" />
    <polygon points="14,20.5 16.5,14 14,15.5 11.5,14" fill="#0EA5E9" />
    <circle cx="14" cy="14" r="1.6" fill="#FACC15" stroke="#1E293B" strokeWidth="1" />
  </svg>
);

export const IconCadStructure: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FFF7ED" />
    <polygon points="14,6 22,10.5 14,15 6,10.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M6 14.5L14 19L22 14.5" stroke="#0EA5E9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 18.5L14 23L22 18.5" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ==========================================
// 7. Jobs / Settings Tabs / Route Alignment Colorful Icons
// ==========================================

export const IconFolderAdd: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <path d="M6 9.5C6 8.4 6.9 7.5 8 7.5H12L13.8 9.5H20C21.1 9.5 22 10.4 22 11.5V19.5C22 20.6 21.1 21.5 20 21.5H8C6.9 21.5 6 20.6 6 19.5V9.5Z" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M14 12.5V18.5M11 15.5H17" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const IconRouteAlign: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <path d="M6.5 20.5C9.5 14 18.5 14 21.5 7.5" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="6.5" cy="20.5" r="2.4" fill="#FACC15" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="21.5" cy="7.5" r="2.4" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const IconSettingsSound: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <path d="M5.5 10H8.5L13 6.5V17.5L8.5 14H5.5V10Z" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M15.8 9.2C16.8 10.1 17.3 11 17.3 12C17.3 13 16.8 13.9 15.8 14.8M18 7.2C19.6 8.6 20.3 10.2 20.3 12C20.3 13.8 19.6 15.4 18 16.8" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const IconSettingsTolerance: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#ECFDF5" />
    <path d="M12 4.5L18.5 7.5V12.2C18.5 16 15.6 18.8 12 20C8.4 18.8 5.5 16 5.5 12.2V7.5L12 4.5Z" fill="#22C55E" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M9.5 12.2L11.2 14L15 10.2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSettingsPresets: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M6.5 8.5H17.5M6.5 12H17.5M6.5 15.5H17.5" stroke="#1E293B" strokeWidth="1.7" strokeLinecap="round" />
    <circle cx="9.5" cy="8.5" r="2.1" fill="#EF4444" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="14.5" cy="12" r="2.1" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="10.5" cy="15.5" r="2.1" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconSettingsShutter: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF1F2" />
    <rect x="7" y="5.5" width="10" height="13" rx="3" fill="#334155" stroke="#1E293B" strokeWidth="1.5" />
    <circle cx="12" cy="10.5" r="2.6" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1" />
    <circle cx="12" cy="15.5" r="1.4" fill="#FACC15" />
  </svg>
);

export const IconSettingsTs: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#E0F2FE" />
    <path d="M8.5 8.5L15.5 15L12 18V6L15.5 9L8.5 15.5" stroke="#0284C7" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSettingsGis: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#DCFCE7" />
    <circle cx="12" cy="12" r="7" fill="#38BDF8" stroke="#1E293B" strokeWidth="1.5" />
    <path d="M6.5 12H17.5M12 5C14 7.5 14 16.5 12 19M12 5C10 7.5 10 16.5 12 19" stroke="#10B981" strokeWidth="1.5" />
  </svg>
);

export const IconSettingsAnalyzer: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#F5F3FF" />
    <path d="M5.5 13H9L11 8L13.5 16L15.5 11.5L18.5 13" stroke="#6366F1" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSettingsKotlin: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF7ED" />
    <polygon points="7,7 17,7 12,12 17,17 7,17" fill="#F97316" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <polygon points="7,7 12,7 7,12" fill="#0EA5E9" />
  </svg>
);

// ==========================================
// 8. MeasureTopo, Stakeout & Map Internal Colorful Icons (Pattern A)
// ==========================================

export const IconPlayContinuous: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <circle cx="14" cy="14" r="9.5" fill="#FFFFFF" stroke="#10B981" strokeWidth="1.7" />
    <polygon points="11.5,9.2 19.8,14 11.5,18.8" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="21.5" cy="7.5" r="2.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.1" />
  </svg>
);

export const IconStopContinuous: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FFF1F2" />
    <circle cx="14" cy="14" r="9.5" fill="#FFFFFF" stroke="#EF4444" strokeWidth="1.7" />
    <rect x="9.8" y="9.8" width="8.4" height="8.4" rx="1.8" fill="#EF4444" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const IconMeasureCrosshair: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <circle cx="14" cy="14" r="8.2" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="1.9" />
    <path d="M14 3.5V8.5M14 19.5V24.5M3.5 14H8.5M19.5 14H24.5" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
    <circle cx="14" cy="14" r="3" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" />
    <circle cx="14" cy="14" r="1.1" fill="#FEF08A" />
  </svg>
);

export const IconSpecialObs: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#EFF6FF" />
    <path d="M7 20L13.5 8.5L21 18.5" stroke="#0EA5E9" strokeWidth="2" strokeDasharray="2.5 2" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="13.5,5.5 17.5,12 9.5,12" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="7" cy="20" r="2.6" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <circle cx="21" cy="18.5" r="2.6" fill="#F97316" stroke="#1E293B" strokeWidth="1.4" />
  </svg>
);

export const IconStakeSlew: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#EFF6FF" />
    <path d="M7.5 14C7.5 10.4 10.4 7.5 14 7.5C17 7.5 19.6 9.5 20.3 12.3" stroke="#0EA5E9" strokeWidth="2.3" strokeLinecap="round" />
    <polygon points="21,14.5 23,10.2 18.2,11.6" fill="#0EA5E9" />
    <circle cx="14" cy="15.5" r="4.8" fill="#FACC15" stroke="#1E293B" strokeWidth="1.6" />
    <path d="M14 15.5L17.2 12.3" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const IconStakeDrive: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#ECFDF5" />
    <path d="M11 11.5H17V19.5L14 23.5L11 19.5V11.5Z" fill="#FACC15" stroke="#1E293B" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M11 15H17L20.8 13.4L19.4 16.8H17" fill="#EC4899" stroke="#1E293B" strokeWidth="1.3" strokeLinejoin="round" />
    <circle cx="19.5" cy="8.5" r="4.8" fill="#10B981" stroke="#1E293B" strokeWidth="1.5" />
    <path d="M17.4 8.5L19 10.2L22 7.2" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconViewMenu: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <circle cx="8" cy="9.5" r="1.8" fill="#EF4444" />
    <circle cx="8" cy="14" r="1.8" fill="#0EA5E9" />
    <circle cx="8" cy="18.5" r="1.8" fill="#10B981" />
    <path d="M12.2 9.5H21M12.2 14H21M12.2 18.5H21" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const IconNumericReadout: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#EFF6FF" />
    <rect x="6" y="6.5" width="16" height="15" rx="3" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" />
    <rect x="8.2" y="8.6" width="11.6" height="5" rx="1.2" fill="#0EA5E9" />
    <path d="M9.8 11.1H15.5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="17.8" cy="11.1" r="1" fill="#FACC15" />
    <rect x="8.5" y="15.4" width="3.2" height="2.4" rx="0.6" fill="#FACC15" />
    <rect x="12.8" y="15.4" width="3.2" height="2.4" rx="0.6" fill="#10B981" />
    <rect x="17.1" y="15.4" width="2.8" height="2.4" rx="0.6" fill="#EF4444" />
  </svg>
);

export const IconPointList: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FEF9C3" />
    <rect x="6.5" y="6.5" width="15" height="15" rx="3" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" />
    <circle cx="10.2" cy="10.5" r="1.5" fill="#EF4444" />
    <path d="M13.2 10.5H18.8" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="10.2" cy="14.2" r="1.5" fill="#0EA5E9" />
    <path d="M13.2 14.2H18.8" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="10.2" cy="17.9" r="1.5" fill="#10B981" />
    <path d="M13.2 17.9H18.8" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const IconRadarGuide: React.FC<IconProps> = ({className = 'w-6 h-6'}) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="12.5" fill="#FFF1F2" />
    <circle cx="14" cy="14" r="8.5" fill="#FFFFFF" stroke="#EF4444" strokeWidth="1.8" />
    <circle cx="14" cy="14" r="5" fill="#FEF9C3" stroke="#0EA5E9" strokeWidth="1.6" />
    <circle cx="14" cy="14" r="2.2" fill="#EF4444" />
    <circle cx="18.8" cy="9.2" r="2.3" fill="#10B981" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconOffsetTool: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M6.5 16.5L13 10M13 10H9M13 10V14" stroke="#0EA5E9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="6.5" cy="16.5" r="2.2" fill="#10B981" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="16.8" cy="7.2" r="2.5" fill="#EF4444" stroke="#1E293B" strokeWidth="1.3" />
  </svg>
);

export const IconTwoPtOffset: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <path d="M5.5 17L12.5 11.5L18.5 7" stroke="#0EA5E9" strokeWidth="2" strokeLinecap="round" />
    <circle cx="5.5" cy="17" r="2.2" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="12.5" cy="11.5" r="2.2" fill="#10B981" stroke="#1E293B" strokeWidth="1.2" />
    <circle cx="18.5" cy="7" r="2.2" fill="#EF4444" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconSplitObs: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#ECFDF5" />
    <path d="M5.5 17L15 7.5" stroke="#10B981" strokeWidth="2" strokeDasharray="2.2 2" strokeLinecap="round" />
    <path d="M9 17.5C12.5 17.5 15.5 14.5 15.5 11" stroke="#F97316" strokeWidth="2" strokeLinecap="round" />
    <circle cx="17" cy="7" r="2.3" fill="#EF4444" stroke="#1E293B" strokeWidth="1.2" />
    <polygon points="5.5,14.5 8,19 3,19" fill="#FACC15" stroke="#1E293B" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

export const IconPoleHeight: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF7ED" />
    <path d="M9 6V19" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
    <polygon points="9,4.5 12.5,9.5 5.5,9.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M16.5 6V18M14.5 8L16.5 5.5L18.5 8M14.5 16L16.5 18.5L18.5 16" stroke="#EF4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconZoomInColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#EFF6FF" />
    <circle cx="10.5" cy="10.5" r="5.5" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="1.8" />
    <path d="M14.5 14.5L18.8 18.8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M10.5 8.2V12.8M8.2 10.5H12.8" stroke="#10B981" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const IconZoomOutColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FFF7ED" />
    <circle cx="10.5" cy="10.5" r="5.5" fill="#FFFFFF" stroke="#F97316" strokeWidth="1.8" />
    <path d="M14.5 14.5L18.8 18.8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M8.2 10.5H12.8" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const IconGpsPinColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#E0F2FE" />
    <path
      d="M12 19.5C12 19.5 17 14.2 17 10.2C17 7.4 14.8 5.2 12 5.2C9.2 5.2 7 7.4 7 10.2C7 14.2 12 19.5 12 19.5Z"
      fill="#0EA5E9"
      stroke="#1E293B"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="10.2" r="2.1" fill="#FACC15" stroke="#1E293B" strokeWidth="1" />
  </svg>
);

export const IconCenterStationColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <polygon points="12,5.5 18.5,17.5 5.5,17.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.7" strokeLinejoin="round" />
    <circle cx="12" cy="13.5" r="2.1" fill="#EF4444" />
  </svg>
);

export const IconFitAllColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#ECFDF5" />
    <path d="M6.5 9.5V6.5H9.5M14.5 6.5H17.5V9.5M17.5 14.5V17.5H14.5M9.5 17.5H6.5V14.5" stroke="#10B981" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="2.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconExpandColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M13.5 6.5H17.5V10.5M17.5 6.5L13 11M10.5 17.5H6.5V13.5M6.5 17.5L11 13" stroke="#B45309" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconShrinkColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M17.5 10.5H13.5V6.5M17.5 6.5L13.5 10.5M6.5 13.5H10.5V17.5M6.5 17.5L10.5 13.5" stroke="#B45309" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconDirArrowColor: React.FC<{
  dir: 'left' | 'right' | 'up' | 'down';
  className?: string;
}> = ({dir, className = 'w-6 h-6'}) => {
  const rot = dir === 'right' ? 0 : dir === 'down' ? 90 : dir === 'left' ? 180 : 270;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
      <g transform={`rotate(${rot} 12 12)`}>
        <path
          d="M5.5 12H17.5M12.5 7L17.8 12L12.5 17"
          stroke="#EA580C"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};

export const IconResetZeroH: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <path d="M7.5 11.5C8 8.3 10.8 6.2 14 6.6C16.8 7 18.8 9.2 19 12C19.2 15 16.9 17.6 13.9 17.8C11.8 17.9 9.9 16.8 9 15.1" stroke="#D97706" strokeWidth="2" strokeLinecap="round" />
    <polygon points="5,11 9.5,11 7.2,14.5" fill="#D97706" />
    <circle cx="12.5" cy="12" r="2.2" fill="#0EA5E9" stroke="#1E293B" strokeWidth="1.2" />
  </svg>
);

export const IconDemoMovePrism: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FEF9C3" />
    <polygon points="12,5 17.5,14.5 6.5,14.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M12 14.5V19.5" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="11.2" r="1.8" fill="#0EA5E9" />
  </svg>
);

export const IconHistoryClockColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#ECFDF5" />
    <circle cx="12" cy="12" r="7" fill="#FFFFFF" stroke="#10B981" strokeWidth="1.8" />
    <path d="M12 8.2V12.2L15 14" stroke="#1E293B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCheckOkColor: React.FC<IconProps> = ({className = 'w-5 h-5'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#DCFCE7" />
    <circle cx="12" cy="12" r="7.5" fill="#10B981" stroke="#1E293B" strokeWidth="1.4" />
    <path d="M8.8 12.2L11 14.5L15.6 9.8" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconPlaneTableTool: React.FC<IconProps> = ({className = 'w-7 h-7'}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#FEF9C3" />
    <rect x="6" y="7.5" width="20" height="17" rx="2.8" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.7" />
    <rect x="8" y="9.5" width="16" height="11" rx="1" fill="#F6F5F0" stroke="#CBD5E1" strokeWidth="1" />
    <polygon points="10,18.2 14.5,11.8 20.5,13 18.8,18.5" fill="#FDE68A" fillOpacity="0.65" stroke="#EF4444" strokeWidth="1.4" strokeLinejoin="round" />
    <circle cx="10" cy="18.2" r="1.4" fill="#1E293B" />
    <circle cx="14.5" cy="11.8" r="1.4" fill="#0EA5E9" />
    <circle cx="20.5" cy="13" r="1.4" fill="#10B981" />
    <path d="M20.2 21.8L24.5 17.5L26 19L21.7 23.3L19.7 23.8L20.2 21.8Z" fill="#FACC15" stroke="#1E293B" strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

// Compatibility exports
export const IconSettingsTile = IconSettingsPresets;
export const IconExchangeTile = IconExchangeTool;
export const IconMapTile = IconMapTool;
export const IconCogoTile = IconCogoTool;
