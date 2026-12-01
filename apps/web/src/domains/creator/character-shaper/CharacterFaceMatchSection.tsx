/**
 * 얼굴 파츠 추천(G05) — 참고 서랍 안의 "얼굴형 · 눈 · 코 · 입 후보" 영역.
 *
 * 흐름: 분석하기 → (FaceLandmarker 로 표식점 찾기 | 못 찾거나 불확실하면 수동 6점) → 범주마다 후보 3개(1위 미리 선택,
 * 실제 렌더 썸네일 · 측정 근거 · 신뢰도) → 고른 것만 한 번에 적용(기록 한 단계, 실행 취소 한 번에 되돌림).
 * 모든 계산은 기기 안에서 하고 이미지와 표식점을 보관하지 않는다. 신원은 다루지 않는다.
 * 이 파일은 서랍이 참고 이미지를 받은 뒤에만 지연 로드된다.
 */
import { LoaderCircle, ScanFace, Sparkles, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { buildFaceMatchReport, analyzeFaceMatchKeypoints, type FaceMatchReport, type FaceMatchSource } from "./character-face-match-analysis";
import {
  defaultFaceMatchManualPoints,
  faceMatchKeypointsFromManualPoints,
  faceMatchManualPointsFromKeypoints,
  type FaceMatchKeypoints,
  type FaceMatchManualPoints,
} from "./character-face-match-descriptors";
import {
  faceMatchApplyLabel,
  faceMatchEntriesToApply,
  faceMatchManualPointsProblem,
  faceMatchResultSummary,
  initialFaceMatchSelections,
  type FaceMatchSelections,
} from "./character-face-match-flow";
import faceMatchIndex from "./character-face-match-index.json";
import { detectCharacterFaceMatchKeypoints, readCharacterFaceMatchImageSize } from "./character-face-match-landmarker";
import { FACE_MATCH_STYLE_LABELS, faceMatchConfidenceLabel, type CharacterFaceMatchIndex, type FaceMatchCategoryResult } from "./character-face-match-rank";
import { CharacterFaceMatchCandidate } from "./CharacterFaceMatchCandidate";
import { CharacterFaceMatchManualPoints } from "./CharacterFaceMatchManualPoints";
import { findCharacterSlotEntry } from "./character-shaper-catalog";

import type { CharacterShaperBinding } from "./character-shaper-ui-contract";

import { cn } from "@/shared/lib/utils";

const INDEX = faceMatchIndex as CharacterFaceMatchIndex;
type Style = keyof typeof FACE_MATCH_STYLE_LABELS;

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.72rem] font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/60 bg-accent px-3 text-[0.72rem] font-semibold text-on-accent",
  "transition-colors hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

type ManualReason = "no-face" | "low-confidence" | "engine-failed" | "unreadable" | "user";

const MANUAL_MESSAGES: Readonly<Record<ManualReason, string>> = Object.freeze({
  "no-face": "얼굴을 찾지 못했어요. 웹툰 그림에서는 흔해요. 점 6개를 직접 찍어 주세요.",
  "low-confidence": "얼굴은 찾았지만 값이 불확실해요. 찍힌 점을 확인하고 고쳐 주세요.",
  "engine-failed": "얼굴 분석기를 준비하지 못했어요. 점 6개를 직접 찍으면 계속할 수 있어요.",
  unreadable: "이미지 크기를 읽지 못했어요. 다른 이미지를 골라 주세요.",
  user: "점을 고친 뒤 이 점으로 분석하기를 눌러 주세요.",
});

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "detecting" }
  | { readonly kind: "manual"; readonly reason: ManualReason; readonly width: number; readonly height: number; readonly points: FaceMatchManualPoints }
  | {
      readonly kind: "results";
      readonly report: FaceMatchReport;
      readonly width: number;
      readonly height: number;
      readonly keypoints: FaceMatchKeypoints;
    };

