use alloc::vec;
use alloc::vec::Vec;

use crate::physics_particle_ffi::{
    wasm_workflow_physics_particle_step_batch, PHYSICS_CONFIG_F64_LEN, PHYSICS_CONFIG_U32_LEN,
};
use crate::physics_particle_kernel::{
    deterministic_signed, deterministic_unit, exp_f64_no_std, hypot_f64_no_std, mix32,
    sample_flow_height, sample_flow_vector, simulate_physics_particle_batch, sin_cos_f64_no_std,
    spring_edge_count, spring_edge_endpoints, PhysicsExpressionConfig, PhysicsExpressionSource,
    PhysicsFlowField, PhysicsParticleConfig, PhysicsParticleMode, PhysicsSpringTopology,
    MAX_PHYSICS_PARTICLES, PHYSICS_FLAG_INIT_SPAWN_STATE, PHYSICS_FLAG_USE_FLOW_FIELD,
    PHYSICS_POINT_OUTPUT_F32_STRIDE, PHYSICS_STATE_LANE_COUNT,
};
use crate::{
    WorkflowKernelError, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER,
    FFI_ERR_NULL_OR_ALIAS,
};

fn base_config(mode: PhysicsParticleMode, count: u32, steps: u32) -> PhysicsParticleConfig {
    let const_one = PhysicsExpressionConfig {
        source: PhysicsExpressionSource::Constant,
        minimum: 1.0,
        maximum: 1.0,
        invert: false,
    };
    PhysicsParticleConfig {
        mode,
        seed: 0x1234_5678,
        particle_count: count,
        steps_per_spawn: steps,
        spawn_start: 0,
        spawn_count: 1,
        step_start: 0,
        step_count: steps,
        spring_topology: PhysicsSpringTopology::Radial,
        emit_connectors: true,
        init_spawn_state: true,
        fixed_time_step_seconds: 1.0 / 60.0,
        global_chaos: 12.0,
        local_chaos: 8.0,
        chaos_smoothing: 0.65,
        damping: 1.5,
        damping_jitter: 0.2,
        directional_force: 18.0,
        force_direction_radians: 0.4,
        base_radius: 4.0,
        base_alpha: 0.8,
        base_weight: 2.0,
        base_glow: 0.5,
        max_coordinate_magnitude: 1_000_000.0,
        radius_expr: PhysicsExpressionConfig {
            source: PhysicsExpressionSource::Pressure,
            minimum: 0.5,
            maximum: 1.5,
            invert: false,
        },
        alpha_expr: PhysicsExpressionConfig {
            source: PhysicsExpressionSource::Speed,
            minimum: 0.2,
            maximum: 1.0,
            invert: true,
        },
        weight_expr: PhysicsExpressionConfig {
            source: PhysicsExpressionSource::Tilt,
            minimum: 0.4,
            maximum: 1.2,
            invert: false,
        },
        glow_expr: const_one,
        force_expr: const_one,
        chaos_expr: const_one,
        orbital_velocity: 45.0,
        orbital_acceleration: -25.0,
        orbital_spin: 3.2,
        orbital_orbit_radius: 16.0,
        orbital_orbit_radius_jitter: 0.25,
        flow_velocity: 38.0,
        flow_position_jitter: 14.0,
        flow_height_gain: 120.0,
        flow_tangent_gain: 65.0,
        spring_initial_radius: 22.0,
        spring_stiffness: 140.0,
        spring_damping: 5.5,
        spring_rest_length: 14.0,
        spring_rest_length_jitter: 0.15,
        spring_connector_alpha: 0.6,
        spring_connector_weight: 1.25,
        spring_connector_glow: 0.3,
        init_global_chaos_x: 0.0,
        init_global_chaos_y: 0.0,
    }
}

