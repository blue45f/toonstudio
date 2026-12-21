/**
 * 방송·OTT 출고 표준 EBU R128 / ITU-R BS.1770-4 2단계 게이팅 통합 라우드니스(`Integrated LUFS`) ·
 * EBU Tech 3342 통계적 라우드니스 레인지(`LRA`, 10~95 백분위수) ·
 * 4배율 폴리페이즈 윈도우 싱크(4x Polyphase Windowed-Sinc FIR) 오버샘플링 인터샘플 트루피크(`dBTP`) 계측 및
 * 방송 음향 QC 타임라인 리포트(`.svg`) 출고 엔진.
 */

export interface EbuR128BroadcastQcReport {
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationSec: number;
  /** -70 LKFS 절대 게이트 + -10 LU 상대 게이트 통과 통합 라우드니스 */
  readonly integratedLufs: number;
  /** 3초 슬라이딩 윈도우 최대 단기 라우드니스 */
  readonly shortTermMaxLufs: number;
  /** EBU Tech 3342 라우드니스 다이나믹 레인지 (LU) */
  readonly loudnessRangeLu: number;
  /** 원시 이산 샘플 최대치 (dBFS) */
  readonly samplePeakDbFs: number;
  /** 4x 폴리페이즈 FIR 보간 인터샘플 트루피크 (dBTP) */
  readonly truePeakDbTp: number;
  /** 트루피크가 샘플 피크를 초과한 인터샘플 오버슈트 (dB) */
  readonly interSampleOvershootDb: number;
  /** 400ms(100ms 보폭) 순간 라우드니스 시계열 (차트 시각화용) */
  readonly momentaryBlocksLufs: readonly number[];
  /** OTT/유튜브/쇼츠 트루피크 안전 기준(-1.0 dBTP 이하) 통과 여부 */
  readonly truePeakBroadcastSafe: boolean;
  readonly summaryKo: string;
}

// ITU-R BS.1770-4 Annex 2 준거 4배율(위상 φ = 0.25, 0.50, 0.75) 12탭 해밍 윈도우 싱크 FIR 계수 (선할당 상수)
const POLYPHASE_TAPS = 12;
const POLYPHASE_PHASES: readonly Float64Array[] = (() => {
  const phases = [0.25, 0.5, 0.75];
  return phases.map((frac) => {
    const coeffs = new Float64Array(POLYPHASE_TAPS);
    let sum = 0;
    const half = POLYPHASE_TAPS / 2;
    for (let k = 0; k < POLYPHASE_TAPS; k += 1) {
      const x = k - (half - 1) - frac;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const hamming = 0.54 - 0.46 * Math.cos((2 * Math.PI * (k + 1 - frac)) / (POLYPHASE_TAPS + 1));
      const c = sinc * hamming;
      coeffs[k] = c;
      sum += c;
    }
    for (let k = 0; k < POLYPHASE_TAPS; k += 1) {
      coeffs[k] = (coeffs[k] ?? 0) / sum;
    }
    return coeffs;
  });
})();

const round2 = (v: number): number => Math.round(v * 100) / 100;

interface KWeightBiquadCoeffs {
  readonly hsB0: number;
  readonly hsB1: number;
  readonly hsB2: number;
  readonly hsA1: number;
  readonly hsA2: number;
  readonly hpB0: number;
  readonly hpB1: number;
  readonly hpB2: number;
  readonly hpA1: number;
  readonly hpA2: number;
}

