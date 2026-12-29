//! Zero-velocity InkWash simulation passes & Beer–Lambert `EXP_LUT` rasterizer.

use alloc::vec::Vec;

use super::{
    byte_clamp, clamp_f64, exp_f64, sqrt_pair_f64, with_exp_lut, InkwashDisplayParams,
    InkwashFluidSession, CHROMA_SHIFT_SCALE, EXP_LUT_H, EXP_LUT_H2_HALF, EXP_LUT_SCALE,
    EXP_LUT_SIZE, IW, PIGMENT_CHANNEL_CEILING, PIGMENT_DIFFUSION_CEILING,
    PIGMENT_TRANSPORT_CEILING, WET_CEILING, W_MIN,
};
use crate::kernels::FastKernelError;

pub(super) fn read_dirty_rgba_impl(
    session: &InkwashFluidSession,
    x0: i32,
    y0: i32,
    out_w: usize,
    out_h: usize,
    dp: InkwashDisplayParams,
    out_rgba: &mut [u8],
) -> Result<usize, FastKernelError> {
    let needed = out_w
        .checked_mul(out_h)
        .and_then(|p| p.checked_mul(4))
        .ok_or(FastKernelError::InvalidDimensions)?;
    if out_rgba.len() < needed {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if out_w == 0 || out_h == 0 {
        return Ok(0);
    }
    let (w, h) = (session.width as i32, session.height as i32);
    let (p_r, p_g, p_b) = (dp.paper[0] * 255.0, dp.paper[1] * 255.0, dp.paper[2] * 255.0);
    let (e_r, e_g, e_b) = (byte_clamp(p_r), byte_clamp(p_g), byte_clamp(p_b));
    let inv = 1.0 / (dp.hi - dp.lo).max(1e-8);
    let in_b = x0 >= 0
        && y0 >= 0
        && i64::from(x0) + out_w as i64 <= w as i64
        && i64::from(y0) + out_h as i64 <= h as i64;
    let dst = &mut out_rgba[..needed];
    if in_b {
        for px in dst.chunks_exact_mut(4) {
            px[0] = e_r;
            px[1] = e_g;
            px[2] = e_b;
            px[3] = 0;
        }
    } else {
        dst.fill(0);
    }
    let k_str = dp.strength * EXP_LUT_SCALE;
    let [sh_r, sh_g, sh_b] = dp.sheen;
    let mut shaded = 0usize;
    with_exp_lut(|lut| {
        let exp_lookup = |d: f64| -> f64 {
            if d == 0.0 {
                return 1.0;
            }
            let p = d * k_str;
            if p >= EXP_LUT_SIZE as f64 {
                0.0
            } else if p > 0.0 {
                let k = p as usize;
                let u = p - k as f64;
                lut[k] * (1.0 - u * (EXP_LUT_H - u * EXP_LUT_H2_HALF))
            } else {
                exp_f64(-d * dp.strength)
            }
        };
        let (pig, fix, wet) = (&session.pigment, &session.fixed, &session.wet);
        let (w64, h64) = (i64::from(w), i64::from(h));
        for y in 0..out_h {
            let sy = i64::from(y0) + y as i64;
            if sy < 0 || sy >= h64 {
                continue;
            }
            let row = sy as usize * session.width;
            let out_row = y * out_w;
            for x in 0..out_w {
                let sx = i64::from(x0) + x as i64;
                if sx < 0 || sx >= w64 {
                    continue;
                }
                let idx = row + sx as usize;
                let b = idx * 4;
                let d_r = f64::from(pig[b]) + f64::from(fix[b]);
                let d_g = f64::from(pig[b + 1]) + f64::from(fix[b + 1]);
                let d_b = f64::from(pig[b + 2]) + f64::from(fix[b + 2]);
                let wt = f64::from(wet[idx]);
                let d = (out_row + x) * 4;
                if d_r == 0.0 && d_g == 0.0 && d_b == 0.0 && wt <= dp.lo {
                    if !in_b {
                        dst[d] = e_r;
                        dst[d + 1] = e_g;
                        dst[d + 2] = e_b;
                    }
                    continue;
                }
                let g = clamp_f64((wt - dp.lo) * inv, 0.0, 1.0);
                let e0 = exp_lookup(d_r);
                let e1 = if d_g == d_r { e0 } else { exp_lookup(d_g) };
                let e2 = if d_b == d_r {
                    e0
                } else if d_b == d_g {
                    e1
                } else {
                    exp_lookup(d_b)
                };
                let t_r = e0 * (1.0 - g * sh_r);
                let t_g = e1 * (1.0 - g * sh_g);
                let t_b = e2 * (1.0 - g * sh_b);
                dst[d] = byte_clamp(p_r * t_r);
                dst[d + 1] = byte_clamp(p_g * t_g);
                dst[d + 2] = byte_clamp(p_b * t_b);
                dst[d + 3] = byte_clamp((1.0 - t_r.min(t_g).min(t_b)) * 255.0);
                shaded += 1;
            }
        }
    })?;
    Ok(shaded)
}

#[derive(Clone, Copy)]
pub(super) struct StencilViews<'a> {
    pub ex_a: &'a [usize],
    pub ex_b: &'a [usize],
    pub ex_f: &'a [f32],
    pub wx_a: &'a [usize],
    pub wx_b: &'a [usize],
    pub wx_f: &'a [f32],
    pub fe_a: &'a [usize],
    pub fe_b: &'a [usize],
    pub fe_f: &'a [f32],
    pub fw_a: &'a [usize],
    pub fw_b: &'a [usize],
    pub fw_f: &'a [f32],
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub(super) fn wet_block_step(
    wet: &[f32],
    wet_scratch: &mut [f32],
    sx: StencilViews<'_>,
    m_c: &mut Vec<u32>,
    m_n: &mut usize,
    y: usize,
    w: usize,
    x0: usize,
    bsx: usize,
    bex: usize,
    y_idx: [usize; 8],
    y_f: [f32; 4],
    bl: f32,
    fg: f32,
    ev: f32,
) -> Result<bool, FastKernelError> {
    let d_r = y * w;
    let [ny_a, ny_b, sy_a, sy_b, fn_a, fn_b, fs_a, fs_b] = y_idx;
    let [ny_f, sy_f, fn_f, fs_f] = y_f;
    let w_min = W_MIN as f32;
    let w_c = WET_CEILING as f32;
    let mut b_w = false;
    let mut x = bsx;
    let y_pack = (y as u32) << 16;

    // Slice rows once per block so LLVM sees contiguous bounds.
    let wet_r = &wet[d_r..d_r + w];
    let wsc_r = &mut wet_scratch[d_r..d_r + w];
    let ny_ar = &wet[ny_a..ny_a + w];
    let ny_br = &wet[ny_b..ny_b + w];
    let sy_ar = &wet[sy_a..sy_a + w];
    let sy_br = &wet[sy_b..sy_b + w];
    let fn_ar = &wet[fn_a..fn_a + w];
    let fn_br = &wet[fn_b..fn_b + w];
    let fs_ar = &wet[fs_a..fs_a + w];
    let fs_br = &wet[fs_b..fs_b + w];

    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        #[cfg(target_arch = "wasm32")]
        use core::arch::wasm32::*;
        #[cfg(target_arch = "wasm64")]
        use core::arch::wasm64::*;

        let zero_v = f32x4_splat(0.0);
        let qtr_v = f32x4_splat(0.25);
        let bl_v = f32x4_splat(bl);
        let fg_v = f32x4_splat(fg);
        let ev_v = f32x4_splat(ev);
        let wc_v = f32x4_splat(w_c);
        let wmin_v = f32x4_splat(w_min);
        let nyf_v = f32x4_splat(ny_f);
        let syf_v = f32x4_splat(sy_f);
        let fnf_v = f32x4_splat(fn_f);
        let fsf_v = f32x4_splat(fs_f);

        while x + 4 <= bex {
            let r = x - x0;
            let ctr = f32x4(wet_r[x], wet_r[x + 1], wet_r[x + 2], wet_r[x + 3]);

            let ea0 = f32x4(wet_r[sx.ex_a[r]], wet_r[sx.ex_a[r + 1]], wet_r[sx.ex_a[r + 2]], wet_r[sx.ex_a[r + 3]]);
            let ea1 = f32x4(wet_r[sx.ex_b[r]], wet_r[sx.ex_b[r + 1]], wet_r[sx.ex_b[r + 2]], wet_r[sx.ex_b[r + 3]]);
            let e = f32x4_add(ea0, f32x4_mul(f32x4_sub(ea1, ea0), f32x4(sx.ex_f[r], sx.ex_f[r + 1], sx.ex_f[r + 2], sx.ex_f[r + 3])));

            let wa0 = f32x4(wet_r[sx.wx_a[r]], wet_r[sx.wx_a[r + 1]], wet_r[sx.wx_a[r + 2]], wet_r[sx.wx_a[r + 3]]);
            let wa1 = f32x4(wet_r[sx.wx_b[r]], wet_r[sx.wx_b[r + 1]], wet_r[sx.wx_b[r + 2]], wet_r[sx.wx_b[r + 3]]);
            let we = f32x4_add(wa0, f32x4_mul(f32x4_sub(wa1, wa0), f32x4(sx.wx_f[r], sx.wx_f[r + 1], sx.wx_f[r + 2], sx.wx_f[r + 3])));

            let fea0 = f32x4(wet_r[sx.fe_a[r]], wet_r[sx.fe_a[r + 1]], wet_r[sx.fe_a[r + 2]], wet_r[sx.fe_a[r + 3]]);
            let fea1 = f32x4(wet_r[sx.fe_b[r]], wet_r[sx.fe_b[r + 1]], wet_r[sx.fe_b[r + 2]], wet_r[sx.fe_b[r + 3]]);
            let fe = f32x4_add(fea0, f32x4_mul(f32x4_sub(fea1, fea0), f32x4(sx.fe_f[r], sx.fe_f[r + 1], sx.fe_f[r + 2], sx.fe_f[r + 3])));

            let fwa0 = f32x4(wet_r[sx.fw_a[r]], wet_r[sx.fw_a[r + 1]], wet_r[sx.fw_a[r + 2]], wet_r[sx.fw_a[r + 3]]);
            let fwa1 = f32x4(wet_r[sx.fw_b[r]], wet_r[sx.fw_b[r + 1]], wet_r[sx.fw_b[r + 2]], wet_r[sx.fw_b[r + 3]]);
            let fw = f32x4_add(fwa0, f32x4_mul(f32x4_sub(fwa1, fwa0), f32x4(sx.fw_f[r], sx.fw_f[r + 1], sx.fw_f[r + 2], sx.fw_f[r + 3])));

            let n0 = f32x4(ny_ar[x], ny_ar[x + 1], ny_ar[x + 2], ny_ar[x + 3]);
            let n = f32x4_add(n0, f32x4_mul(f32x4_sub(f32x4(ny_br[x], ny_br[x + 1], ny_br[x + 2], ny_br[x + 3]), n0), nyf_v));
            let s0 = f32x4(sy_ar[x], sy_ar[x + 1], sy_ar[x + 2], sy_ar[x + 3]);
            let so = f32x4_add(s0, f32x4_mul(f32x4_sub(f32x4(sy_br[x], sy_br[x + 1], sy_br[x + 2], sy_br[x + 3]), s0), syf_v));
            let fn0 = f32x4(fn_ar[x], fn_ar[x + 1], fn_ar[x + 2], fn_ar[x + 3]);
            let fn_v = f32x4_add(fn0, f32x4_mul(f32x4_sub(f32x4(fn_br[x], fn_br[x + 1], fn_br[x + 2], fn_br[x + 3]), fn0), fnf_v));
            let fs0 = f32x4(fs_ar[x], fs_ar[x + 1], fs_ar[x + 2], fs_ar[x + 3]);
            let fs_v = f32x4_add(fs0, f32x4_mul(f32x4_sub(f32x4(fs_br[x], fs_br[x + 1], fs_br[x + 2], fs_br[x + 3]), fs0), fsf_v));

            let fr = f32x4_max(f32x4_max(fe, fw), f32x4_max(fn_v, fs_v));
            let avg = f32x4_mul(qtr_v, f32x4_add(f32x4_add(e, we), f32x4_add(n, so)));
            let adv = f32x4_mul(f32x4_max(zero_v, f32x4_sub(fr, ctr)), fg_v);
            let raw = f32x4_mul(f32x4_add(f32x4_add(ctr, f32x4_mul(f32x4_sub(avg, ctr), bl_v)), adv), ev_v);
            let nw = f32x4_min(f32x4_max(raw, zero_v), wc_v);

            wsc_r[x] = f32x4_extract_lane::<0>(nw);
            wsc_r[x + 1] = f32x4_extract_lane::<1>(nw);
            wsc_r[x + 2] = f32x4_extract_lane::<2>(nw);
            wsc_r[x + 3] = f32x4_extract_lane::<3>(nw);

            if i32x4_bitmask(f32x4_gt(nw, zero_v)) != 0 {
                b_w = true;
                let mob_mask = i32x4_bitmask(f32x4_gt(nw, wmin_v));
                if mob_mask != 0 {
                    if *m_n + 4 <= m_c.len() {
                        let base_x = y_pack | (x as u32);
                        let mut cur = *m_n;
                        if (mob_mask & 1) != 0 { m_c[cur] = base_x; cur += 1; }
                        if (mob_mask & 2) != 0 { m_c[cur] = base_x + 1; cur += 1; }
                        if (mob_mask & 4) != 0 { m_c[cur] = base_x + 2; cur += 1; }
                        if (mob_mask & 8) != 0 { m_c[cur] = base_x + 3; cur += 1; }
                        *m_n = cur;
                    } else {
                        for lane in 0..4usize {
                            if (mob_mask & (1 << lane)) != 0 {
                                push_idx(m_c, m_n, y_pack | ((x + lane) as u32))?;
                            }
                        }
                    }
                }
            }
            x += 4;
        }
    }

    while x < bex {
        let r = x - x0;
        let ctr = wet_r[x];
        let e0 = wet_r[sx.ex_a[r]];
        let e = e0 + (wet_r[sx.ex_b[r]] - e0) * sx.ex_f[r];
        let w0 = wet_r[sx.wx_a[r]];
        let we = w0 + (wet_r[sx.wx_b[r]] - w0) * sx.wx_f[r];
        let fe0 = wet_r[sx.fe_a[r]];
        let fe = fe0 + (wet_r[sx.fe_b[r]] - fe0) * sx.fe_f[r];
        let fw0 = wet_r[sx.fw_a[r]];
        let fw = fw0 + (wet_r[sx.fw_b[r]] - fw0) * sx.fw_f[r];
        let n0 = ny_ar[x];
        let n = n0 + (ny_br[x] - n0) * ny_f;
        let s0 = sy_ar[x];
        let so = s0 + (sy_br[x] - s0) * sy_f;
        let fn0 = fn_ar[x];
        let fn_v = fn0 + (fn_br[x] - fn0) * fn_f;
        let fs0 = fs_ar[x];
        let fs_v = fs0 + (fs_br[x] - fs0) * fs_f;
        let fr = fe.max(fw).max(fn_v.max(fs_v));
        let front = if fr > ctr { (fr - ctr) * fg } else { 0.0 };
        let mut nw = (ctr + (0.25 * (e + we + n + so) - ctr) * bl + front) * ev;
        if nw <= 0.0 {
            nw = 0.0;
        } else {
            if nw > w_c {
                nw = w_c;
            }
            b_w = true;
            if nw > w_min {
                push_idx(m_c, m_n, y_pack | (x as u32))?;
            }
        }
        wsc_r[x] = nw;
        x += 1;
    }
    Ok(b_w)
}

