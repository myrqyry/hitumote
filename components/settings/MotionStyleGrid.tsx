import React from 'react';
import FlashIcon from '@mingcute/react/core-regular/flash';
import TargetIcon from '@mingcute/react/core-regular/target';
import ShuffleIcon from '@mingcute/react/core-regular/shuffle';
import ArrowDownIcon from '@mingcute/react/core-regular/arrow-down';
import ArrowUpIcon from '@mingcute/react/core-regular/arrow-up';
import SpiralIcon from '@mingcute/react/core-regular/refresh-3';
import VortexIcon from '@mingcute/react/core-regular/tornado-2';
import ImplodeIcon from '@mingcute/react/core-regular/zoom-in';
import RainIcon from '@mingcute/react/core-regular/rain';
import OrbitIcon from '@mingcute/react/core-regular/refresh-4';
import ArrowRightIcon from '@mingcute/react/core-regular/arrow-right';
import BubbleIcon from '@mingcute/react/core-regular/bubble';
import GridIcon from '@mingcute/react/core-regular/grid';
import MagnetIcon from '@mingcute/react/core-regular/magnet';
import BurstIcon from '@mingcute/react/core-regular/asterisk-2';
import DropIcon from '@mingcute/react/core-regular/drop';
import ShatterIcon from '@mingcute/react/core-regular/hexagons-2';
import SprayIcon from '@mingcute/react/core-regular/fan-direction-up';
import WindIcon from '@mingcute/react/core-regular/wind';
import FireworkIcon from '@mingcute/react/core-regular/firework';
import TornadoIcon from '@mingcute/react/core-regular/tornado';
import WaveIcon from '@mingcute/react/core-regular/wave';
import ChainIcon from '@mingcute/react/core-regular/link-2';
import PortalIcon from '@mingcute/react/core-regular/entrance';
import RingIcon from '@mingcute/react/core-regular/circle-dash';
import type { AppSettings } from '../../types';

type MotionStyle = AppSettings['assemblyStyle'] | AppSettings['destructStyle'];

// All icons are from the installed MingCute set. Explicit mapping makes it
// impossible to silently ship a new style without choosing an appropriate icon.
const STYLE_ICONS: Record<MotionStyle, typeof FlashIcon> = {
  instant: FlashIcon,
  converge: TargetIcon,
  random: ShuffleIcon,
  fall: ArrowDownIcon,
  rise: ArrowUpIcon,
  spiral: SpiralIcon,
  vortex: VortexIcon,
  implode: ImplodeIcon,
  rain: RainIcon,
  orbit: OrbitIcon,
  slide: ArrowRightIcon,
  pop: BubbleIcon,
  grid: GridIcon,
  magnetic: MagnetIcon,
  explode: BurstIcon,
  drop: DropIcon,
  shatter: ShatterIcon,
  fountain: SprayIcon,
  wind: WindIcon,
  bounce: BubbleIcon,
  firework: FireworkIcon,
  tornado: TornadoIcon,
  wave: WaveIcon,
  chain: ChainIcon,
  portal: PortalIcon,
  disk_burst: BurstIcon,
  cone_spray: SprayIcon,
  ring_burst: RingIcon,
};

interface StyleOption<T extends MotionStyle> {
  value: T;
  label: string;
}

interface Props<T extends MotionStyle> {
  name: 'assembly' | 'destruct';
  options: readonly StyleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  hint: string;
}

export default function MotionStyleGrid<T extends MotionStyle>({ name, options, value, onChange, hint }: Props<T>) {
  return (
    <div className="settings-motion-choices">
      <div className="settings-motion-grid" role="group"
        aria-label={name === 'assembly' ? 'Assembly animation style' : 'Destruction animation style'}
        data-motion-grid={name}>
        {options.map(option => {
          const Icon: typeof FlashIcon = STYLE_ICONS[option.value];
          return (
            <button type="button" key={option.value}
              className={'settings-motion-tile' + (value === option.value ? ' settings-motion-tile--selected' : '')}
              aria-pressed={value === option.value}
              onClick={() => onChange(option.value)}>
              <Icon size={18} aria-hidden="true" className="settings-motion-tile__icon" />
              <span className="settings-motion-tile__label">{option.label}</span>
            </button>
          );
        })}
      </div>
      <p className="settings-hint settings-motion-hint">{hint}</p>
    </div>
  );
}
