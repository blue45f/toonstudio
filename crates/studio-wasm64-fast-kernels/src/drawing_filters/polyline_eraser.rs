use super::*;
/// 1. 2단 AABB 컬링 벡터 교차점 지우개 솔버.
#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn polyline_intersect_erase_spans_f32(
    pts_xy: &[f32],
    stroke_meta: &[u32],
    stroke_count: u32,
    eraser_xy: &[f32],
    half_widths: Option<&[f32]>,
    params: &[f32; POLYLINE_ERASE_PARAM_LEN],
    mut out_spans: Option<&mut [f32]>,
    mut out_ix: Option<&mut [f32]>,
    mut out_stats: Option<&mut [u32]>,
) -> Result<usize, FastKernelError> {
    let sc = stroke_count as usize;
    if stroke_meta.len() < sc.saturating_mul(POLYLINE_STROKE_META_STRIDE)
        || (pts_xy.len() & 1) != 0
        || (eraser_xy.len() & 1) != 0
    {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if params.iter().any(|v| !v.is_finite()) {
        return Err(FastKernelError::InvalidParameter);
    }
    let total_pts = pts_xy.len() / 2;
    if let Some(hw) = half_widths {
        if hw.len() < total_pts {
            return Err(FastKernelError::BufferLengthMismatch);
        }
    }
    let (radius, ix_eps, merge_eps, min_rem) = (
        params[0].max(0.0),
        params[1].max(1e-9),
        params[2].max(1e-6),
        params[3].max(0.0),
    );
    let (mode, hit_policy) = (params[4] as u32, params[5] as u32);
    if mode > 2 || hit_policy > 1 {
        return Err(FastKernelError::InvalidParameter);
    }

    let (e_cnt, mut eraser_aabb) = (eraser_xy.len() / 2, [0.0_f32; 4]);
    if e_cnt > 0 {
        eraser_aabb = [
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ];
        for i in 0..e_cnt {
            let (ex, ey) = (eraser_xy[i * 2], eraser_xy[i * 2 + 1]);
            eraser_aabb[0] = eraser_aabb[0].min(ex);
            eraser_aabb[1] = eraser_aabb[1].min(ey);
            eraser_aabb[2] = eraser_aabb[2].max(ex);
            eraser_aabb[3] = eraser_aabb[3].max(ey);
        }
    }

    let (mut st_f32, mut st_u32, mut segs_flat, mut any_refer) = (
        vec![0.0_f32; sc * STROKE_F32_STRIDE],
        vec![0u32; sc * STROKE_U32_STRIDE],
        Vec::<f32>::new(),
        false,
    );
    for s in 0..sc {
        let base = s * POLYLINE_STROKE_META_STRIDE;
        let (off, cnt, mut flags) = (
            stroke_meta[base] as usize,
            stroke_meta[base + 1] as usize,
            stroke_meta[base + 2],
        );
        if off.saturating_add(cnt) > total_pts {
            return Err(FastKernelError::OutOfBoundsSeed);
        }
        let closed = (flags & POLYLINE_FLAG_CLOSED) != 0 && cnt >= 3;
        if !closed {
            flags &= !POLYLINE_FLAG_CLOSED;
        }
        if (flags & POLYLINE_FLAG_REFER_OTHER) != 0 {
            any_refer = true;
        }
        let (mut aabb, mut max_hw) = ([0.0_f32; 4], 0.0_f32);
        if cnt > 0 {
            aabb = [
                f32::INFINITY,
                f32::INFINITY,
                f32::NEG_INFINITY,
                f32::NEG_INFINITY,
            ];
            for i in 0..cnt {
                let pi = off + i;
                let (px, py) = (pts_xy[pi * 2], pts_xy[pi * 2 + 1]);
                aabb[0] = aabb[0].min(px);
                aabb[1] = aabb[1].min(py);
                aabb[2] = aabb[2].max(px);
                aabb[3] = aabb[3].max(py);
                if let Some(hw) = half_widths {
                    max_hw = max_hw.max(hw[pi].max(0.0));
                }
            }
        }
        let (seg_off, mut cur) = (segs_flat.len() / SEG_STRIDE, 0.0_f32);
        if cnt >= 2 {
            let seg_n = if closed { cnt } else { cnt - 1 };
            for i in 0..seg_n {
                let (i0, i1) = (off + i, off + ((i + 1) % cnt));
                let (x0, y0, x1, y1) = (
                    pts_xy[i0 * 2],
                    pts_xy[i0 * 2 + 1],
                    pts_xy[i1 * 2],
                    pts_xy[i1 * 2 + 1],
                );
                let len = hypot_f32(x1 - x0, y1 - y0);
                if len <= 1e-6 {
                    continue;
                }
                let (hw0, hw1) = (
                    half_widths.map_or(0.0, |h| h[i0].max(0.0)),
                    half_widths.map_or(0.0, |h| h[i1].max(0.0)),
                );
                for v in [x0, y0, x1, y1, hw0, hw1, len, cur, cur + len] {
                    segs_flat.push(v);
                }
                cur += len;
            }
        }
        let (fb, ub) = (s * STROKE_F32_STRIDE, s * STROKE_U32_STRIDE);
        st_f32[fb..fb + 6].copy_from_slice(&[aabb[0], aabb[1], aabb[2], aabb[3], max_hw, cur]);
        st_u32[ub..ub + 3].copy_from_slice(&[
            seg_off as u32,
            (segs_flat.len() / SEG_STRIDE - seg_off) as u32,
            flags,
        ]);
    }

    let (mut cut_strokes, mut cut_arcs, mut ix_flat) =
        (Vec::<u32>::new(), Vec::<f32>::new(), Vec::<f32>::new());
    let (mut st_tested, mut st_culled, mut sg_tested, mut sg_culled) = (0u32, 0u32, 0u32, 0u32);
    if mode == 0 && e_cnt > 0 {
        for si in 0..sc {
            let ub = si * STROKE_U32_STRIDE;
            let flags = st_u32[ub + 2];
            if (flags & POLYLINE_FLAG_SELF_INTERSECT) == 0 {
                continue;
            }
            let (soff, sn, closed) = (
                st_u32[ub] as usize,
                st_u32[ub + 1] as usize,
                (flags & POLYLINE_FLAG_CLOSED) != 0,
            );
            for i in 0..sn {
                for j in (i + 2)..sn {
                    if closed && sn >= 3 && i == 0 && j == sn - 1 {
                        continue;
                    }
                    test_seg_pair(
                        &segs_flat,
                        si,
                        soff,
                        i,
                        si,
                        soff,
                        j,
                        ix_eps,
                        &mut sg_tested,
                        &mut sg_culled,
                        &mut cut_strokes,
                        &mut cut_arcs,
                        &mut ix_flat,
                    );
                }
            }
        }
        if any_refer {
            for a_i in 0..sc {
                let (uba, fba) = (a_i * STROKE_U32_STRIDE, a_i * STROKE_F32_STRIDE);
                let aabb_a = [
                    st_f32[fba],
                    st_f32[fba + 1],
                    st_f32[fba + 2],
                    st_f32[fba + 3],
                ];
                let (off_a, cnt_a, ref_a) = (
                    st_u32[uba] as usize,
                    st_u32[uba + 1] as usize,
                    (st_u32[uba + 2] & POLYLINE_FLAG_REFER_OTHER) != 0,
                );
                for b_i in (a_i + 1)..sc {
                    let (ubb, fbb) = (b_i * STROKE_U32_STRIDE, b_i * STROKE_F32_STRIDE);
                    if !ref_a && (st_u32[ubb + 2] & POLYLINE_FLAG_REFER_OTHER) == 0 {
                        continue;
                    }
                    if !aabb_overlaps(
                        aabb_a,
                        [
                            st_f32[fbb],
                            st_f32[fbb + 1],
                            st_f32[fbb + 2],
                            st_f32[fbb + 3],
                        ],
                        ix_eps,
                    ) {
                        st_culled += 1;
                        continue;
                    }
                    st_tested += 1;
                    let (off_b, cnt_b) = (st_u32[ubb] as usize, st_u32[ubb + 1] as usize);
                    for i in 0..cnt_a {
                        for j in 0..cnt_b {
                            test_seg_pair(
                                &segs_flat,
                                a_i,
                                off_a,
                                i,
                                b_i,
                                off_b,
                                j,
                                ix_eps,
                                &mut sg_tested,
                                &mut sg_culled,
                                &mut cut_strokes,
                                &mut cut_arcs,
                                &mut ix_flat,
                            );
                        }
                    }
                }
            }
        }
    }

    let (mut kept_flat, mut erased_cnt) = (Vec::<f32>::with_capacity(sc * 4), 0u32);
    let (mut tmp_cuts, mut tmp_spans, mut tmp_flags) =
        (Vec::<f32>::new(), Vec::<f32>::new(), Vec::<u32>::new());
    for si in 0..sc {
        let (ub, fb) = (si * STROKE_U32_STRIDE, si * STROKE_F32_STRIDE);
        let (soff, scnt, flags) = (st_u32[ub] as usize, st_u32[ub + 1] as usize, st_u32[ub + 2]);
        let closed = (flags & POLYLINE_FLAG_CLOSED) != 0;
        let aabb = [st_f32[fb], st_f32[fb + 1], st_f32[fb + 2], st_f32[fb + 3]];
        let (max_hw, total, whole_flag) = (
            st_f32[fb + 4],
            st_f32[fb + 5],
            if closed { 3.0 } else { 2.0 },
        );
        if e_cnt == 0
            || (flags & POLYLINE_FLAG_TARGET) == 0
            || !aabb_overlaps(aabb, eraser_aabb, radius + max_hw + 1e-4)
        {
            push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
            continue;
        }
        if mode == 1 {
            if (eval_span_eraser(
                &segs_flat, soff, scnt, closed, total, 0.0, total, eraser_xy, radius,
            ) & 1)
                != 0
            {
                erased_cnt += 1;
            } else {
                push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
            }
            continue;
        }
        if mode == 2 {
            tmp_cuts.clear();
            for sidx in 0..scnt {
                let s = &segs_flat[(soff + sidx) * SEG_STRIDE..(soff + sidx + 1) * SEG_STRIDE];
                let (eff_r, dx, dy) = (radius + (s[4] + s[5]) * 0.5, s[2] - s[0], s[3] - s[1]);
                let lsq = dx * dx + dy * dy;
                if lsq <= 1e-12 {
                    continue;
                }
                for e in 0..e_cnt {
                    let (fx, fy) = (s[0] - eraser_xy[e * 2], s[1] - eraser_xy[e * 2 + 1]);
                    let b = 2.0 * (fx * dx + fy * dy);
                    let disc = b * b - 4.0 * lsq * (fx * fx + fy * fy - eff_r * eff_r);
                    if disc < 0.0 {
                        continue;
                    }
                    let sd = sqrt_f32(disc);
                    let (t0, t1) = (
                        ((-b - sd) / (2.0 * lsq)).clamp(0.0, 1.0),
                        ((-b + sd) / (2.0 * lsq)).clamp(0.0, 1.0),
                    );
                    if t1 > t0 + 1e-6 {
                        tmp_cuts.push(s[7] + t0 * s[6]);
                        tmp_cuts.push(s[7] + t1 * s[6]);
                    }
                }
            }
            if tmp_cuts.is_empty() {
                push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
                continue;
            }
            sort_f32_stride(&mut tmp_cuts, 2);
            tmp_spans.clear();
            let (mut cur, mut u_s, mut u_e) = (0.0_f32, tmp_cuts[0], tmp_cuts[1]);
            for i in 1..(tmp_cuts.len() / 2) {
                let (ns, ne) = (tmp_cuts[i * 2], tmp_cuts[i * 2 + 1]);
                if ns <= u_e + 1e-6 {
                    if ne > u_e {
                        u_e = ne;
                    }
                } else {
                    if u_s > cur + 1e-6 {
                        tmp_spans.push(cur);
                        tmp_spans.push(u_s);
                    }
                    if u_e > cur {
                        cur = u_e;
                    }
                    u_s = ns;
                    u_e = ne;
                }
            }
            if u_s > cur + 1e-6 {
                tmp_spans.push(cur);
                tmp_spans.push(u_s);
            }
            if u_e > cur {
                cur = u_e;
            }
            if cur < total - 1e-6 {
                tmp_spans.push(cur);
                tmp_spans.push(total);
            }
            if tmp_spans.len() == 2 && tmp_spans[0] <= 1e-6 && tmp_spans[1] >= total - 1e-6 {
                push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
            } else {
                erased_cnt += 1;
                for k in 0..(tmp_spans.len() / 2) {
                    let (sa, ea) = (tmp_spans[k * 2], tmp_spans[k * 2 + 1]);
                    if ea - sa >= min_rem {
                        push_span4(&mut kept_flat, si as f32, sa, ea, 0.0);
                    }
                }
            }
            continue;
        }

        tmp_cuts.clear();
        for ci in 0..cut_strokes.len() {
            if cut_strokes[ci] != si as u32 {
                continue;
            }
            let v0 = cut_arcs[ci];
            if !v0.is_finite() || total <= 0.0 {
                continue;
            }
            if closed {
                let mut v = rem_euclid_f32(v0, total);
                if total - v <= merge_eps {
                    v = 0.0;
                }
                tmp_cuts.push(v);
            } else if v0 > merge_eps && v0 < total - merge_eps {
                tmp_cuts.push(v0);
            }
        }
        sort_f32_stride(&mut tmp_cuts, 1);
        let mut w_idx = 0usize;
        for r_idx in 0..tmp_cuts.len() {
            let v = tmp_cuts[r_idx];
            if w_idx == 0 || v - tmp_cuts[w_idx - 1] > merge_eps {
                tmp_cuts[w_idx] = v;
                w_idx += 1;
            }
        }
        tmp_cuts.truncate(w_idx);
        if closed
            && tmp_cuts.len() >= 2
            && (total - tmp_cuts[tmp_cuts.len() - 1] + tmp_cuts[0]) <= merge_eps
        {
            tmp_cuts.pop();
        }

        tmp_spans.clear();
        if total > 0.0 {
            if !closed {
                let mut prev = 0.0_f32;
                for &c in &tmp_cuts {
                    if c - prev > 1e-6 {
                        tmp_spans.push(prev);
                        tmp_spans.push(c);
                    }
                    prev = c;
                }
                if total - prev > 1e-6 {
                    tmp_spans.push(prev);
                    tmp_spans.push(total);
                }
            } else if tmp_cuts.len() < 2 {
                tmp_spans.push(0.0);
                tmp_spans.push(total);
            } else {
                for i in 0..(tmp_cuts.len() - 1) {
                    tmp_spans.push(tmp_cuts[i]);
                    tmp_spans.push(tmp_cuts[i + 1]);
                }
                tmp_spans.push(tmp_cuts[tmp_cuts.len() - 1]);
                tmp_spans.push(tmp_cuts[0] + total);
            }
        }
        let (sp_cnt, mut any_t, mut any_i) = (tmp_spans.len() / 2, false, false);
        tmp_flags.clear();
        for i in 0..sp_cnt {
            let hf = eval_span_eraser(
                &segs_flat,
                soff,
                scnt,
                closed,
                total,
                tmp_spans[i * 2],
                tmp_spans[i * 2 + 1],
                eraser_xy,
                radius,
            );
            if (hf & 1) != 0 {
                any_t = true;
            }
            if (hf & 3) == 3 {
                any_i = true;
            }
            tmp_flags.push(hf);
        }
        if !any_t {
            push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
            continue;
        }
        let (pref_int, mut del_cnt, mut first_del) = (hit_policy == 0 && any_i, 0u32, 0usize);
        for (i, flag) in tmp_flags[..sp_cnt].iter_mut().enumerate() {
            let del = (*flag & 1) != 0 && (!pref_int || (*flag & 2) != 0);
            *flag = u32::from(del);
            if del {
                if del_cnt == 0 {
                    first_del = i;
                }
                del_cnt += 1;
            }
        }
        erased_cnt += del_cnt;
        if del_cnt as usize == sp_cnt {
            continue;
        }
        let (mut active, mut as0, mut alen) = (false, 0.0_f32, 0.0_f32);
        for step in 0..sp_cnt {
            let idx = if closed {
                (first_del + 1 + step) % sp_cnt
            } else {
                step
            };
            let (s_a, e_a) = (tmp_spans[idx * 2], tmp_spans[idx * 2 + 1]);
            if tmp_flags[idx] == 0 {
                if !active {
                    as0 = if closed {
                        rem_euclid_f32(s_a, total)
                    } else {
                        s_a
                    };
                    alen = e_a - s_a;
                    active = true;
                } else {
                    alen += e_a - s_a;
                }
            } else if active {
                if alen >= min_rem {
                    push_span4(
                        &mut kept_flat,
                        si as f32,
                        as0,
                        as0 + alen,
                        if closed && as0 + alen > total + 1e-6 {
                            1.0
                        } else {
                            0.0
                        },
                    );
                }
                active = false;
            }
        }
        if active && alen >= min_rem {
            push_span4(
                &mut kept_flat,
                si as f32,
                as0,
                as0 + alen,
                if closed && as0 + alen > total + 1e-6 {
                    1.0
                } else {
                    0.0
                },
            );
        }
    }

    let (kept_cnt, ix_cnt, mut trunc) = (
        kept_flat.len() / POLYLINE_OUT_SPAN_STRIDE,
        ix_flat.len() / POLYLINE_OUT_IX_STRIDE,
        0u32,
    );
    if let Some(ref mut sb) = out_spans {
        if sb.len() < kept_flat.len() {
            return Err(FastKernelError::BufferLengthMismatch);
        }
        sb[..kept_flat.len()].copy_from_slice(&kept_flat);
    }
    if let Some(ref mut ib) = out_ix {
        let wn = ix_cnt.min(ib.len() / POLYLINE_OUT_IX_STRIDE);
        if wn < ix_cnt {
            trunc |= 1;
        }
        ib[..wn * POLYLINE_OUT_IX_STRIDE].copy_from_slice(&ix_flat[..wn * POLYLINE_OUT_IX_STRIDE]);
    }
    if let Some(ref mut st) = out_stats {
        if st.len() >= POLYLINE_OUT_STATS_LEN {
            st[..POLYLINE_OUT_STATS_LEN].copy_from_slice(&[
                kept_cnt as u32,
                erased_cnt,
                ix_cnt as u32,
                st_tested,
                st_culled,
                sg_tested,
                sg_culled,
                trunc,
            ]);
        }
    }
    Ok(kept_cnt)
}
