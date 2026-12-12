import type { CSSProperties } from 'react';

export interface CoverPreset {
  id: string;
  label: string;
  background: string;
}

export const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'preset:taktis-navy',
    label: 'Taktis Navy',
    background: 'linear-gradient(135deg, #071b2e 0%, #0c2c49 48%, #1d5b8c 100%)',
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
    return { backgroundImage: preset.background };
  }
  return {
    backgroundImage: `url("${coverUrl.replace(/"/g, '%22')}")`,
    backgroundSize: 'cover',
    backgroundPosition: `center ${Math.max(0, Math.min(100, position))}%`,
  };
}
