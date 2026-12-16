use super::*;
/// Schroeder 알고리즘 리버브 설정.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SchroederReverbConfig {
    pub sample_rate: f32,
    pub room_size: f32,
    pub damping: f32,
    pub wet: f32,
    pub dry: f32,
}

impl Default for SchroederReverbConfig {
    fn default() -> Self {
        Self {
            sample_rate: 48_000.0,
            room_size: 0.65,
            damping: 0.35,
            wet: 0.30,
            dry: 0.85,
        }
    }
}

struct CombDelay {
    buf: Vec<f32>,
    idx: usize,
    store: f32,
}

impl CombDelay {
    fn new(len: usize) -> Self {
        Self {
            buf: vec![0.0; len.max(1)],
            idx: 0,
            store: 0.0,
        }
    }
    #[inline]
    fn tick(&mut self, input: f32, feedback: f32, damp1: f32, damp2: f32) -> f32 {
        let out = self.buf[self.idx];
        self.store = out * damp2 + self.store * damp1;
        self.buf[self.idx] = input + self.store * feedback;
        self.idx = (self.idx + 1) % self.buf.len();
        out
    }
}

struct AllpassDelay {
    buf: Vec<f32>,
    idx: usize,
}

impl AllpassDelay {
    fn new(len: usize) -> Self {
        Self {
            buf: vec![0.0; len.max(1)],
            idx: 0,
        }
    }
    #[inline]
    fn tick(&mut self, input: f32) -> f32 {
        let buf_out = self.buf[self.idx];
        self.buf[self.idx] = input + buf_out * 0.5;
        self.idx = (self.idx + 1) % self.buf.len();
        buf_out - input
    }
}

/// 4 병렬 댐핑 콤 필터 + 2 직렬 올패스 디퓨저 기반 Schroeder 스테레오 리버브를 렌더링한다.
pub fn process_schroeder_reverb_stereo(
    in_left: &[f32],
    in_right: &[f32],
    out_left: &mut [f32],
    out_right: &mut [f32],
    cfg: &SchroederReverbConfig,
) -> Result<usize, DrawingCoreError> {
    check_range(
        cfg.sample_rate,
        MIN_AUDIO_SAMPLE_RATE,
        MAX_AUDIO_SAMPLE_RATE,
        "sample_rate",
    )?;
    let n = in_left.len();
    if in_right.len() != n || out_left.len() != n || out_right.len() != n {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: in_right.len().min(out_left.len()).min(out_right.len()),
        });
    }
    check_range(cfg.room_size, 0.0, 1.0, "room_size")?;
    check_range(cfg.damping, 0.0, 1.0, "damping")?;
    check_range(cfg.wet, 0.0, 2.0, "wet")?;
    check_range(cfg.dry, 0.0, 2.0, "dry")?;

    let scale = f64::from(cfg.sample_rate) / 44_100.0;
    let sc =
        |base: usize, extra: usize| (((base + extra) as f64) * scale).round().max(1.0) as usize;
    let mut combs_l = [
        CombDelay::new(sc(1116, 0)),
        CombDelay::new(sc(1188, 0)),
        CombDelay::new(sc(1277, 0)),
        CombDelay::new(sc(1356, 0)),
    ];
    let mut combs_r = [
        CombDelay::new(sc(1116, 23)),
        CombDelay::new(sc(1188, 23)),
        CombDelay::new(sc(1277, 23)),
        CombDelay::new(sc(1356, 23)),
    ];
    let mut ap_l = [AllpassDelay::new(sc(225, 0)), AllpassDelay::new(sc(556, 0))];
    let mut ap_r = [
        AllpassDelay::new(sc(225, 23)),
        AllpassDelay::new(sc(556, 23)),
    ];

    let feedback = 0.70 + cfg.room_size * 0.28;
    let damp1 = cfg.damping * 0.65;
    let damp2 = 1.0 - damp1;

    for i in 0..n {
        let il = clean_sample(in_left[i]);
        let ir = clean_sample(in_right[i]);
        let feed = (il + ir) * 0.125;
        let mut acc_l = 0.0_f32;
        let mut acc_r = 0.0_f32;
        for c in &mut combs_l {
            acc_l += c.tick(feed, feedback, damp1, damp2);
        }
        for c in &mut combs_r {
            acc_r += c.tick(feed, feedback, damp1, damp2);
        }
        for a in &mut ap_l {
            acc_l = a.tick(acc_l);
        }
        for a in &mut ap_r {
            acc_r = a.tick(acc_r);
        }
        out_left[i] = il * cfg.dry + acc_l * cfg.wet;
        out_right[i] = ir * cfg.dry + acc_r * cfg.wet;
    }
    Ok(n)
}
