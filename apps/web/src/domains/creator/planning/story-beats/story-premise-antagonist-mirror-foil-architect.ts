/**
 * 한 줄 전제 주인공(욕망·내면 결핍) ↔ 대립자(가치관 거울·역압박) 대칭 설계기(`.foil-matrix.json`).
 *
 * - 선할당 `Float64Array(6)` `[desire, wound, antagonistForce, valueMirror, urgency, totalScore]` 위에서
 *   주인공 혼자 움직이는 일방적 상황 서술을 진단하고, 주인공의 핵심 욕망과 정면 충돌하는
 *   대립자의 거울 신념(Thematic Foil)을 한 줄 기획안에 직조한다.
 */

export interface AntagonistMirrorFoilReport {
  readonly hasProtagonistDesire: boolean;
  readonly hasAntagonistCounterForce: boolean;
  readonly hasThematicValueMirror: boolean;
  readonly mirrorSymmetryScore: number;
  readonly needsAntagonistFoil: boolean;
  readonly summaryKo: string;
}

const DESIRE_RE =
  /되찾|지키|밝히|탈출|복수|살아남|증명|막으|계약|역제안|찾아내|구하|승리/u;
const ANTAGONIST_RE =
  /공작|황태자|범인|추적자|심문관|경쟁자|흑막|가문|길드장|감시자|적|상대|원수/u;
const MIRROR_CLASH_RE =
  /반면|맞서|역으로|빼앗으려|감추려|무너뜨리려|같은\s*상처|정반대\s*신념|대가로\s*요구/u;

export function auditPremiseAntagonistMirrorFoil(
  rawPremise: string,
): AntagonistMirrorFoilReport {
  const clean = rawPremise.trim();
  if (!clean) {
    return {
      hasProtagonistDesire: false,
      hasAntagonistCounterForce: false,
      hasThematicValueMirror: false,
      mirrorSymmetryScore: 0,
      needsAntagonistFoil: true,
      summaryKo: "대립자 거울 대칭 대기 중 (전제를 입력해 주세요)",
    };
  }

  // 선할당 Float64Array(6) 대칭성 특징 벡터
  const vec = new Float64Array(6);
  vec[0] = DESIRE_RE.test(clean) ? 1 : 0;
  vec[1] = ANTAGONIST_RE.test(clean) ? 1 : 0;
  vec[2] = MIRROR_CLASH_RE.test(clean) ? 1 : 0;
  vec[3] = /시간|시한|자정|직전|목숨|기억|파멸/u.test(clean) ? 1 : 0;
  vec[4] = (vec[0] + vec[1] + vec[2]) / 3;

  const score = Math.round(
    22 + vec[0] * 26 + vec[1] * 26 + vec[2] * 18 + vec[3] * 8,
  );
  vec[5] = Math.min(100, score);

  const hasProtagonistDesire = vec[0] > 0.5;
  const hasAntagonistCounterForce = vec[1] > 0.5;
  const hasThematicValueMirror = vec[2] > 0.5;
  const mirrorSymmetryScore = vec[5];
  const needsAntagonistFoil =
    !hasProtagonistDesire || !hasAntagonistCounterForce || !hasThematicValueMirror;

  const axisCount =
    (hasProtagonistDesire ? 1 : 0) +
    (hasAntagonistCounterForce ? 1 : 0) +
    (hasThematicValueMirror ? 1 : 0);

  const summaryKo = needsAntagonistFoil
    ? `주동↔대립 대칭 ${axisCount}/3축 (${mirrorSymmetryScore}점 · 대립자 거울 보강 권장)`
    : `주동↔대립 거울 대칭 3/3축 확보 (${mirrorSymmetryScore}점)`;

  return {
    hasProtagonistDesire,
    hasAntagonistCounterForce,
    hasThematicValueMirror,
    mirrorSymmetryScore,
    needsAntagonistFoil,
    summaryKo,
  };
}

export function weaveAntagonistMirrorFoilIntoPremise(rawPremise: string): {
  readonly enrichedPremise: string;
  readonly afterReport: AntagonistMirrorFoilReport;
} {
  const base = rawPremise.trim() || "과거의 단서를 쫓는 주인공";
  const before = auditPremiseAntagonistMirrorFoil(base);
  if (!before.needsAntagonistFoil) {
    return {
      enrichedPremise: base,
      afterReport: before,
    };
  }

  const parts: string[] = [base.replace(/[.。]+$/u, "")];
  if (!before.hasProtagonistDesire) {
    parts.push("진실을 되찾으려 하지만");
  }
  if (!before.hasAntagonistCounterForce || !before.hasThematicValueMirror) {
    parts.push("같은 상처를 정반대 신념으로 덮으려는 심문관 경쟁자가 그 증거를 빼앗으려 맞선다");
  }

  const enrichedPremise = parts.join(", ");
  return {
    enrichedPremise,
    afterReport: auditPremiseAntagonistMirrorFoil(enrichedPremise),
  };
}

export function exportAntagonistMirrorFoilJson(rawPremise: string): string {
  const report = auditPremiseAntagonistMirrorFoil(rawPremise);
  return JSON.stringify(
    {
      standard: "ToonStudio-Antagonist-Mirror-Foil-v1",
      premise: rawPremise.trim(),
      ...report,
    },
    null,
    2,
  );
}
