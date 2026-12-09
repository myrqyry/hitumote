import { readFileSync } from 'node:fs';
import { isMaterialPhysicsState, type ThermalSnapshot } from './reference';

interface ThermalExports {
  memory: WebAssembly.Memory;
  thermal_prepare(n: number, slots: number, cells: number): number;
  thermal_records_ptr(): number;
  thermal_grid_ptr(): number;
  thermal_run(cols: number, rows: number, n: number): number;
}

// Explicit local experiment; never imported by production code.
export function loadThermalExperiment(): {diffuseHeat(snapshot: ThermalSnapshot): boolean} {
  const bytes = readFileSync(new URL('./target/wasm32-unknown-unknown/release/noita_thermal_experiment.wasm', import.meta.url));
  const core = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as ThermalExports;
  return {
      diffuseHeat({particles, activeIndices, grid, cols, rows, pSize}) {
        try {
          if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols < 1 || rows < 1 ||
              !Number.isFinite(pSize) || pSize <= 0 || grid.length !== cols * rows ||
              !core.thermal_prepare(activeIndices.length, particles.length, grid.length)) return false;
          const records = new Float64Array(core.memory.buffer, core.thermal_records_ptr(), activeIndices.length * 5);
          let count = 0;
          for (let a = 0; a < activeIndices.length; a++) {
            const id = activeIndices[a];
            const p = particles[id];
            if (!p.active || !isMaterialPhysicsState(p.state)) continue;
            const i = count++ * 5;
            records[i] = id;
            records[i+1] = Math.floor(p.x / pSize);
            records[i+2] = Math.floor(p.y / pSize);
            records[i+3] = p.temperature;
            records[i+4] = p.conductivity;
          }
          if (!count) return true;
          new Int32Array(core.memory.buffer, core.thermal_grid_ptr(), grid.length).set(grid);
          if (!core.thermal_run(cols, rows, count)) return false;
          for (let a = 0; a < count; a++) {
            const i = a * 5;
            particles[records[i]].temperature = records[i+3];
          }
          return true;
        } catch { return false; }
      }
  };
}