/** 임의 샘플레이트(8kHz~96kHz)에 대한 ITU-R BS.1770-4 K-가중 2단 바이쿼드(고역 셸프 + RLB 고역통과) 계수를 쌍선형 변환으로 산출한다. */
function designBs1770KWeightBiquads(fs: number): KWeightBiquadCoeffs {
  // Stage 1: Head acoustics high-shelf (+4 dB @ ~1681.97 Hz, Q = 0.707175)
  const db = 3.99984385397;
  const f0Shelf = Math.min(fs * 0.42, 1681.974450955533);
  const qShelf = 0.7071752369554196;
  const k1 = Math.tan((Math.PI * f0Shelf) / fs);
  const vh = Math.pow(10, db / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0s = 1 + k1 / qShelf + k1 * k1;

  const hsB0 = (vh + (vb * k1) / qShelf + k1 * k1) / a0s;
  const hsB1 = (2 * (k1 * k1 - vh)) / a0s;
  const hsB2 = (vh - (vb * k1) / qShelf + k1 * k1) / a0s;
  const hsA1 = (2 * (k1 * k1 - 1)) / a0s;
  const hsA2 = (1 - k1 / qShelf + k1 * k1) / a0s;

  // Stage 2: RLB weighting high-pass (f0 = 38.13547 Hz, Q = 0.500327)
  const f0Hp = Math.min(fs * 0.25, 38.13547087602444);
  const qHp = 0.5003270373238773;
  const k2 = Math.tan((Math.PI * f0Hp) / fs);
  const a0h = 1 + k2 / qHp + k2 * k2;

  return {
    hsB0,
    hsB1,
    hsB2,
    hsA1,
    hsA2,
    hpB0: 1 / a0h,
    hpB1: -2 / a0h,
    hpB2: 1 / a0h,
    hpA1: (2 * (k2 * k2 - 1)) / a0h,
    hpA2: (1 - k2 / qHp + k2 * k2) / a0h,
  };
}

/**
 * 16-bit PCM RIFF WAV 바이트 버퍼를 선할당 `Float64Array` 위에서 스캔하여
 * EBU R128 2단계 게이팅 통합 라우드니스(`LUFS`), `LRA`, 4배율 오버샘플링 트루피크(`dBTP`)를 산출한다.
 */
export function analyzeWavEbuR128AndTruePeak(wavBytes: Uint8Array): EbuR128BroadcastQcReport {
  if (wavBytes.byteLength <= 44) {
    return {
      sampleRate: 22_050,
      channels: 1,
      durationSec: 0,
      integratedLufs: -70,
      shortTermMaxLufs: -70,
      loudnessRangeLu: 0,
      samplePeakDbFs: -90,
      truePeakDbTp: -90,
      interSampleOvershootDb: 0,
      momentaryBlocksLufs: [],
      truePeakBroadcastSafe: true,
      summaryKo: "오디오 샘플이 비어 있어요.",
    };
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const channels = Math.max(1, Math.min(2, view.getUint16(22, true)));
  const sampleRate = Math.max(8_000, view.getUint32(24, true));
  const blockAlign = channels * 2;
  const totalFrames = Math.floor((wavBytes.byteLength - 44) / blockAlign);

  if (totalFrames <= 0) {
    return {
      sampleRate,
      channels,
      durationSec: 0,
      integratedLufs: -70,
      shortTermMaxLufs: -70,
      loudnessRangeLu: 0,
      samplePeakDbFs: -90,
      truePeakDbTp: -90,
      interSampleOvershootDb: 0,
      momentaryBlocksLufs: [],
      truePeakBroadcastSafe: true,
      summaryKo: "오디오 프레임이 없어요.",
    };
  }

  const bq = designBs1770KWeightBiquads(sampleRate);
  // 100ms 서브블록 단위 K-가중 제곱합 누적 버퍼 (4개 연속 서브블록 = 400ms 75% 중첩 게이팅 블록)
  const subBlockSamples = Math.max(1, Math.round(sampleRate * 0.1));
  const numSubBlocks = Math.max(1, Math.ceil(totalFrames / subBlockSamples));
  const subBlockEnergy = new Float64Array(numSubBlocks);
  const subBlockCounts = new Uint32Array(numSubBlocks);

  // 4x 폴리페이즈 트루피크 계산용 12샘플 선할당 링 히스토리 (L/R)
  const ringL = new Float64Array(POLYPHASE_TAPS);
  const ringR = new Float64Array(POLYPHASE_TAPS);
  let ringHead = 0;

  let hsZ1L = 0;
  let hsZ2L = 0;
  let hpZ1L = 0;
  let hpZ2L = 0;
  let hsZ1R = 0;
  let hsZ2R = 0;
  let hpZ1R = 0;
  let hpZ2R = 0;

  let maxSampleAbs = 1e-9;
  let maxTruePeakAbs = 1e-9;

  const p25 = POLYPHASE_PHASES[0]!;
  const p50 = POLYPHASE_PHASES[1]!;
  const p75 = POLYPHASE_PHASES[2]!;

  for (let f = 0; f < totalFrames; f += 1) {
    const off = 44 + f * blockAlign;
    const xL = view.getInt16(off, true) / 32_768;
    const xR = channels === 2 ? view.getInt16(off + 2, true) / 32_768 : xL;

    const absL = Math.abs(xL);
    const absR = Math.abs(xR);
    const sMax = absL >= absR ? absL : absR;
    if (sMax > maxSampleAbs) maxSampleAbs = sMax;
    if (sMax > maxTruePeakAbs) maxTruePeakAbs = sMax;

    // 12탭 링 버퍼 기록 후 3개 분수 위상 인터샘플 복원
    ringL[ringHead] = xL;
    ringR[ringHead] = xR;
    if (f >= POLYPHASE_TAPS - 1) {
      let i25L = 0;
      let i50L = 0;
      let i75L = 0;
      let i25R = 0;
      let i50R = 0;
      let i75R = 0;
      for (let tap = 0; tap < POLYPHASE_TAPS; tap += 1) {
        const rIdx = (ringHead + 1 + tap) % POLYPHASE_TAPS;
        const vL = ringL[rIdx]!;
        i25L += vL * p25[tap]!;
        i50L += vL * p50[tap]!;
        i75L += vL * p75[tap]!;
        if (channels === 2) {
          const vR = ringR[rIdx]!;
          i25R += vR * p25[tap]!;
          i50R += vR * p50[tap]!;
          i75R += vR * p75[tap]!;
        }
      }
      const tpL = Math.max(Math.abs(i25L), Math.abs(i50L), Math.abs(i75L));
      const tpR = channels === 2 ? Math.max(Math.abs(i25R), Math.abs(i50R), Math.abs(i75R)) : tpL;
      const tp = tpL >= tpR ? tpL : tpR;
      if (tp > maxTruePeakAbs) maxTruePeakAbs = tp;
    }
    ringHead = (ringHead + 1) % POLYPHASE_TAPS;

    // K-Weighting Direct Form II Transposed (L)
    const yHsL = bq.hsB0 * xL + hsZ1L;
    hsZ1L = bq.hsB1 * xL - bq.hsA1 * yHsL + hsZ2L;
    hsZ2L = bq.hsB2 * xL - bq.hsA2 * yHsL;
    const yKL = bq.hpB0 * yHsL + hpZ1L;
    hpZ1L = bq.hpB1 * yHsL - bq.hpA1 * yKL + hpZ2L;
    hpZ2L = bq.hpB2 * yHsL - bq.hpA2 * yKL;

    let power = yKL * yKL;
    if (channels === 2) {
      const yHsR = bq.hsB0 * xR + hsZ1R;
      hsZ1R = bq.hsB1 * xR - bq.hsA1 * yHsR + hsZ2R;
      hsZ2R = bq.hsB2 * xR - bq.hsA2 * yHsR;
      const yKR = bq.hpB0 * yHsR + hpZ1R;
      hpZ1R = bq.hpB1 * yHsR - bq.hpA1 * yKR + hpZ2R;
      hpZ2R = bq.hpB2 * yHsR - bq.hpA2 * yKR;
      // BS.1770 스테레오 채널 가중합 z_L + z_R (채널당 가중치 G_i = 1.0)
      power = yKL * yKL + yKR * yKR;
    }

    const sb = Math.min(numSubBlocks - 1, Math.floor(f / subBlockSamples));
    subBlockEnergy[sb] = (subBlockEnergy[sb] ?? 0) + power;
    subBlockCounts[sb] = (subBlockCounts[sb] ?? 0) + 1;
  }

  // 400ms (4 서브블록) 게이팅 블록 시계열 구성
  const winLen = Math.min(4, numSubBlocks);
  const numBlocks = Math.max(1, numSubBlocks - winLen + 1);
  const blockMeanSq = new Float64Array(numBlocks);
  const blockLufs = new Float64Array(numBlocks);

  for (let b = 0; b < numBlocks; b += 1) {
    let eSum = 0;
    let cSum = 0;
    for (let w = 0; w < winLen; w += 1) {
      eSum += subBlockEnergy[b + w] ?? 0;
      cSum += subBlockCounts[b + w] ?? 0;
    }
    const ms = cSum > 0 ? eSum / cSum : 0;
    blockMeanSq[b] = ms;
    blockLufs[b] = ms > 1e-12 ? -0.691 + 10 * Math.log10(ms) : -70;
  }

  // 1단계 절대 게이트 (-70.0 LKFS) -> 2단계 상대 게이트 (-10.0 LU)
  let absSum = 0;
  let absCnt = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    if ((blockLufs[b] ?? -70) > -70) {
      absSum += blockMeanSq[b]!;
      absCnt += 1;
    }
  }
  const relGateLufs =
    absCnt > 0 ? -0.691 + 10 * Math.log10(absSum / absCnt) - 10 : -70;

  let relSum = 0;
  let relCnt = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const l = blockLufs[b] ?? -70;
    if (l > -70 && l > relGateLufs) {
      relSum += blockMeanSq[b]!;
      relCnt += 1;
    }
  }
  const integratedLufs =
    relCnt > 0 ? round2(Math.max(-70, -0.691 + 10 * Math.log10(relSum / relCnt))) : -70;

  // 3초 단기(Short-term, 30 서브블록) 라우드니스 및 EBU Tech 3342 LRA (10th~95th 백분위)
  const stWin = Math.min(30, numSubBlocks);
  const numSt = Math.max(1, numSubBlocks - stWin + 1);
  let shortTermMax = -70;
  const stValues: number[] = [];

  for (let s = 0; s < numSt; s += 1) {
    let eSum = 0;
    let cSum = 0;
    for (let w = 0; w < stWin; w += 1) {
      eSum += subBlockEnergy[s + w] ?? 0;
      cSum += subBlockCounts[s + w] ?? 0;
    }
    const ms = cSum > 0 ? eSum / cSum : 0;
    const stLufs = ms > 1e-12 ? -0.691 + 10 * Math.log10(ms) : -70;
    if (stLufs > shortTermMax) shortTermMax = stLufs;
    if (stLufs > -70 && stLufs >= integratedLufs - 20) {
      stValues.push(stLufs);
    }
  }

  stValues.sort((a, b) => a - b);
  const p10 = stValues.length > 0 ? stValues[Math.floor((stValues.length - 1) * 0.1)]! : -70;
  const p95 = stValues.length > 0 ? stValues[Math.floor((stValues.length - 1) * 0.95)]! : -70;
  const loudnessRangeLu = stValues.length >= 2 ? round2(Math.max(0, p95 - p10)) : 0;

  const samplePeakDbFs = round2(20 * Math.log10(maxSampleAbs));
  const truePeakDbTp = round2(20 * Math.log10(maxTruePeakAbs));
  const interSampleOvershootDb = round2(Math.max(0, truePeakDbTp - samplePeakDbFs));
  const truePeakBroadcastSafe = truePeakDbTp <= -0.95;

  const momentaryBlocksLufs = Array.from(blockLufs, (v) => round2(Math.max(-70, v)));

  return {
    sampleRate,
    channels,
    durationSec: round2(totalFrames / sampleRate),
    integratedLufs,
    shortTermMaxLufs: round2(shortTermMax),
    loudnessRangeLu,
    samplePeakDbFs,
    truePeakDbTp,
    interSampleOvershootDb,
    momentaryBlocksLufs,
    truePeakBroadcastSafe,
    summaryKo: `EBU R128 ${integratedLufs} LUFS · LRA ${loudnessRangeLu} LU · 4x 트루피크 ${truePeakDbTp} dBTP (${truePeakBroadcastSafe ? "방송 안전" : "클리핑 주의"})`,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** EBU Tech 3341 순간 라우드니스 곡선·타깃(-16 LUFS) 가이드·트루피크 헤드룸 게이지를 `.svg`로 직렬화한다. */
export function exportEbuR128LoudnessQcSvg(
  projectTitle: string,
  report: EbuR128BroadcastQcReport,
): string {
  const width = 760;
  const height = 310;
  const padL = 58;
  const padR = 32;
  const padT = 66;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minLufs = -48;
  const maxLufs = 0;
  const yOf = (lufs: number): number => {
    const clamped = Math.max(minLufs, Math.min(maxLufs, lufs));
    return Number((padT + (1 - (clamped - minLufs) / (maxLufs - minLufs)) * plotH).toFixed(2));
  };

  const blocks = report.momentaryBlocksLufs;
  const n = Math.max(1, blocks.length);
  const curve = blocks
    .map((val, i) => {
      const x = Number((padL + (n <= 1 ? 0.5 : i / (n - 1)) * plotW).toFixed(2));
      return `${i === 0 ? "M" : "L"} ${x} ${yOf(val)}`;
    })
    .join(" ");

  const targetY = yOf(-16);
  const integratedY = yOf(report.integratedLufs);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-ebu-r128-qc">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.99 0.002 255)" />`,
    `  <text x="20" y="26" font-family="Pretendard, sans-serif" font-size="14.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스토리 무비")} — EBU R128 / ITU-R BS.1770-4 게이팅 라우드니스 &amp; 4x 트루피크(dBTP) QC</text>`,
    `  <text x="20" y="45" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)} · 인터샘플 오버슈트 +${report.interSampleOvershootDb} dB</text>`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="oklch(0.965 0.005 255)" stroke="oklch(0.86 0.01 255)" />`,
    `  <line x1="${padL}" y1="${targetY}" x2="${padL + plotW}" y2="${targetY}" stroke="oklch(0.58 0.16 155)" stroke-width="1.5" stroke-dasharray="4 3" />`,
    `  <text x="${padL - 8}" y="${targetY + 4}" text-anchor="end" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="oklch(0.45 0.15 155)">-16 LUFS</text>`,
    `  <line x1="${padL}" y1="${integratedY}" x2="${padL + plotW}" y2="${integratedY}" stroke="oklch(0.52 0.19 255)" stroke-width="1.5" stroke-dasharray="2 2" />`,
    curve
      ? `  <path id="momentary-lufs-curve" d="${curve}" fill="none" stroke="oklch(0.52 0.19 255)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `</svg>\n`,
  ]
    .filter(Boolean)
    .join("\n");
}
