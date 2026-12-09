// The JS host owns color conversion, palette semantics and output rounding.
// These kernels operate on exact f64 Lab/RGBA values prepared by that host.
const STRIDE: usize = 7;
const MAX_POINTS: usize = 65_536;
const MAX_COLORS: usize = 128;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seeds_preserve_first_ties_and_stop_at_distinct_colors() {
        let points = [
            0., 0., 0., 255., 0., 0., 0., 255., 255., 255., 255., 100., 0., 0., 0., 0., 0., 255.,
            0., 0., 0.,
        ];
        let mut scratch = [0.; 3];
        let mut seeds = [0; 3];
        assert_eq!(seed_indices(&points, 3, &mut scratch, &mut seeds), 2);
        assert_eq!(&seeds[..2], &[0, 1]);
    }

    #[test]
    fn assignment_and_reduction_preserve_alpha_and_order() {
        let points = [
            10., 20., 30., 255., 50., 0., 0., 40., 50., 60., 10., 50., 0., 0., 20., 30., 40., 255.,
            50., 0., 0.,
        ];
        let centers = [0., 0., 0., 255., 50., 0., 0., 0., 0., 0., 10., 50., 0., 0.];
        let mut assignments = [0; 3];
        let mut sums = [0.; 10];
        assign_reduce(&points, &centers, &mut assignments, Some(&mut sums));
        assert_eq!(assignments, [0, 1, 0]);
        assert_eq!(sums, [30., 50., 70., 510., 2., 40., 50., 60., 10., 1.]);
    }

    #[test]
    fn rejects_oversized_workspace() {
        assert_eq!(prepare(0, 2), 0);
        assert_eq!(prepare(MAX_POINTS + 1, 2), 0);
        assert_eq!(prepare(1, MAX_COLORS + 1), 0);
        assert_eq!(prepare(2, 2), 1);
    }
}

use std::cell::RefCell;

#[inline]
fn lab_sq(a: &[f64], b: &[f64]) -> f64 {
    let l = a[4] - b[4];
    let ca = a[5] - b[5];
    let cb = a[6] - b[6];
    l * l + ca * ca + cb * cb
}

#[inline]
fn distance_sq(a: &[f64], b: &[f64]) -> f64 {
    let alpha = 0.1 * (a[3] - b[3]);
    lab_sq(a, b) + alpha * alpha
}

fn seed_indices(points: &[f64], colors: usize, nearest: &mut [f64], seeds: &mut [u32]) -> usize {
    let n = points.len() / STRIDE;
    let mut mean = [0.; STRIDE];
    for p in points.as_chunks::<STRIDE>().0.iter() {
        for c in 4..7 {
            mean[c] += p[c];
        }
    }
    for m in &mut mean[4..7] {
        *m /= n as f64;
    }
    let mut best = f64::INFINITY;
    let mut first = 0;
    for (i, p) in points.as_chunks::<STRIDE>().0.iter().enumerate() {
        let d = lab_sq(p, &mean);
        if d < best {
            best = d;
            first = i;
        }
    }
    seeds[0] = first as u32;
    nearest.fill(f64::INFINITY);
    let mut count = 1;
    while count < colors {
        let k = seeds[count - 1] as usize * STRIDE;
        let newest = &points[k..k + STRIDE];
        let mut biggest = 0.;
        let mut farthest = 0;
        for (i, p) in points.as_chunks::<STRIDE>().0.iter().enumerate() {
            nearest[i] = nearest[i].min(distance_sq(p, newest));
            if nearest[i] > biggest {
                biggest = nearest[i];
                farthest = i;
            }
        }
        if biggest < 1e-8 {
            break;
        }
        seeds[count] = farthest as u32;
        count += 1;
    }
    count
}

fn assign_reduce(
    points: &[f64],
    centers: &[f64],
    assignments: &mut [u32],
    mut sums: Option<&mut [f64]>,
) {
    if let Some(s) = sums.as_deref_mut() {
        s.fill(0.);
    }
    for (i, p) in points.as_chunks::<STRIDE>().0.iter().enumerate() {
        let mut best = 0;
        let mut min_d = f64::INFINITY;
        for (c, center) in centers.as_chunks::<STRIDE>().0.iter().enumerate() {
            // Preserve JS sqrt comparison and first-index tie behavior.
            let d = distance_sq(p, center).sqrt();
            if d < min_d {
                min_d = d;
                best = c;
            }
        }
        assignments[i] = best as u32;
        if let Some(s) = sums.as_deref_mut() {
            let k = best * 5;
            for c in 0..4 {
                s[k + c] += p[c];
            }
            s[k + 4] += 1.;
        }
    }
}

#[derive(Default)]
struct Workspace {
    points: Vec<f64>,
    centers: Vec<f64>,
    nearest: Vec<f64>,
    seeds: Vec<u32>,
    assignments: Vec<u32>,
    sums: Vec<f64>,
}

thread_local! {
    static WORKSPACE: RefCell<Workspace> = RefCell::new(Workspace::default());
}

#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    2
}

#[no_mangle]
pub extern "C" fn prepare(n: usize, k: usize) -> u32 {
    if n == 0 || n > MAX_POINTS || k == 0 || k > MAX_COLORS {
        return 0;
    }
    WORKSPACE.with(|w| {
        let mut w = w.borrow_mut();
        w.points.resize(n * STRIDE, 0.);
        w.centers.resize(k * STRIDE, 0.);
        w.nearest.resize(n, 0.);
        w.seeds.resize(k, 0);
        w.assignments.resize(n, 0);
        w.sums.resize(k * 5, 0.);
    });
    1
}

macro_rules! expose_ptr {
    ($name:ident, $field:ident, $ty:ty) => {
        #[no_mangle]
        pub extern "C" fn $name() -> *mut $ty {
            WORKSPACE.with(|w| w.borrow_mut().$field.as_mut_ptr())
        }
    };
}
expose_ptr!(points_ptr, points, f64);
expose_ptr!(centers_ptr, centers, f64);
expose_ptr!(seeds_ptr, seeds, u32);
expose_ptr!(assignments_ptr, assignments, u32);
expose_ptr!(sums_ptr, sums, f64);

#[no_mangle]
pub extern "C" fn seed() -> usize {
    WORKSPACE.with(|w| {
        let mut w = w.borrow_mut();
        let Workspace {
            points,
            nearest,
            seeds,
            ..
        } = &mut *w;
        if points.is_empty() || seeds.is_empty() {
            return 0;
        }
        seed_indices(points, seeds.len(), nearest, seeds)
    })
}

#[no_mangle]
pub extern "C" fn assign(k: usize, reduce: u32) -> u32 {
    WORKSPACE.with(|w| {
        let mut w = w.borrow_mut();
        let Workspace {
            points,
            centers,
            assignments,
            sums,
            ..
        } = &mut *w;
        if k == 0 || k > centers.len() / STRIDE || points.is_empty() {
            return 0;
        }
        assign_reduce(
            points,
            &centers[..k * STRIDE],
            assignments,
            if reduce != 0 {
                Some(&mut sums[..k * 5])
            } else {
                None
            },
        );
        1
    })
}

mod image;