export interface CharacterFaceMatchSectionProps {
  readonly file: File;
  readonly binding: CharacterShaperBinding;
}

function report(keypoints: FaceMatchKeypoints, source: FaceMatchSource, width: number, height: number, style: Style): FaceMatchReport | null {
  const analysis = analyzeFaceMatchKeypoints({ keypoints, source, imageWidth: width, imageHeight: height });
  return analysis ? buildFaceMatchReport(INDEX, analysis, style) : null;
}

export function CharacterFaceMatchSection({ file, binding }: CharacterFaceMatchSectionProps) {
  const headingId = useId();
  const requestRef = useRef(0);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [style, setStyle] = useState<Style>("photo");
  const [selections, setSelections] = useState<FaceMatchSelections | null>(null);
  const [status, setStatus] = useState("");
  const [applied, setApplied] = useState<string | null>(null);

  useEffect(() => {
    requestRef.current += 1;
    setPhase({ kind: "idle" });
    setSelections(null);
    setStatus("");
    setApplied(null);
  }, [file]);
  useEffect(() => () => {
    requestRef.current += 1;
  }, []);

  const showResults = (next: FaceMatchReport, width: number, height: number, keypoints: FaceMatchKeypoints) => {
    setPhase({ kind: "results", report: next, width, height, keypoints });
    setSelections(initialFaceMatchSelections(next));
    setStatus(faceMatchResultSummary(next));
  };

  const goManual = (reason: ManualReason, width: number, height: number, points: FaceMatchManualPoints) => {
    setPhase({ kind: "manual", reason, width, height, points });
    setStatus(MANUAL_MESSAGES[reason]);
  };

  const analyze = async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setApplied(null);
    setPhase({ kind: "detecting" });
    setStatus("얼굴을 찾는 중이에요.");
    const detection = await detectCharacterFaceMatchKeypoints(file);
    if (requestRef.current !== request) return;
    if (detection.status === "found") {
      const next = report(detection.keypoints, "detected", detection.width, detection.height, "photo");
      if (next && !next.analysis.suggestManual) {
        setStyle("photo");
        showResults(next, detection.width, detection.height, detection.keypoints);
        return;
      }
      setStyle("photo");
      goManual("low-confidence", detection.width, detection.height, faceMatchManualPointsFromKeypoints(detection.keypoints));
      return;
    }
    if (detection.status === "no-face") {
      setStyle("drawing");
      goManual("no-face", detection.width, detection.height, defaultFaceMatchManualPoints(detection.width, detection.height));
      return;
    }
    const size = await readCharacterFaceMatchImageSize(file);
    if (requestRef.current !== request) return;
    if (!size) {
      setPhase({ kind: "idle" });
      setStatus(MANUAL_MESSAGES.unreadable);
      return;
    }
    setStyle("drawing");
    goManual(detection.status === "engine-failed" ? "engine-failed" : "unreadable", size.width, size.height, defaultFaceMatchManualPoints(size.width, size.height));
  };

  const analyzeManual = () => {
    if (phase.kind !== "manual") return;
    const problem = faceMatchManualPointsProblem(phase.points);
    if (problem) {
      setStatus(problem);
      return;
    }
    const keypoints = faceMatchKeypointsFromManualPoints(phase.points);
    const next = report(keypoints, "manual", phase.width, phase.height, style);
    if (!next) {
      setStatus("점으로 얼굴 비율을 잴 수 없어요. 두 눈과 턱끝 위치를 확인해 주세요.");
      return;
    }
    showResults(next, phase.width, phase.height, keypoints);
  };

  const changeStyle = (next: Style) => {
    setStyle(next);
    if (phase.kind !== "results") return;
    const updated = buildFaceMatchReport(INDEX, phase.report.analysis, next);
    showResults(updated, phase.width, phase.height, phase.keypoints);
  };

  const locked = binding.busyReason !== null || binding.compareActive;
  const toApply = phase.kind === "results" && selections ? faceMatchEntriesToApply(phase.report, selections) : [];

  const apply = () => {
    if (phase.kind !== "results" || toApply.length === 0) return;
    if (!binding.commitEntries) {
      setApplied("이 편집기에서는 여러 파츠를 한 번에 적용할 수 없어요.");
      return;
    }
    const result = binding.commitEntries(toApply, faceMatchApplyLabel(toApply));
    const skipped = result.skipped.map((item) => findCharacterSlotEntry(item.entryId)?.label ?? item.entryId);
    const message = result.ok
      ? `${result.applied.length}개 파츠를 한 번에 적용했어요. 실행 취소 한 번이면 모두 되돌아가요.${skipped.length > 0 ? ` 이 모델에서 못 쓰는 ${skipped.join(", ")}은(는) 건너뛰었어요.` : ""}`
      : result.reason ?? "지금은 적용할 수 없어요.";
    setApplied(message);
    setStatus(message);
  };

  return (
    <section
      aria-labelledby={headingId}
      data-character-face-match={phase.kind}
      className="rounded-2xl border border-line bg-card/60 p-3"
    >
      <h3 id={headingId} className="flex items-center gap-1.5 text-[0.74rem] font-bold text-fg">
        <ScanFace size={14} aria-hidden />
        얼굴 파츠 추천
      </h3>
      <p className="mt-1 text-[0.64rem] leading-relaxed text-fg-3">
        사진이나 웹툰 그림 속 얼굴 비율을 기기 안에서 재서 얼굴형 · 눈 · 코 · 입 후보를 3개씩 골라요. 누구인지는 알아보지 않고,
        이미지와 측정 점은 저장하지 않아요. 얼굴 분석 모델은 처음 한 번 내려받아요.
      </p>

      {phase.kind === "idle" ? (
        <button type="button" className={cn(PRIMARY_BUTTON, "mt-2 w-full")} onClick={() => void analyze()}>
          <Sparkles size={14} aria-hidden />
          이 이미지로 얼굴 파츠 추천받기
        </button>
      ) : null}

      {phase.kind === "detecting" ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-[0.66rem] font-semibold text-accent">
          <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
          얼굴을 찾는 중
        </p>
      ) : null}

      {phase.kind === "manual" ? (
        <div className="mt-2 space-y-2">
          <p className="flex items-start gap-1.5 rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-[0.66rem] leading-relaxed text-fg-2">
            <TriangleAlert size={13} aria-hidden className="mt-0.5 shrink-0 text-warn" />
            {MANUAL_MESSAGES[phase.reason]}
          </p>
          <StyleChoice style={style} onChange={setStyle} />
          <CharacterFaceMatchManualPoints
            file={file}
            width={phase.width}
            height={phase.height}
            points={phase.points}
            onChange={(points) => setPhase({ ...phase, points })}
          />
          <button type="button" className={cn(PRIMARY_BUTTON, "w-full")} onClick={analyzeManual}>
            이 점으로 분석하기
          </button>
        </div>
      ) : null}

      {phase.kind === "results" && selections ? (
        <div className="mt-2 space-y-2">
          <StyleChoice style={style} onChange={changeStyle} />
          <p className="text-[0.64rem] leading-relaxed text-fg-3">
            {phase.report.analysis.source === "manual" ? "직접 찍은 점" : "자동으로 찾은 점"} · 전체 신뢰도 {faceMatchConfidenceLabel(phase.report.analysis.overall)}
          </p>
          {phase.report.analysis.notes.map((note) => (
            <p key={note} className="text-[0.64rem] leading-relaxed text-warn">{note}</p>
          ))}
          {phase.report.categories.map((category) => (
            <CategoryChoice
              key={category.category}
              category={category}
              selected={selections[category.category]}
              binding={binding}
              onSelect={(id) => setSelections({ ...selections, [category.category]: id })}
            />
          ))}
          <button type="button" className={cn(PRIMARY_BUTTON, "w-full")} disabled={locked || toApply.length === 0} onClick={apply}>
            고른 파츠 한 번에 적용 ({toApply.length})
          </button>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={BUTTON}
              onClick={() => goManual("user", phase.width, phase.height, faceMatchManualPointsFromKeypoints(phase.keypoints))}
            >
              점 직접 고치기
            </button>
            <button type="button" className={BUTTON} onClick={() => void analyze()}>
              다시 분석
            </button>
          </div>
          {applied ? <p className="text-[0.64rem] leading-relaxed text-fg-2">{applied}</p> : null}
        </div>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only" data-character-face-match-status="true">
        {status}
      </p>
    </section>
  );
}

