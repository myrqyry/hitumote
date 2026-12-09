import React from 'react';
import { ASSEMBLY_STYLE_OPTIONS } from '../../../constants';
import { DESTRUCT_STYLE_OPTIONS } from '../../../constants';
import { AppSettings } from '../../../types';
import { SectionHeader, Slider } from '../SettingsControls';
import MotionStyleGrid from '../MotionStyleGrid';
import { SettingsSectionProps } from './types';

const ASSEMBLY_DESCRIPTIONS: Record<AppSettings['assemblyStyle'], string> = {
  instant: 'Places the emote immediately, without an assembly phase.',
  converge: 'Individual pixels emerge from the center at staggered intervals and settle into their targets.',
  random: 'Scattered pixels fly inward to their target positions.',
  fall: 'Pixels descend from above with a loose horizontal spread.',
  rise: 'Pixels move upward from below the emote.',
  spiral: 'Pixels make two revolutions while contracting into place.',
  vortex: 'A tighter three-turn vortex gathers the particles.',
  implode: 'Far-flung particles accelerate inward to their target positions.',
  rain: 'A wide curtain of pixels falls into the picture.',
  orbit: 'Particles orbit once before settling into their targets.',
  slide: 'Pixels enter sideways from the left.',
  pop: 'Pixels grow from tiny specks as they travel outward.',
  grid: 'An offset lattice of pixels aligns into the image.',
  magnetic: 'Pixels curve around their targets as they are attracted inward.',
};

const DESTRUCT_DESCRIPTIONS: Record<AppSettings['destructStyle'], string> = {
  explode: 'Particles spread outward in a radial burst.',
  drop: 'Particles break free and drop under gravity.',
  shatter: 'Fragments scatter in irregular directions and speeds.',
  fountain: 'Particles spray upward and arc back down.',
  spiral: 'A diagonal outward launch with a tangential twist.',
  vortex: 'Particles launch tangentially around the emote center.',
  rise: 'Particles rise upward before material physics takes over.',
  wind: 'Strong horizontal gusts carry pieces across the scene.',
  bounce: 'An energetic upward kick, followed by material collisions.',
  firework: 'Particles launch upward, then burst radially near the apex.',
  tornado: 'An upward and outward launch with a tangential twist.',
  implode: 'Pixels collapse inward toward the emote center.',
  wave: 'A sinusoidal pattern of initial velocities across the pixels.',
  rain: 'Pieces fall downward with varied speeds.',
  magnetic: 'Pieces initially accelerate toward the emote center.',
  chain: 'Nearby particles trigger additional bursts after an initial seed.',
  portal: 'Pixels jump across the emote center and fly out from the exit.',
  disk_burst: 'A wide, shallow horizontal spray.',
  cone_spray: 'An upward spray within a narrow cone.',
  ring_burst: 'Pixels burst radially, following their original positions.',
};

const TimingSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  return (
    <section className="space-y-4">
      <SectionHeader>Lifecycle & Break</SectionHeader>

      <div className="settings-card space-y-3">
        <div>
          <label className="settings-input-label">Assemble</label>
          <MotionStyleGrid
            name="assembly"
            options={ASSEMBLY_STYLE_OPTIONS}
            value={localSettings.assemblyStyle}
            onChange={value => onChange('assemblyStyle', value)}
            hint={ASSEMBLY_DESCRIPTIONS[localSettings.assemblyStyle]}
          />
        </div>

        <Slider
          label="Assemble Time"
          value={localSettings.assemblyDuration}
          display={`${localSettings.assemblyDuration}ms`}
          min={0}
          max={10000}
          step={100}
          onChange={(v) => onChange('assemblyDuration', v)}
          hint="How long particles take to gather into the emote shape"
        />
      </div>

      <div className="settings-card space-y-3">
        <label className="settings-input-label">Sustain</label>
        <Slider
          label="Sustain Time"
          value={localSettings.sustainDuration}
          display={`${localSettings.sustainDuration}ms`}
          min={0}
          max={60000}
          step={100}
          onChange={(v) => onChange('sustainDuration', v)}
          hint="How long the assembled emote stays intact before it breaks"
        />
      </div>

      <div className="settings-card space-y-3">
        <label className="settings-input-label">Destruct</label>
        <MotionStyleGrid
          name="destruct"
          options={DESTRUCT_STYLE_OPTIONS}
          value={localSettings.destructStyle}
          onChange={value => onChange('destructStyle', value)}
          hint={DESTRUCT_DESCRIPTIONS[localSettings.destructStyle]}
        />

        <Slider
          label="Destruct Multiplier"
          value={localSettings.destructForce}
          display={`${localSettings.destructForce.toFixed(1)}x`}
          min={0}
          max={10}
          step={0.5}
          onChange={(v) => onChange('destructForce', v)}
          hint="Main intensity control for the break-apart motion"
        />

      </div>

      <div className="settings-card space-y-3">
        <label className="settings-input-label">Remain</label>
        <Slider
          label="Remain Hold"
          value={localSettings.pileDuration}
          display={`${localSettings.pileDuration / 1000}s`}
          min={0}
          max={60000}
          step={1000}
          onChange={(v) => onChange('pileDuration', v)}
          hint="How long settled particles stay on screen before fading"
        />

        <Slider
          label="Remain Fade"
          value={localSettings.fadeDuration}
          display={`${localSettings.fadeDuration}ms`}
          min={0}
          max={60000}
          step={1000}
          onChange={(v) => onChange('fadeDuration', v)}
          hint="How long the final disappearance takes"
        />
      </div>
    </section>
  );
};

export default TimingSection;