fn config_to_ffi_arrays(
    cfg: &PhysicsParticleConfig,
    flow_field: Option<&PhysicsFlowField<'_>>,
) -> ([u32; PHYSICS_CONFIG_U32_LEN], [f64; PHYSICS_CONFIG_F64_LEN]) {
    let pack = |e: PhysicsExpressionConfig| (e.source as u32) | (u32::from(e.invert) << 8);
    let mut flags = 0u32;
    if cfg.init_spawn_state {
        flags |= PHYSICS_FLAG_INIT_SPAWN_STATE;
    }
    if flow_field.is_some() {
        flags |= PHYSICS_FLAG_USE_FLOW_FIELD;
    }
    let u = [
        cfg.mode as u32,
        cfg.seed,
        cfg.particle_count,
        cfg.steps_per_spawn,
        cfg.spawn_start,
        cfg.spawn_count,
        cfg.spring_topology as u32,
        u32::from(cfg.emit_connectors),
        flags,
        pack(cfg.radius_expr),
        pack(cfg.alpha_expr),
        pack(cfg.weight_expr),
        pack(cfg.glow_expr),
        pack(cfg.force_expr),
        pack(cfg.chaos_expr),
        flow_field.map_or(0, |f| f.width),
        flow_field.map_or(0, |f| f.height),
        cfg.step_start,
        cfg.step_count,
    ];
    let f = [
        cfg.fixed_time_step_seconds,
        cfg.global_chaos,
        cfg.local_chaos,
        cfg.chaos_smoothing,
        cfg.damping,
        cfg.damping_jitter,
        cfg.directional_force,
        cfg.force_direction_radians,
        cfg.base_radius,
        cfg.base_alpha,
        cfg.base_weight,
        cfg.base_glow,
        cfg.max_coordinate_magnitude,
        cfg.radius_expr.minimum,
        cfg.radius_expr.maximum,
        cfg.alpha_expr.minimum,
        cfg.alpha_expr.maximum,
        cfg.weight_expr.minimum,
        cfg.weight_expr.maximum,
        cfg.glow_expr.minimum,
        cfg.glow_expr.maximum,
        cfg.force_expr.minimum,
        cfg.force_expr.maximum,
        cfg.chaos_expr.minimum,
        cfg.chaos_expr.maximum,
        cfg.orbital_velocity,
        cfg.orbital_acceleration,
        cfg.orbital_spin,
        cfg.orbital_orbit_radius,
        cfg.orbital_orbit_radius_jitter,
        cfg.flow_velocity,
        cfg.flow_position_jitter,
        cfg.flow_height_gain,
        cfg.flow_tangent_gain,
        cfg.spring_initial_radius,
        cfg.spring_stiffness,
        cfg.spring_damping,
        cfg.spring_rest_length,
        cfg.spring_rest_length_jitter,
        cfg.spring_connector_alpha,
        cfg.spring_connector_weight,
        cfg.spring_connector_glow,
        flow_field.map_or(0.0, |fl| fl.origin_x),
        flow_field.map_or(0.0, |fl| fl.origin_y),
        flow_field.map_or(1.0, |fl| fl.cell_size),
        cfg.init_global_chaos_x,
        cfg.init_global_chaos_y,
    ];
    (u, f)
}

fn sample_station(emitter_x: f32, emitter_y: f32) -> [f32; 8] {
    [emitter_x, emitter_y, 0.8, 0.6, 0.72, 0.35, 0.25, -0.15]
}

