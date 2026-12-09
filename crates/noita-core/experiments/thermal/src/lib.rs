// Ordered in-place heat diffusion: the host retains phase transitions and cooling.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_active_order_and_ignores_missing_slots() {
        let mut ws = ThermalWorkspace::default();
        assert!(ws.prepare(3, 8, 3));
        // slot, grid x/y, temperature, conductivity
        ws.records.copy_from_slice(&[
            6., 0., 0., 100., 1., 2., 1., 0., 0., 1., 5., 2., 0., 20., 0.,
        ]);
        ws.grid.copy_from_slice(&[6, 2, 4]);
        assert!(ws.run(3, 1, 3));
        assert_eq!(ws.records[3], 82.);
        assert_eq!(ws.records[8], 18.);
        assert_eq!(ws.records[13], 20.);
    }

    #[test]
    fn rejects_invalid_shapes_and_slot_ids() {
        let mut ws = ThermalWorkspace::default();
        assert!(!ws.prepare(0, 10, 10));
        assert!(!ws.prepare(1, 10, MAX_GRID + 1));
        assert!(ws.prepare(1, 2, 4));
        ws.records[0] = 2.;
        assert!(!ws.run(2, 2, 1));
        assert!(!ws.run(3, 2, 1));
    }
}

use std::cell::RefCell;

const MAX_PARTICLES: usize = 50_000;
const MAX_GRID: usize = 1_048_576;
const STRIDE: usize = 5;

#[derive(Default)]
struct ThermalWorkspace {
    records: Vec<f64>,
    slot_map: Vec<i32>,
    grid: Vec<i32>,
}

impl ThermalWorkspace {
    fn prepare(&mut self, n: usize, slots: usize, cells: usize) -> bool {
        if n == 0 || n > slots || slots > MAX_PARTICLES || cells == 0 || cells > MAX_GRID {
            return false;
        }
        self.records.resize(n * STRIDE, 0.);
        self.slot_map.resize(slots, -1);
        self.grid.resize(cells, -1);
        true
    }

    fn run(&mut self, cols: usize, rows: usize, n: usize) -> bool {
        if cols == 0
            || rows == 0
            || cols.checked_mul(rows) != Some(self.grid.len())
            || n > self.records.len() / STRIDE
        {
            return false;
        }
        self.slot_map.fill(-1);
        // Preserve canonical active-index order; slot numbers may be sparse.
        for i in 0..n {
            let p = &self.records[i * STRIDE..(i + 1) * STRIDE];
            let id = p[0] as usize;
            if !p.iter().all(|v| v.is_finite())
                || p[0] != id as f64
                || id >= self.slot_map.len()
                || self.slot_map[id] != -1
            {
                return false;
            }
            self.slot_map[id] = i as i32;
        }
        for i in 0..n {
            let off = i * STRIDE;
            let gx = self.records[off + 1] as i32;
            let gy = self.records[off + 2] as i32;
            let conductivity = self.records[off + 4];
            if conductivity <= 0. || gx < -1 || gy < -1 || gx > cols as i32 || gy > rows as i32 {
                continue;
            }
            for dy in -1..=1 {
                for dx in -1..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let nx = gx + dx;
                    let ny = gy + dy;
                    if nx < 0 || ny < 0 || nx >= cols as i32 || ny >= rows as i32 {
                        continue;
                    }
                    let slot = self.grid[ny as usize * cols + nx as usize];
                    if slot < 0 || slot as usize >= self.slot_map.len() {
                        continue;
                    }
                    let neighbor = self.slot_map[slot as usize];
                    if neighbor < 0 || neighbor as usize == i {
                        continue;
                    }
                    let other = neighbor as usize * STRIDE;
                    let diff = self.records[off + 3] - self.records[other + 3];
                    let transfer = diff * conductivity * self.records[other + 4] * 0.1;
                    self.records[off + 3] -= transfer;
                    self.records[other + 3] += transfer;
                }
            }
        }
        true
    }
}

thread_local! {
    static THERMAL: RefCell<ThermalWorkspace> = RefCell::new(ThermalWorkspace::default());
}

#[no_mangle]
pub extern "C" fn thermal_prepare(n: usize, slots: usize, cells: usize) -> u32 {
    THERMAL.with(|w| w.borrow_mut().prepare(n, slots, cells) as u32)
}

#[no_mangle]
pub extern "C" fn thermal_records_ptr() -> *mut f64 {
    THERMAL.with(|w| w.borrow_mut().records.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn thermal_grid_ptr() -> *mut i32 {
    THERMAL.with(|w| w.borrow_mut().grid.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn thermal_run(cols: usize, rows: usize, n: usize) -> u32 {
    THERMAL.with(|w| w.borrow_mut().run(cols, rows, n) as u32)
}