function StyleChoice({ style, onChange }: { readonly style: Style; readonly onChange: (style: Style) => void }) {
  const name = useId();
  return (
    <fieldset className="flex flex-wrap items-center gap-1.5">
      <legend className="sr-only">참고 이미지 종류</legend>
      <span aria-hidden className="text-[0.64rem] font-semibold text-fg-2">이미지 종류</span>
      {(Object.keys(FACE_MATCH_STYLE_LABELS) as Style[]).map((value) => (
        <label
          key={value}
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[0.66rem] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
            style === value ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2",
          )}
        >
          <input type="radio" name={name} value={value} checked={style === value} onChange={() => onChange(value)} className="accent-[var(--color-accent)]" />
          {FACE_MATCH_STYLE_LABELS[value]}
        </label>
      ))}
    </fieldset>
  );
}

function CategoryChoice({
  category,
  selected,
  binding,
  onSelect,
}: {
  readonly category: FaceMatchCategoryResult;
  readonly selected: string | null;
  readonly binding: CharacterShaperBinding;
  readonly onSelect: (id: string | null) => void;
}) {
  const name = useId();
  const uncertain = category.status !== "ranked";
  return (
    <fieldset data-character-face-match-category={category.category} className="rounded-xl border border-line bg-card px-2.5 py-2">
      <legend className="px-1 text-[0.7rem] font-bold text-fg">
        {category.label}
        <span className="ml-1.5 rounded-full border border-line px-1.5 py-0.5 text-[0.6rem] font-semibold text-fg-3">
          신뢰도 {faceMatchConfidenceLabel(category.confidence)}
        </span>
      </legend>
      <p className="text-[0.62rem] leading-relaxed text-fg-3">
        {category.status === "unmeasured"
          ? "이 범주는 지금 점으로 잴 수 없어요. 자동 분석이 되는 정면 이미지가 필요해요."
          : `측정: ${category.reasons.join(" · ")}`}
        {category.status === "uncertain" ? " · 신뢰도가 낮아 미리 고르지 않았어요." : ""}
      </p>
      {category.candidates.length > 0 ? (
        <div className={cn("mt-1.5 grid grid-cols-3 gap-1.5", uncertain && "opacity-80")}>
          {category.candidates.map((candidate, rank) => {
            const entry = findCharacterSlotEntry(candidate.entryId);
            if (!entry) return null;
            const availability = binding.evaluate(entry);
            return (
              <CharacterFaceMatchCandidate
                key={candidate.entryId}
                name={name}
                entry={entry}
                rank={rank + 1}
                similarity={candidate.similarity}
                checked={selected === candidate.entryId}
                unavailableReason={availability.status === "unavailable" ? availability.reason ?? "이 모델에는 적용할 수 없어요." : null}
                onSelect={() => onSelect(candidate.entryId)}
              />
            );
          })}
        </div>
      ) : null}
      <label className="mt-1.5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[0.64rem] font-semibold text-fg-2">
        <input type="radio" name={name} checked={selected === null} onChange={() => onSelect(null)} className="accent-[var(--color-accent)]" />
        {category.label}은(는) 그대로 두기
      </label>
    </fieldset>
  );
}