#[test]
fn no_std_math_matches_std_within_tight_tolerance() {
    let mut max_exp_err = 0.0_f64;
    for i in -300..=300 {
        let x = (i as f64) * 0.1;
        let got = exp_f64_no_std(x);
        let expected = x.exp();
        let rel = (got - expected).abs() / expected.max(1e-300);
        if rel > max_exp_err {
            max_exp_err = rel;
        }
    }
    assert!(max_exp_err < 1e-14, "exp max rel err={max_exp_err}");
    assert_eq!(exp_f64_no_std(0.0), 1.0);
    assert_eq!(exp_f64_no_std(1000.0), f64::INFINITY);
    assert_eq!(exp_f64_no_std(-1000.0), 0.0);
    assert!(exp_f64_no_std(f64::NAN).is_nan());
    // 서브노멀 경계
    let sub = exp_f64_no_std(-740.0);
    assert!(sub > 0.0 && (sub - (-740.0_f64).exp()).abs() / (-740.0_f64).exp() < 1e-13);

    let mut max_trig_err = 0.0_f64;
    for i in -2000..=2000 {
        let x = (i as f64) * 0.073_123;
        let (gs, gc) = sin_cos_f64_no_std(x);
        let (es, ec) = x.sin_cos();
        max_trig_err = max_trig_err.max((gs - es).abs()).max((gc - ec).abs());
    }
    for k in -20..=20 {
        for eps in [-1e-10, 0.0, 1e-10] {
            let x = (k as f64) * core::f64::consts::FRAC_PI_2 + eps;
            let (gs, gc) = sin_cos_f64_no_std(x);
            let (es, ec) = x.sin_cos();
            max_trig_err = max_trig_err.max((gs - es).abs()).max((gc - ec).abs());
        }
    }
    assert!(max_trig_err < 1e-14, "sin_cos max abs err={max_trig_err}");
    let (ns, nc) = sin_cos_f64_no_std(f64::INFINITY);
    assert!(ns.is_nan() && nc.is_nan());

    assert_eq!(hypot_f64_no_std(3.0, 4.0), 5.0);
    assert_eq!(hypot_f64_no_std(0.0, 0.0), 0.0);
    assert_eq!(hypot_f64_no_std(f64::INFINITY, 1.0), f64::INFINITY);
    assert!(hypot_f64_no_std(f64::NAN, 1.0).is_nan());
    let big = hypot_f64_no_std(3e200, 4e200);
    assert!((big - 5e200).abs() / 5e200 < 1e-14);
}

#[test]
fn prng_and_edge_helpers_are_deterministic_and_bounded() {
    assert_eq!(mix32(0), mix32(0));
    assert_ne!(mix32(1), mix32(2));
    let u = deterministic_unit(42, 0, 1, 2, 3);
    assert!((0.0..1.0).contains(&u));
    let s = deterministic_signed(42, 0, 1, 2, 3);
    assert!((-1.0..1.0).contains(&s));
    assert_eq!(spring_edge_count(PhysicsSpringTopology::Radial, 1), 0);
    assert_eq!(spring_edge_count(PhysicsSpringTopology::Radial, 5), 4);
    assert_eq!(spring_edge_count(PhysicsSpringTopology::Chain, 5), 4);
    assert_eq!(spring_edge_count(PhysicsSpringTopology::Ring, 5), 5);
    assert_eq!(spring_edge_endpoints(PhysicsSpringTopology::Ring, 4, 3), (3, 0));
    assert_eq!(spring_edge_endpoints(PhysicsSpringTopology::Radial, 4, 2), (0, 3));
    assert_eq!(spring_edge_endpoints(PhysicsSpringTopology::Chain, 4, 2), (2, 3));
}

