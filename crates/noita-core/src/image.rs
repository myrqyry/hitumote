use std::cell::RefCell;

const MAX_PIXELS: usize = 384 * 384;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn contrast_repeats_edge_samples_and_preserves_luma() {
        let input = [0, 0, 0, 255, 255, 255, 255, 64, 0, 0, 0, 0];
        let mut ws = ImageWorkspace::default();
        ws.input.extend(input);
        assert!(ws.contrast(3, 1, 1, 1));
        assert_eq!(ws.stats.len(), 9);
        assert_eq!(&ws.stats[..3], &[0., 0., 0.]);
        assert_eq!(&ws.stats[3..6], &[0., 1., 1.]);
    }

    #[test]
    fn morphology_preserves_cross_vs_square_and_alpha() {
        let mut input = vec![0; 3 * 3 * 4];
        input[0..4].copy_from_slice(&[200, 80, 40, 255]);
        let mut out = vec![0; input.len()];
        morphology_pass(&input, &mut out, 3, 3, true, false);
        assert_eq!(&out[16..20], &[200, 80, 40, 255]);
        morphology_pass(&input, &mut out, 3, 3, true, true);
        assert_eq!(&out[16..20], &[0, 0, 0, 0]);
        assert_eq!(&out[4..8], &[200, 80, 40, 255]);
    }

    #[test]
    fn rejects_excessive_image_dimensions() {
        assert_eq!(image_prepare(MAX_PIXELS + 1), 0);
        assert_eq!(image_prepare(0), 0);
        assert_eq!(image_prepare(9), 1);
        assert_eq!(image_contrast(3, 3, 0, 1), 0);
        assert_eq!(image_morph(3, 3, 0, 0), 0);
    }
}

#[derive(Default)]
struct ImageWorkspace {
    input: Vec<u8>,
    output: Vec<u8>,
    luminance: Vec<f64>,
    stats: Vec<f64>,
    patch: Vec<f64>,
}

impl ImageWorkspace {
    fn valid_size(&self, w: usize, h: usize) -> bool {
        w > 0 && h > 0 && w.checked_mul(h).and_then(|n| n.checked_mul(4)) == Some(self.input.len())
    }

    fn contrast(&mut self, w: usize, h: usize, patch: usize, stride: usize) -> bool {
        if !self.valid_size(w, h) || !(1..=16).contains(&patch) || !(1..=32).contains(&stride) {
            return false;
        }
        self.luminance.resize(w * h, 0.);
        for (i, p) in self.input.as_chunks::<4>().0.iter().enumerate() {
            self.luminance[i] =
                (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64) / 255.;
        }
        self.stats
            .resize(w.div_ceil(stride) * h.div_ceil(stride) * 3, 0.);
        let diameter = 2 * patch + 1;
        self.patch.resize(diameter * diameter, 0.);
        let mut offset = 0;
        for y in (0..h).step_by(stride) {
            for x in (0..w).step_by(stride) {
                let mut i = 0;
                let mut min = 1_f64;
                let mut max = 0_f64;
                for dy in 0..diameter {
                    let py = (y + dy).saturating_sub(patch).min(h - 1);
                    for dx in 0..diameter {
                        let px = (x + dx).saturating_sub(patch).min(w - 1);
                        let l = self.luminance[py * w + px];
                        self.patch[i] = l;
                        i += 1;
                        if dx.abs_diff(patch) <= patch / 2 && dy.abs_diff(patch) <= patch / 2 {
                            min = min.min(l);
                            max = max.max(l);
                        }
                    }
                }
                let mid = self.patch.len() / 2;
                let (_, median, _) = self.patch.select_nth_unstable_by(mid, f64::total_cmp);
                self.stats[offset..offset + 3].copy_from_slice(&[*median, min, max]);
                offset += 3;
            }
        }
        true
    }
}

fn morphology_pass(input: &[u8], out: &mut [u8], w: usize, h: usize, dilate: bool, cross: bool) {
    for y in 0..h {
        let rows = [y.saturating_sub(1), y, (y + 1).min(h - 1)];
        for x in 0..w {
            let cols = [x.saturating_sub(1), x, (x + 1).min(w - 1)];
            let mut p = if dilate { [0; 4] } else { [255; 4] };
            for (dy, &py) in rows.iter().enumerate() {
                for (dx, &px) in cols.iter().enumerate() {
                    if cross && dy != 1 && dx != 1 {
                        continue;
                    }
                    let idx = (py * w + px) * 4;
                    for c in 0..4 {
                        p[c] = if dilate {
                            p[c].max(input[idx + c])
                        } else {
                            p[c].min(input[idx + c])
                        };
                    }
                }
            }
            let i = (y * w + x) * 4;
            out[i..i + 4].copy_from_slice(&p);
        }
    }
}

thread_local! {
    static IMAGE: RefCell<ImageWorkspace> = RefCell::new(ImageWorkspace::default());
}
#[no_mangle]
pub extern "C" fn image_prepare(n: usize) -> u32 {
    if n == 0 || n > MAX_PIXELS {
        return 0;
    }
    IMAGE.with(|w| w.borrow_mut().input.resize(n * 4, 0));
    1
}
#[no_mangle]
pub extern "C" fn image_input_ptr() -> *mut u8 {
    IMAGE.with(|w| w.borrow_mut().input.as_mut_ptr())
}
#[no_mangle]
pub extern "C" fn image_stats_ptr() -> *const f64 {
    IMAGE.with(|w| w.borrow().stats.as_ptr())
}
#[no_mangle]
pub extern "C" fn image_contrast(w: usize, h: usize, patch: usize, stride: usize) -> u32 {
    IMAGE.with(|ws| ws.borrow_mut().contrast(w, h, patch, stride) as u32)
}
#[no_mangle]
pub extern "C" fn image_morph(w: usize, h: usize, iterations: usize, mode: u32) -> u32 {
    IMAGE.with(|ws| {
        let mut ws = ws.borrow_mut();
        if !ws.valid_size(w, h) || !(1..=16).contains(&iterations) || mode > 3 {
            return 0;
        }
        let ImageWorkspace { input, output, .. } = &mut *ws;
        output.resize(input.len(), 0);
        for _ in 0..iterations {
            morphology_pass(input, output, w, h, mode & 1 != 0, mode & 2 != 0);
            std::mem::swap(input, output);
        }
        1
    })
}
