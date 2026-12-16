use super::*;
/// 8. XPBD 의상·헤어 거리 제약 다중 반복 제자리 솔버 FFI 진입점.
///
/// # Safety
/// - `positions_ptr`는 `vertex_count * 3`개 `f32`(4바이트 정렬)의 쓰기 가능 메모리여야 한다.
/// - `inv_mass_ptr`는 `vertex_count`개 `f32`, `edges_ptr`는 `edge_count * 2`개 `u32`,
///   `rest_lengths_ptr`는 `edge_count`개 `f32`, `lambdas_ptr`는 `edge_count`개 `f32`의
///   유효 메모리여야 하며 쓰기 버퍼(`positions_ptr`, `lambdas_ptr`)는 다른 버퍼와 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn toonstudio_xpbd_cloth_distance_step(
    positions_ptr: *mut f32,
    inv_mass_ptr: *const f32,
    edges_ptr: *const u32,
    rest_lengths_ptr: *const f32,
    lambdas_ptr: *mut f32,
    vertex_count: u32,
    edge_count: u32,
    iterations: u32,
    compliance: f32,
    dt: f32,
) -> i32 {
    if positions_ptr.is_null() || inv_mass_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(positions_ptr as usize).is_multiple_of(mem::align_of::<f32>())
        || !(inv_mass_ptr as usize).is_multiple_of(mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let v_count = vertex_count as usize;
    let e_count = edge_count as usize;
    if v_count == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let Some(pos_len) = v_count.checked_mul(3) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(pos_bytes) = pos_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(mass_bytes) = v_count.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(edge_idx_len) = e_count.checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(edge_bytes) = edge_idx_len.checked_mul(mem::size_of::<u32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rest_bytes) = e_count.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };

    if !ffi_range_valid(positions_ptr as usize, pos_bytes)
        || !ffi_range_valid(inv_mass_ptr as usize, mass_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        positions_ptr as usize,
        pos_bytes,
        inv_mass_ptr as usize,
        mass_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    if e_count > 0 {
        if edges_ptr.is_null()
            || rest_lengths_ptr.is_null()
            || lambdas_ptr.is_null()
            || !(edges_ptr as usize).is_multiple_of(mem::align_of::<u32>())
            || !(rest_lengths_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            || !(lambdas_ptr as usize).is_multiple_of(mem::align_of::<f32>())
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !ffi_range_valid(edges_ptr as usize, edge_bytes)
            || !ffi_range_valid(rest_lengths_ptr as usize, rest_bytes)
            || !ffi_range_valid(lambdas_ptr as usize, rest_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            positions_ptr as usize,
            pos_bytes,
            edges_ptr as usize,
            edge_bytes,
        ) || ranges_overlap(
            positions_ptr as usize,
            pos_bytes,
            rest_lengths_ptr as usize,
            rest_bytes,
        ) || ranges_overlap(
            lambdas_ptr as usize,
            rest_bytes,
            positions_ptr as usize,
            pos_bytes,
        ) || ranges_overlap(
            lambdas_ptr as usize,
            rest_bytes,
            inv_mass_ptr as usize,
            mass_bytes,
        ) || ranges_overlap(
            lambdas_ptr as usize,
            rest_bytes,
            edges_ptr as usize,
            edge_bytes,
        ) || ranges_overlap(
            lambdas_ptr as usize,
            rest_bytes,
            rest_lengths_ptr as usize,
            rest_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let positions = unsafe { slice::from_raw_parts_mut(positions_ptr, pos_len) };
    let inv_mass = unsafe { slice::from_raw_parts(inv_mass_ptr, v_count) };
    let edges = if e_count == 0 {
        &[]
    } else {
        // SAFETY: `e_count > 0`일 때 `edges_ptr`의 null/정렬/경계/비중첩을 검증했다.
        unsafe { slice::from_raw_parts(edges_ptr, edge_idx_len) }
    };
    let rest_lengths = if e_count == 0 {
        &[]
    } else {
        // SAFETY: `e_count > 0`일 때 `rest_lengths_ptr`의 null/정렬/경계/비중첩을 검증했다.
        unsafe { slice::from_raw_parts(rest_lengths_ptr, e_count) }
    };
    let lambdas = if e_count == 0 {
        &mut []
    } else {
        // SAFETY: `e_count > 0`일 때 `lambdas_ptr`의 null/정렬/경계/전 버퍼 비중첩을 검증했다.
        unsafe { slice::from_raw_parts_mut(lambdas_ptr, e_count) }
    };

    match xpbd_cloth_distance_step(
        positions,
        inv_mass,
        edges,
        rest_lengths,
        lambdas,
        v_count,
        e_count,
        iterations as usize,
        compliance,
        dt,
    ) {
        Ok(solved) => count_to_i32(solved),
        Err(err) => map_kernel_error(err),
    }
}

/// 9. 2D 가변 점성 수채 모세관 확산·증발·커피링 역류 스텝 FFI 진입점.
///
/// # Safety
/// 모든 포인터는 4바이트 정렬된 유효 선형 메모리여야 하며, 출력 버퍼(`pigment_out_ptr`, `wetness_out_ptr`)는
/// 입력 버퍼 및 서로 간에 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn toonstudio_wet_paper_capillary_step(
    pigment_in_ptr: *const f32,
    wetness_in_ptr: *const f32,
    paper_grain_ptr: *const f32,
    pigment_out_ptr: *mut f32,
    wetness_out_ptr: *mut f32,
    width: u32,
    height: u32,
    diffusion_rate: f32,
    evaporation_rate: f32,
    backrun_strength: f32,
) -> i32 {
    if pigment_in_ptr.is_null()
        || wetness_in_ptr.is_null()
        || paper_grain_ptr.is_null()
        || pigment_out_ptr.is_null()
        || wetness_out_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let f32_align = mem::align_of::<f32>();
    if !(pigment_in_ptr as usize).is_multiple_of(f32_align)
        || !(wetness_in_ptr as usize).is_multiple_of(f32_align)
        || !(paper_grain_ptr as usize).is_multiple_of(f32_align)
        || !(pigment_out_ptr as usize).is_multiple_of(f32_align)
        || !(wetness_out_ptr as usize).is_multiple_of(f32_align)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let Some(rgba_floats) = pixels.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rgba_bytes) = rgba_floats.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(scalar_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };

    let p_in = pigment_in_ptr as usize;
    let w_in = wetness_in_ptr as usize;
    let grain = paper_grain_ptr as usize;
    let p_out = pigment_out_ptr as usize;
    let w_out = wetness_out_ptr as usize;

    if !ffi_range_valid(p_in, rgba_bytes)
        || !ffi_range_valid(w_in, scalar_bytes)
        || !ffi_range_valid(grain, scalar_bytes)
        || !ffi_range_valid(p_out, rgba_bytes)
        || !ffi_range_valid(w_out, scalar_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(p_out, rgba_bytes, p_in, rgba_bytes)
        || ranges_overlap(p_out, rgba_bytes, w_in, scalar_bytes)
        || ranges_overlap(p_out, rgba_bytes, grain, scalar_bytes)
        || ranges_overlap(p_out, rgba_bytes, w_out, scalar_bytes)
        || ranges_overlap(w_out, scalar_bytes, p_in, rgba_bytes)
        || ranges_overlap(w_out, scalar_bytes, w_in, scalar_bytes)
        || ranges_overlap(w_out, scalar_bytes, grain, scalar_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (pigment_in, wetness_in, paper_grain, pigment_out, wetness_out) = unsafe {
        (
            slice::from_raw_parts(pigment_in_ptr, rgba_floats),
            slice::from_raw_parts(wetness_in_ptr, pixels),
            slice::from_raw_parts(paper_grain_ptr, pixels),
            slice::from_raw_parts_mut(pigment_out_ptr, rgba_floats),
            slice::from_raw_parts_mut(wetness_out_ptr, pixels),
        )
    };

    match wet_paper_capillary_step(
        pigment_in,
        wetness_in,
        paper_grain,
        pigment_out,
        wetness_out,
        width as usize,
        height as usize,
        diffusion_rate,
        evaporation_rate,
        backrun_strength,
    ) {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}

/// 10. Photo-to-ToonStack 적응형 그림자 제거 및 선화 추출기 FFI 진입점.
///
/// # Safety
/// `src_rgba_ptr`, `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 유효 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_photo_sketch_extract_lines(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    radius: u32,
    sensitivity: f32,
    black_point: f32,
) -> i32 {
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rgba_bytes) = pixels.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !ffi_range_valid(src_rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(dst_rgba_ptr as usize, rgba_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        src_rgba_ptr as usize,
        rgba_bytes,
        dst_rgba_ptr as usize,
        rgba_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (src_rgba, dst_rgba) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_bytes),
            slice::from_raw_parts_mut(dst_rgba_ptr, rgba_bytes),
        )
    };

    match photo_sketch_extract_lines(
        src_rgba,
        dst_rgba,
        width as usize,
        height as usize,
        radius as usize,
        sensitivity,
        black_point,
    ) {
        Ok(ink_pixels) => count_to_i32(ink_pixels),
        Err(err) => map_kernel_error(err),
    }
}

/// 11. 실시간 펜-종이 마찰 Foley Biquad DSP 블록 FFI 진입점.
///
/// # Safety
/// - `out_ptr`는 `sample_count * channels`개 `f32`(4바이트 정렬)의 쓰기 가능 메모리여야 한다.
/// - `state_ptr`는 8개 `f32`(32바이트, 4바이트 정렬)의 쓰기 가능 비중첩 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn toonstudio_foley_biquad_friction_block(
    out_ptr: *mut f32,
    state_ptr: *mut f32,
    sample_count: u32,
    channels: u32,
    stroke_speed: f32,
    pressure: f32,
    tilt_rad: f32,
    substrate_roughness: f32,
    sample_rate: f32,
) -> i32 {
    if out_ptr.is_null() || state_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let f32_align = mem::align_of::<f32>();
    if !(out_ptr as usize).is_multiple_of(f32_align)
        || !(state_ptr as usize).is_multiple_of(f32_align)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let frames = sample_count as usize;
    let ch = channels as usize;
    if frames == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if frames > FOLEY_MAX_SAMPLES || (ch != 1 && ch != 2) {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Some(out_floats) = frames.checked_mul(ch) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_bytes) = out_floats.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let state_bytes = FOLEY_STATE_LEN * mem::size_of::<f32>();

    if !ffi_range_valid(out_ptr as usize, out_bytes)
        || !ffi_range_valid(state_ptr as usize, state_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(out_ptr as usize, out_bytes, state_ptr as usize, state_bytes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null/정렬/범위/비중첩을 위에서 검증했다.
    let (out, state) = unsafe {
        (
            slice::from_raw_parts_mut(out_ptr, out_floats),
            slice::from_raw_parts_mut(state_ptr, FOLEY_STATE_LEN),
        )
    };

    match foley_biquad_friction_block(
        out,
        state,
        frames,
        ch,
        stroke_speed,
        pressure,
        tilt_rad,
        substrate_roughness,
        sample_rate,
    ) {
        Ok(rendered) => count_to_i32(rendered),
        Err(err) => map_kernel_error(err),
    }
}