#[inline(never)]
fn grow_and_push(buf: &mut Vec<u32>, len: &mut usize, val: u32) -> Result<(), FastKernelError> {
    buf.try_reserve(1)
        .map_err(|_| FastKernelError::InvalidDimensions)?;
    buf.push(val);
    *len += 1;
    Ok(())
}

#[inline(always)]
fn push_idx(buf: &mut Vec<u32>, len: &mut usize, val: u32) -> Result<(), FastKernelError> {
    if *len < buf.len() {
        buf[*len] = val;
        *len += 1;
        Ok(())
    } else {
        grow_and_push(buf, len, val)
    }
}

/// Bilinear single-channel sample directly in pixel coordinates (no redundant `/w * w` roundtrip).
#[inline(always)]
fn sample_ch_px(
    d: &[f32],
    w: usize,
    mw_f: f32,
    mh_f: f32,
    mw: usize,
    mh: usize,
    px_raw: f32,
    py_raw: f32,
    ch: usize,
) -> f32 {
    let px = px_raw.clamp(0.0, mw_f);
    let py = py_raw.clamp(0.0, mh_f);
    let x0 = px as usize;
    let y0 = py as usize;
    let x1 = if x0 < mw { x0 + 1 } else { mw };
    let y1 = if y0 < mh { y0 + 1 } else { mh };
    let fx = px - x0 as f32;
    let fy = py - y0 as f32;
    let r0 = y0 * w;
    let r1 = y1 * w;
    let a = d[(r0 + x0) * 4 + ch];
    let b = d[(r0 + x1) * 4 + ch];
    let c = d[(r1 + x0) * 4 + ch];
    let e = d[(r1 + x1) * 4 + ch];
    (a + (b - a) * fx) * (1.0 - fy) + (c + (e - c) * fx) * fy
}

