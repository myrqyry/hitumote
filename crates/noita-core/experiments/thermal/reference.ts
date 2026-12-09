import type { Particle, ParticleState } from '../../../../types';

export type ThermalParticle = Pick<Particle, 'active' | 'state' | 'x' | 'y' | 'temperature' | 'conductivity'>;
export const isMaterialPhysicsState = (state: ParticleState): boolean => state === 'destruct' || state === 'settled';

export interface ThermalSnapshot {
  particles: readonly ThermalParticle[];
  activeIndices: readonly number[];
  grid: Int32Array;
  cols: number;
  rows: number;
  pSize: number;
}

export function diffuseHeatReference({particles,activeIndices,grid,cols,rows,pSize}: ThermalSnapshot): void {
  for (const i of activeIndices) {
    const p = particles[i];
    if (!p.active || !isMaterialPhysicsState(p.state) || p.conductivity <= 0) continue;
    const gx = Math.floor(p.x / pSize);
    const gy = Math.floor(p.y / pSize);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const neighborIdx = grid[ny * cols + nx];
        if (neighborIdx < 0 || neighborIdx >= particles.length) continue;
        const neighbor = particles[neighborIdx];
        if (!neighbor.active || neighbor === p || !isMaterialPhysicsState(neighbor.state)) continue;
        const transfer = (p.temperature - neighbor.temperature) * p.conductivity * neighbor.conductivity * 0.1;
        p.temperature -= transfer;
        neighbor.temperature += transfer;
      }
    }
  }
}
