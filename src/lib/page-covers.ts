import type { CSSProperties } from 'react';

export interface CoverPreset {
  id: string;
  label: string;
  background: string;
}

const TAKTIS_NAVY_WAVE_SVG = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 270" preserveAspectRatio="none">' +
    '<path d="M0 200 C 300 120, 520 260, 820 170 S 1200 150, 1200 150 V270 H0Z" fill="rgba(255,255,255,0.07)"/>' +
    '<path d="M0 240 C 260 190, 600 280, 900 220 S 1200 210, 1200 210 V270 H0Z" fill="rgba(255,255,255,0.06)"/>' +
    '<circle cx="1020" cy="70" r="120" fill="rgba(255,255,255,0.05)"/>' +
    '</svg>',
);

export const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'preset:taktis-navy',
    label: 'Taktis Navy',
    background: `url("data:image/svg+xml,${TAKTIS_NAVY_WAVE_SVG}"), linear-gradient(135deg, #0C2C49 0%, #1C737F 100%)`,
  },
  {
    id: 'preset:ocean-wave',
    label: 'Ocean Wave',
    background: 'linear-gradient(135deg, #0f3d5e 0%, #166088 55%, #4a90b8 100%)',
  },
  {
    id: 'preset:slate-mist',
    label: 'Slate Mist',
    background: 'linear-gradient(135deg, #27303f 0%, #4b5563 55%, #9ca3af 100%)',
  },
  {
    id: 'preset:forest-canopy',
    label: 'Forest',
    background: 'linear-gradient(135deg, #123524 0%, #1e5631 55%, #4c9a2a 100%)',
  },
  {
    id: 'preset:warm-amber',
    label: 'Warm Amber',
    background: 'linear-gradient(135deg, #7c2d12 0%, #c2410c 55%, #f59e0b 100%)',
  },
  {
    id: 'preset:dusk-plum',
    label: 'Dusk Plum',
    background: 'linear-gradient(135deg, #3b0764 0%, #6b21a8 55%, #c084fc 100%)',
  },
  {
    id: 'preset:rose-quartz',
    label: 'Rose Quartz',
    background: 'linear-gradient(135deg, #881337 0%, #be123c 55%, #fb7185 100%)',
  },
  {
    id: 'preset:minimal-paper',
    label: 'Paper',
    background: 'linear-gradient(135deg, #e7e5e4 0%, #f5f5f4 60%, #d6d3d1 100%)',
  },
];

export const DEFAULT_COVER_URL = COVER_PRESETS[0].id;

export function resolveCoverStyle(coverUrl: string, position = 50): CSSProperties {
  const preset = COVER_PRESETS.find((p) => p.id === coverUrl);
  if (preset) {
    return {
      backgroundImage: preset.background,
      backgroundSize: '100% 100%',
      backgroundPosition: 'center',
    };
  }
  return {
    backgroundImage: `url("${coverUrl.replace(/"/g, '%22')}")`,
    backgroundSize: 'cover',
    backgroundPosition: `center ${Math.max(0, Math.min(100, position))}%`,
  };
}