#[allow(clippy::too_many_arguments)]
pub(super) fn transport_pigment(
    wet: &[f32],
    pig: &[f32],
    p_sc: &mut [f32],
    m_c: &[u32],
    a_c: &mut Vec<u32>,
    w: usize,
    mw: usize,
    mh: usize,
    cap_c: f64,
    sep: f64,
    dt: f64,
    tp_g: f64,
    shifts: [f64; 3],
) -> Result<usize, FastKernelError> {
    let [c0, g_sh, b_sh] = shifts;
    let (mw_f, mh_f) = (mw as f32, mh as f32);
    let mut a_n = 0usize;
    for &packed in m_c {
        let y = (packed >> 16) as usize;
        let x = (packed & 0xFFFF) as usize;
        let rb = y * w;
        let c = rb + x;
        let t = clamp_f64((f64::from(wet[c]) - W_MIN) * IW, 0.0, 1.0);
        let mb = t * t * (3.0 - 2.0 * t);
        if mb < 0.001 {
            continue;
        }
        let gx_w = 0.5 * (f64::from(wet[rb + x.saturating_add(1).min(mw)]) - f64::from(wet[rb + x.saturating_sub(1)]));
        let gy_w = 0.5 * (f64::from(wet[y.saturating_add(1).min(mh) * w + x]) - f64::from(wet[y.saturating_sub(1) * w + x]));
        let gx = gx_w + 1e-6;
        let gy = gy_w + 1e-6;
        let sx = gx_w * 4.0 + 1e-5;
        let sy = gy_w * 4.0 + 1e-5;
        let (g_h, s_h) = sqrt_pair_f64(gx * gx + gy * gy, sx * sx + sy * sy);
        let i_g = 1.0 / g_h.max(1e-8);
        let i_s = 1.0 / s_h.max(1e-8);
        let cp = cap_c * mb;
        // Compute in pixel-center space: clamp((x+0.5)+d, 0.5, w-0.5) - 0.5 == clamp(x+d, 0, mw)
        let ox = (x as f64 + gx * i_g * cp).clamp(-0.5, mw as f64 + 0.5);
        let oy = (y as f64 + gy * i_g * cp).clamp(-0.5, mh as f64 + 0.5);
        let sh = sep * mb * dt * CHROMA_SHIFT_SCALE;
        let sx_px = sx * i_s * sh;
        let sy_px = sy * i_s * sh;
        let tb = clamp_f64(mb * dt * tp_g, 0.0, PIGMENT_TRANSPORT_CEILING) as f32;
        let b = c * 4;
        let (q0, q1, q2, q3) = (pig[b], pig[b + 1], pig[b + 2], pig[b + 3]);
        p_sc[b] = q0 + (sample_ch_px(pig, w, mw_f, mh_f, mw, mh, (ox - sx_px * c0) as f32, (oy - sy_px * c0) as f32, 0) - q0) * tb;
        p_sc[b + 1] = q1 + (sample_ch_px(pig, w, mw_f, mh_f, mw, mh, (ox - sx_px * g_sh) as f32, (oy - sy_px * g_sh) as f32, 1) - q1) * tb;
        p_sc[b + 2] = q2 + (sample_ch_px(pig, w, mw_f, mh_f, mw, mh, (ox + sx_px * b_sh) as f32, (oy + sy_px * b_sh) as f32, 2) - q2) * tb;
        p_sc[b + 3] = q3 + (sample_ch_px(pig, w, mw_f, mh_f, mw, mh, ox as f32, oy as f32, 3) - q3) * tb;
        push_idx(a_c, &mut a_n, b as u32)?;
    }
    Ok(a_n)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn diffuse_pigment(
    wet: &[f32],
    pig: &[f32],
    p_sc: &mut [f32],
    m_c: &[u32],
    w: usize,
    mw: usize,
    mh: usize,
    df_s: f64,
    rates: [f32; 4],
) {
    let p_c = PIGMENT_CHANNEL_CEILING as f32;
    let (w_min, iw, df_f, d_ceil) = (W_MIN as f32, IW as f32, df_s as f32, PIGMENT_DIFFUSION_CEILING as f32);
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        #[cfg(target_arch = "wasm32")]
        use core::arch::wasm32::*;
        #[cfg(target_arch = "wasm64")]
        use core::arch::wasm64::*;

        let rates_v = f32x4(rates[0], rates[1], rates[2], rates[3]);
        let pc_v = f32x4_splat(p_c);
        let qtr_v = f32x4_splat(0.25);
        for &packed in m_c {
            let y = (packed >> 16) as usize;
            let x = (packed & 0xFFFF) as usize;
            let rb = y * w;
            let c = rb + x;
            let t = ((wet[c] - w_min) * iw).clamp(0.0, 1.0);
            let d = (df_f * t * t * (3.0 - 2.0 * t)).min(d_ceil);
            let b = c * 4;
            let we = (rb + x.saturating_sub(1)) * 4;
            let ea = (rb + x.saturating_add(1).min(mw)) * 4;
            let so = (y.saturating_sub(1) * w + x) * 4;
            let no = (y.saturating_add(1).min(mh) * w + x) * 4;
            let kv = f32x4(pig[b], pig[b + 1], pig[b + 2], pig[b + 3]);
            let wev = f32x4(pig[we], pig[we + 1], pig[we + 2], pig[we + 3]);
            let eav = f32x4(pig[ea], pig[ea + 1], pig[ea + 2], pig[ea + 3]);
            let sov = f32x4(pig[so], pig[so + 1], pig[so + 2], pig[so + 3]);
            let nov = f32x4(pig[no], pig[no + 1], pig[no + 2], pig[no + 3]);
            let avg = f32x4_mul(qtr_v, f32x4_add(f32x4_add(wev, eav), f32x4_add(sov, nov)));
            let rv = f32x4_min(pc_v, f32x4_mul(f32x4_splat(d), rates_v));
            let out = f32x4_add(kv, f32x4_mul(f32x4_sub(avg, kv), rv));
            p_sc[b] = f32x4_extract_lane::<0>(out);
            p_sc[b + 1] = f32x4_extract_lane::<1>(out);
            p_sc[b + 2] = f32x4_extract_lane::<2>(out);
            p_sc[b + 3] = f32x4_extract_lane::<3>(out);
        }
        return;
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    for &packed in m_c {
        let y = (packed >> 16) as usize;
        let x = (packed & 0xFFFF) as usize;
        let rb = y * w;
        let c = rb + x;
        let t = ((wet[c] - w_min) * iw).clamp(0.0, 1.0);
        let d = (df_f * t * t * (3.0 - 2.0 * t)).min(d_ceil);
        let b = c * 4;
        let we = (rb + x.saturating_sub(1)) * 4;
        let ea = (rb + x.saturating_add(1).min(mw)) * 4;
        let so = (y.saturating_sub(1) * w + x) * 4;
        let no = (y.saturating_add(1).min(mh) * w + x) * 4;
        for ch in 0..4 {
            let k = pig[b + ch];
            let avg = 0.25 * (pig[we + ch] + pig[ea + ch] + pig[so + ch] + pig[no + ch]);
            p_sc[b + ch] = k + (avg - k) * (d * rates[ch]).min(p_c);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::inkwash_fluid_kernel::{InkwashStepParams, INKWASH_MAX_DIMENSION};

    #[test]
    fn exp_f64_matches_std_across_range() {
        for x in [-700.0, -50.0, -12.0, -1.5, -0.01, 0.0, 0.01, 1.5, 12.0, 50.0, 700.0] {
            let got = exp_f64(x);
            let want = f64::exp(x);
            let rel = if want == 0.0 { got.abs() } else { (got - want).abs() / want };
            assert!(rel < 1e-13, "x={x}: got={got}, want={want}, rel={rel}");
        }
    }

    #[test]
    fn handles_zero_single_pixel_and_boundary_clamp() {
        assert!(InkwashFluidSession::try_new(0, 8).is_err());
        assert!(InkwashFluidSession::try_new(INKWASH_MAX_DIMENSION + 1, 8).is_err());
        let mut s = InkwashFluidSession::try_new(1, 1).expect("1x1 session");
        assert_eq!(s.deposit_stamp(0.5, 0.5, 2.0, 0.8, 0.4, 0.2, 0.9), 1);
        let stepped = s.step_zero_velocity(2, InkwashStepParams {
            dt: 1.0 / 60.0, bleed: 0.5, dry_rate: 0.3, chromatic_separation: 0.5,
            capillary_creep: 0.34, fixing: false, transport: true, region: None,
        }).expect("step");
        assert_eq!(stepped, 2);
        let mut rgba = [0u8; 4];
        let shaded = s.read_dirty_rgba(0, 0, 1, 1, InkwashDisplayParams {
            paper: [0.965, 0.956, 0.932], strength: 1.9, sheen: [0.16, 0.15, 0.11], lo: 0.02, hi: 0.6,
        }, &mut rgba).expect("rgba");
        assert_eq!(shaded, 1);
        assert!(rgba[3] > 0);
    }

    #[test]
    fn evaporation_chroma_and_lut_behave_accurately() {
        let mut s = InkwashFluidSession::try_new(64, 48).expect("session");
        s.deposit_stamp(32.0, 24.0, 8.0, 1.0, 0.8, 0.6, 0.8);
        let initial_peak = s.wet[24 * 64 + 32];
        let initial_total: f32 = s.wet.iter().sum();
        s.step_zero_velocity(6, InkwashStepParams {
            dt: 1.0 / 60.0, bleed: 0.56, dry_rate: 0.8, chromatic_separation: 1.0,
            capillary_creep: 0.34, fixing: false, transport: true, region: None,
        }).expect("step");
        assert!(s.wet[24 * 64 + 32] < initial_peak);
        let mut cell = [0f32; 7];
        assert!(s.read_cell(32, 24, &mut cell));
        assert!(cell[1] != cell[3]);
        s.step_zero_velocity(6, InkwashStepParams {
            dt: 1.0 / 60.0, bleed: 0.2, dry_rate: 1.0, chromatic_separation: 0.0,
            capillary_creep: 0.0, fixing: true, transport: false, region: None,
        }).expect("fix-evap");
        assert!(s.wet.iter().sum::<f32>() < initial_total * 0.8);
        s.fix();
        assert_eq!(s.wet.iter().copied().sum::<f32>(), 0.0);
        assert!(s.read_cell(32, 24, &mut cell));
        assert_eq!(cell[1], 0.0);
        assert!(cell[4] > 0.0);
    }

    #[test]
    fn resize_preserves_shifted_contents_including_negative_offset() {
        let mut s = InkwashFluidSession::try_new(8, 8).expect("session");
        s.deposit_stamp(4.5, 4.5, 1.0, 0.5, 0.25, 0.1, 0.9);
        let mut before = [0f32; 7];
        assert!(s.read_cell(4, 4, &mut before));
        s.resize(12, 12, -2, -1).expect("resize");
        let mut after = [0f32; 7];
        assert!(s.read_cell(2, 3, &mut after));
        assert!((before[0] - after[0]).abs() < 1e-6);
        assert!((before[1] - after[1]).abs() < 1e-6);
    }
}