#[test]
fn orbital_mode_runs_deterministically_and_matches_incremental_stepping() {
    let mut cfg = base_config(PhysicsParticleMode::Orbital, 24, 16);
    cfg.spawn_count = 1;
    let stations = sample_station(100.0, 200.0);
    let total_pts = 24 * 16;
    let mut out_batch = vec![0.0_f32; total_pts * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    let mut state_batch = vec![0.0_f64; 24 * PHYSICS_STATE_LANE_COUNT];
    let (w_batch, gcx_b, gcy_b) = simulate_physics_particle_batch(
        &cfg,
        &stations,
        None,
        Some(&mut state_batch),
        &mut out_batch,
        None,
    )
    .expect("orbital batch ok");
    assert_eq!(w_batch, total_pts);

    // 동일 설정 재실행: 비트 단위 동일 결정론 검증
    let mut out_repeat = vec![0.0_f32; total_pts * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    let mut state_repeat = vec![0.0_f64; 24 * PHYSICS_STATE_LANE_COUNT];
    let (_, gcx_r, gcy_r) = simulate_physics_particle_batch(
        &cfg,
        &stations,
        None,
        Some(&mut state_repeat),
        &mut out_repeat,
        None,
    )
    .expect("orbital repeat ok");
    assert_eq!(gcx_b.to_bits(), gcx_r.to_bits());
    assert_eq!(gcy_b.to_bits(), gcy_r.to_bits());
    assert_eq!(out_batch.len(), out_repeat.len());
    for (a, b) in out_batch.iter().zip(out_repeat.iter()) {
        assert_eq!(a.to_bits(), b.to_bits());
    }

    // 1스텝씩 증분 실행 == 일괄 배치 비트 일치 검증
    let mut state_inc = vec![0.0_f64; 24 * PHYSICS_STATE_LANE_COUNT];
    let mut gcx_i = 0.0;
    let mut gcy_i = 0.0;
    let mut step_out = vec![0.0_f32; 24 * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    for step in 0..16u32 {
        cfg.init_spawn_state = step == 0;
        cfg.step_start = step;
        cfg.step_count = 1;
        cfg.init_global_chaos_x = gcx_i;
        cfg.init_global_chaos_y = gcy_i;
        let (w_i, next_x, next_y) = simulate_physics_particle_batch(
            &cfg,
            &stations,
            None,
            Some(&mut state_inc),
            &mut step_out,
            None,
        )
        .expect("incremental step ok");
        assert_eq!(w_i, 24);
        gcx_i = next_x;
        gcy_i = next_y;
        let start = (step as usize) * 24 * 2;
        for p in 0..(24 * 2) {
            assert_eq!(out_batch[start + p].to_bits(), step_out[p].to_bits());
        }
    }
    for (a, b) in state_batch.iter().zip(state_inc.iter()) {
        assert_eq!(a.to_bits(), b.to_bits());
    }
}

#[test]
fn flow_mode_handles_in_bounds_out_of_bounds_and_null_field() {
    let heights = vec![
        0.0f32, 1.0, 2.0, 3.0,
        0.5, 2.5, 4.0, 1.0,
        1.0, 3.0, 5.0, 2.0,
        0.0, 1.5, 2.5, 0.5,
    ];
    let field = PhysicsFlowField {
        width: 4,
        height: 4,
        origin_x: 10.0,
        origin_y: 20.0,
        cell_size: 16.0,
        heights: &heights,
    };
    // 경계 클램핑 및 NaN 전파 확인
    assert!((sample_flow_height(&field, -9999.0, -9999.0) - 0.0).abs() < 1e-12);
    assert!((sample_flow_height(&field, 9999.0, 9999.0) - 0.5).abs() < 1e-12);
    assert!(sample_flow_height(&field, f64::NAN, 0.0).is_nan());
    let (gx, gy, h) = sample_flow_vector(Some(&field), 26.0, 36.0);
    assert!(gx.is_finite() && gy.is_finite() && h.is_finite());
    assert_eq!(sample_flow_vector(None, 26.0, 36.0), (0.0, 0.0, 0.0));

    let cfg = base_config(PhysicsParticleMode::Flow, 16, 12);
    let stations = sample_station(1000.0, -500.0); // 의도적으로 필드 범위 밖
    let mut out_with_field = vec![0.0_f32; 16 * 12 * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    let mut out_no_field = vec![0.0_f32; 16 * 12 * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    let (w1, _, _) = simulate_physics_particle_batch(
        &cfg,
        &stations,
        Some(&field),
        None,
        &mut out_with_field,
        None,
    )
    .expect("flow oob field ok");
    let (w2, _, _) = simulate_physics_particle_batch(
        &cfg,
        &stations,
        None,
        None,
        &mut out_no_field,
        None,
    )
    .expect("flow null field ok");
    assert_eq!(w1, 16 * 12);
    assert_eq!(w2, 16 * 12);
    // alpha 감쇠 검증 (life = 1 - step / steps_per_spawn)
    let alpha_base = total_alpha_offset(16 * 12);
    assert!(out_with_field[alpha_base] > out_with_field[alpha_base + 11 * 16]);
    assert!(out_with_field.iter().all(|v| v.is_finite()));
    assert!(out_no_field.iter().all(|v| v.is_finite()));
}

fn total_alpha_offset(total_points: usize) -> usize {
    total_points * 3
}

#[test]
fn spring_net_supports_radial_chain_and_ring_with_anchoring_and_connectors() {
    let n = 10usize;
    let steps = 10usize;
    let stations = sample_station(50.0, 80.0);

    for topology in [
        PhysicsSpringTopology::Radial,
        PhysicsSpringTopology::Chain,
        PhysicsSpringTopology::Ring,
    ] {
        let mut cfg = base_config(PhysicsParticleMode::SpringNet, n as u32, steps as u32);
        cfg.spring_topology = topology;
        let edges = spring_edge_count(topology, n);
        let mut out_pts = vec![0.0_f32; n * steps * PHYSICS_POINT_OUTPUT_F32_STRIDE];
        let mut out_conn = vec![0.0_f32; steps * edges * 4];
        let mut state = vec![0.0_f64; n * PHYSICS_STATE_LANE_COUNT];

        let (written, _, _) = simulate_physics_particle_batch(
            &cfg,
            &stations,
            None,
            Some(&mut state),
            &mut out_pts,
            Some(&mut out_conn),
        )
        .expect("spring net ok");
        assert_eq!(written, n * steps);
        assert!(out_conn.iter().all(|v| v.is_finite()));

        if matches!(
            topology,
            PhysicsSpringTopology::Radial | PhysicsSpringTopology::Chain
        ) {
            // particle 0은 모든 스텝에서 emitter에 고정되고 속도는 0
            assert_eq!(state[0], 50.0);
            assert_eq!(state[n], 80.0);
            assert_eq!(state[2 * n], 0.0);
            assert_eq!(state[3 * n], 0.0);
            assert_eq!(out_pts[0], 50.0);
            assert_eq!(out_pts[1], 80.0);
        } else {
            // ring은 particle 0도 자유 이동
            assert!(state[0] != 50.0 || state[n] != 80.0);
        }

        // 마지막 스텝 커넥터 끝점 == 최종 상태 좌표(f32 캐스트) 일치 검증
        let last_base = (steps - 1) * edges * 4;
        for e in 0..edges {
            let (l, r) = spring_edge_endpoints(topology, n, e);
            assert_eq!(out_conn[last_base + e * 4], state[l] as f32);
            assert_eq!(out_conn[last_base + e * 4 + 1], state[n + l] as f32);
            assert_eq!(out_conn[last_base + e * 4 + 2], state[r] as f32);
            assert_eq!(out_conn[last_base + e * 4 + 3], state[n + r] as f32);
        }
    }
}

#[test]
fn degenerate_inputs_nan_inf_divergence_and_zero_counts_handled_safely() {
    let stations = sample_station(10.0, 10.0);
    let mut dummy_out = Vec::<f32>::new();

    // count = 0
    let zero_cfg = base_config(PhysicsParticleMode::Orbital, 0, 8);
    assert_eq!(
        simulate_physics_particle_batch(&zero_cfg, &[], None, None, &mut dummy_out, None),
        Ok((0, 0.0, 0.0))
    );

    // count > MAX_PHYSICS_PARTICLES
    let too_many = base_config(PhysicsParticleMode::Orbital, (MAX_PHYSICS_PARTICLES + 1) as u32, 4);
    assert_eq!(
        simulate_physics_particle_batch(&too_many, &stations, None, None, &mut dummy_out, None),
        Err(WorkflowKernelError::InvalidDimensions)
    );

    // NaN / Inf 파라미터 거부
    let mut nan_cfg = base_config(PhysicsParticleMode::Orbital, 4, 4);
    nan_cfg.global_chaos = f64::NAN;
    let mut out = vec![0.0_f32; 16 * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    assert_eq!(
        simulate_physics_particle_batch(&nan_cfg, &stations, None, None, &mut out, None),
        Err(WorkflowKernelError::InvalidParameter)
    );

    let mut inf_cfg = base_config(PhysicsParticleMode::Flow, 4, 4);
    inf_cfg.directional_force = f64::INFINITY;
    assert_eq!(
        simulate_physics_particle_batch(&inf_cfg, &stations, None, None, &mut out, None),
        Err(WorkflowKernelError::InvalidParameter)
    );

    // 좌표 발산 상한 초과 거부
    let mut div_cfg = base_config(PhysicsParticleMode::Orbital, 4, 4);
    div_cfg.max_coordinate_magnitude = 5.0;
    assert_eq!(
        simulate_physics_particle_batch(&div_cfg, &stations, None, None, &mut out, None),
        Err(WorkflowKernelError::InvalidParameter)
    );

    // 스테이션 NaN emitter 거부
    let nan_station = sample_station(f32::NAN, 0.0);
    let ok_cfg = base_config(PhysicsParticleMode::Orbital, 4, 4);
    assert_eq!(
        simulate_physics_particle_batch(&ok_cfg, &nan_station, None, None, &mut out, None),
        Err(WorkflowKernelError::InvalidParameter)
    );

    // flow field cell_size <= 0 거부
    let bad_field = PhysicsFlowField {
        width: 2,
        height: 2,
        origin_x: 0.0,
        origin_y: 0.0,
        cell_size: 0.0,
        heights: &[0.0; 4],
    };
    assert_eq!(
        simulate_physics_particle_batch(
            &ok_cfg,
            &stations,
            Some(&bad_field),
            None,
            &mut out,
            None,
        ),
        Err(WorkflowKernelError::InvalidParameter)
    );

    // 1x1 flow field + NaN height 전파 거부
    let nan_field = PhysicsFlowField {
        width: 1,
        height: 1,
        origin_x: 0.0,
        origin_y: 0.0,
        cell_size: 4.0,
        heights: &[f32::NAN],
    };
    let flow_cfg = base_config(PhysicsParticleMode::Flow, 4, 4);
    assert_eq!(
        simulate_physics_particle_batch(
            &flow_cfg,
            &stations,
            Some(&nan_field),
            None,
            &mut out,
            None,
        ),
        Err(WorkflowKernelError::InvalidParameter)
    );
}

#[test]
#[allow(unsafe_code)]
fn ffi_validates_null_alignment_aliasing_and_executes_batch() {
    let cfg = base_config(PhysicsParticleMode::SpringNet, 8, 6);
    let (mut u, f) = config_to_ffi_arrays(&cfg, None);
    let stations = sample_station(40.0, 60.0);
    let mut state = vec![0.0_f64; 8 * PHYSICS_STATE_LANE_COUNT];
    let mut out_pts = vec![0.0_f32; 8 * 6 * PHYSICS_POINT_OUTPUT_F32_STRIDE];
    let mut out_conn = vec![0.0_f32; 6 * 7 * 4];
    let mut g_chaos = [0.0_f64; 2];

    unsafe {
        // null config 거부
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                core::ptr::null(),
                f.as_ptr(),
                stations.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS
        );

        // 비중첩(aliasing) 위반 거부: out_pts == stations 캐스팅
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                u.as_ptr(),
                f.as_ptr(),
                out_pts.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS
        );

        // 잘못된 mode 거부
        u[0] = 9;
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                u.as_ptr(),
                f.as_ptr(),
                stations.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        u[0] = PhysicsParticleMode::SpringNet as u32;

        // 알 수 없는 flag 비트 거부
        u[8] |= 1 << 7;
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                u.as_ptr(),
                f.as_ptr(),
                stations.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        u[8] = PHYSICS_FLAG_INIT_SPAWN_STATE;

        // steps_per_spawn == 0 거부
        u[3] = 0;
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                u.as_ptr(),
                f.as_ptr(),
                stations.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_INVALID_DIMENSIONS
        );
        u[3] = 6;

        // 정상 실행 (커넥터 포함)
        let rc = wasm_workflow_physics_particle_step_batch(
            u.as_ptr(),
            f.as_ptr(),
            stations.as_ptr(),
            core::ptr::null(),
            state.as_mut_ptr(),
            out_pts.as_mut_ptr(),
            out_conn.as_mut_ptr(),
            g_chaos.as_mut_ptr(),
        );
        assert_eq!(rc, 8 * 6);
        assert!(g_chaos[0].is_finite() && g_chaos[1].is_finite());

        // 정렬 위반 포인터 거부
        let unaligned_u32 = (u.as_ptr() as *const u8).wrapping_add(1).cast::<u32>();
        assert_eq!(
            wasm_workflow_physics_particle_step_batch(
                unaligned_u32,
                f.as_ptr(),
                stations.as_ptr(),
                core::ptr::null(),
                state.as_mut_ptr(),
                out_pts.as_mut_ptr(),
                out_conn.as_mut_ptr(),
                g_chaos.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
    }
}
