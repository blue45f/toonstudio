/**
 * ChallengeSparkRemixBar.tsx — 창작 챌린지 주제 → 3컷 / 4컷(기·승·전·결) 스파크 리믹서.
 *
 * 진행 중인 챌린지 상세 영역에서 분위기 4종 + 카메라 구도 3종 + Fresh Ideas 관점 비틀기 4종 +
 * 3컷/4컷 전환 + 주사위 셔플로 콘티 스파크를 즉시 조합하고 스튜디오 진입까지 원클릭으로 이어 준다.
 */

import { Camera, Check, Compass, Copy, Dices, Film, Layers, PenLine } from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  buildChallengeSparkPlan,
  nextSparkCamera,
  SPARK_CAMERAS,
  SPARK_LENS_TWISTS,
  SPARK_MOODS,
  type ChallengeSparkInput,
  type SparkCameraId,
  type SparkCutCountOption,
  type SparkLensTwistId,
  type SparkMoodId,
} from "./challenge-spark-remix";
import {
  buildSparkToFreshIdeasHandoff,
  publishSparkHandoffToFreshIdeas,
  type SparkToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";

import "./challenge-spark-remix.css";

interface CopyFeedbackState {
  readonly planKey: string;
  readonly status: "copied" | "failed";
}

function CutCameraGuideGlyph({
  cameraId,
  cutIndex,
}: {
  readonly cameraId: SparkCameraId;
  readonly cutIndex: 1 | 2 | 3 | 4;
}) {
  if (cameraId === "closeup-twist") {
    const inset = cutIndex === 1 ? 8 : cutIndex === 2 ? 11 : cutIndex === 3 ? 14 : 17;
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0" aria-hidden="true">
        <rect x="4" y="4" width="56" height="28" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
        <rect
          x={inset}
          y={inset * 0.45}
          width={64 - inset * 2}
          height={36 - inset * 0.9}
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <circle cx="32" cy="18" r={cutIndex >= 3 ? 4.5 : 2.5} fill="currentColor" fillOpacity="0.7" />
      </svg>
    );
  }
  if (cameraId === "high-angle-isolation") {
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0" aria-hidden="true">
        <path d="M6 6 L24 30 M58 6 L40 30 M6 14 L58 14" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
        <circle cx={cutIndex === 2 ? 32 : cutIndex === 1 ? 32 : 44} cy={cutIndex === 1 ? 24 : 20} r="3.4" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0" aria-hidden="true">
      <path d="M8 28 L56 8 M12 16 L46 6 M18 30 L56 18" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx={cutIndex === 1 ? 18 : cutIndex === 2 ? 32 : 50} cy={cutIndex === 1 ? 24 : cutIndex === 2 ? 17 : 11} r="3.4" fill="currentColor" />
    </svg>
  );
}

export function ChallengeSparkRemixBar({
  challenge,
  onSendToFreshIdeas,
}: {
  readonly challenge: ChallengeSparkInput;
  readonly onSendToFreshIdeas?: (packet: SparkToFreshIdeasHandoffPacket) => void;
}) {
  const bt = useBilingual("ChallengeSparkRemixBar");
  const isKorean = useI18n((state) => state.lang.startsWith("ko"));
  const [moodId, setMoodId] = useState<SparkMoodId>("flutter");
  const [cameraId, setCameraId] = useState<SparkCameraId>("closeup-twist");
  const [cutCount, setCutCount] = useState<SparkCutCountOption>(3);
  const [lensTwist, setLensTwist] = useState<SparkLensTwistId>("default");
  const [seed, setSeed] = useState(0);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState | null>(null);
  const [sentFreshIdeasPlanKey, setSentFreshIdeasPlanKey] = useState<string | null>(null);
  const moodRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cameraRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const twistRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const plan = useMemo(
    () => buildChallengeSparkPlan({ challenge, moodId, cameraId, seed, cutCount, lensTwist }),
    [challenge, moodId, cameraId, seed, cutCount, lensTwist],
  );

  const planKey = `${plan.challengeId}:${plan.mood.id}:${plan.camera.id}:${plan.cutCount}:${plan.lensTwist}:${plan.seed}`;
  const activeCopyStatus = copyFeedback?.planKey === planKey ? copyFeedback.status : null;
  const sentToFreshIdeas = sentFreshIdeasPlanKey === planKey;
  const clipboardText = isKorean ? plan.clipboardTextKo : plan.clipboardTextEn;

  const stepRoving = (key: string, idx: number, total: number): number | null => {
    if (key === "ArrowRight" || key === "ArrowDown") return (idx + 1) % total;
    if (key === "ArrowLeft" || key === "ArrowUp") return (idx - 1 + total) % total;
    if (key === "Home") return 0;
    if (key === "End") return total - 1;
    return null;
  };

  const handleSendToFreshIdeas = () => {
    const packet = buildSparkToFreshIdeasHandoff(plan);
    publishSparkHandoffToFreshIdeas(packet);
    setSentFreshIdeasPlanKey(planKey);
    onSendToFreshIdeas?.(packet);
  };

  const handleShuffle = () => {
    setSeed((prev) => prev + 1);
    setCameraId((prev) => nextSparkCamera(prev));
  };

  const handleCopyMemo = async () => {
    try {
      const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
      if (!clipboard || typeof clipboard.writeText !== "function") {
        setCopyFeedback({ planKey, status: "failed" });
        return;
      }
      await clipboard.writeText(clipboardText);
      setCopyFeedback({ planKey, status: "copied" });
    } catch {
      setCopyFeedback({ planKey, status: "failed" });
    }
  };

  return (
    <section
      data-testid="challenge-spark-remix-bar"
      aria-labelledby="challenge-spark-remix-heading"
      className="challenge-spark-bar mb-5 p-4 sm:p-5 [word-break:keep-all]"
      style={{ "--spark-mood-tone": plan.mood.toneVar } as CSSProperties}
    >
      <span className="challenge-spark-bar__ribbon" aria-hidden="true" />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="challenge-spark-remix-heading"
              className="flex items-center gap-1.5 text-sm font-bold text-fg sm:text-base"
            >
              <Compass size={15} strokeWidth={1.6} className="shrink-0 text-accent" aria-hidden="true" />
              {cutCount === 4
                ? bt("주제 → 4컷(기·승·전·결) 스파크 리믹서", "Theme → 4-Cut Story Spark Remixer")
                : bt("주제 → 3컷 스파크 리믹서", "Theme → 3-Cut Spark Remixer")}
            </h3>
            <span
              data-testid="challenge-spark-seed-badge"
              className="inline-flex items-center rounded-full border border-line bg-card/85 px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2"
            >
              {bt("구상", "Spark")} #{plan.seed + 1}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">
            {bt(
              "분위기, 카메라 구도, 관점 비틀기를 골라 3컷·4컷 콘티 초안을 바로 뽑아 보세요. 외부 AI 호출 없이 즉시 바뀝니다.",
              "Pick a mood, camera angle, and narrative twist to spin a 3-cut or 4-cut storyboard spark with zero external calls.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label={bt("컷 수 선택", "Choose panel count")}
            className="flex items-center gap-1"
          >
            {([3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={cutCount === n}
                data-testid={`challenge-spark-cut-count-${n}`}
                onClick={() => setCutCount(n)}
                style={{ "--chip-tone": plan.mood.toneVar } as CSSProperties}
                className="challenge-spark-chip inline-flex min-h-11 items-center rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {n === 3 ? bt("3컷", "3-Cut") : bt("4컷 기·승·전·결", "4-Cut Arc")}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="challenge-spark-shuffle-btn"
            onClick={handleShuffle}
            className="challenge-spark-shuffle inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Dices size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>{bt("새 구도 섞기", "Shuffle angle")}</span>
          </button>
        </div>
      </div>

      {/* 분위기 4종 + 카메라 구도 3종 선택 */}
      <div className="mt-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label={bt("분위기 선택", "Choose mood")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {SPARK_MOODS.map((mood, idx) => {
            const active = mood.id === moodId;
            return (
              <button
                key={mood.id}
                ref={(el) => { moodRefs.current[idx] = el; }}
                type="button"
                data-testid={`challenge-spark-mood-${mood.id}`}
                aria-pressed={active}
                onClick={() => setMoodId(mood.id)}
                onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
                  const next = stepRoving(e.key, idx, SPARK_MOODS.length);
                  if (next === null) return;
                  e.preventDefault();
                  setMoodId(SPARK_MOODS[next]!.id);
                  moodRefs.current[next]?.focus();
                }}
                style={{ "--chip-tone": mood.toneVar } as CSSProperties}
                className="challenge-spark-chip inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: mood.toneVar }}
                />
                <span>{bt(mood.labelKo, mood.labelEn)}</span>
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={bt("카메라 구도 선택", "Choose camera composition")}
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="inline-flex items-center gap-1 pr-1 text-xs font-medium text-fg-3">
            <Camera size={13} aria-hidden="true" />
            {bt("구도", "Camera")}
          </span>
          {SPARK_CAMERAS.map((camera, idx) => {
            const active = camera.id === cameraId;
            return (
              <button
                key={camera.id}
                ref={(el) => { cameraRefs.current[idx] = el; }}
                type="button"
                data-testid={`challenge-spark-camera-${camera.id}`}
                aria-pressed={active}
                onClick={() => setCameraId(camera.id)}
                onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
                  const next = stepRoving(e.key, idx, SPARK_CAMERAS.length);
                  if (next === null) return;
                  e.preventDefault();
                  setCameraId(SPARK_CAMERAS[next]!.id);
                  cameraRefs.current[next]?.focus();
                }}
                style={{ "--chip-tone": plan.mood.toneVar } as CSSProperties}
                className="challenge-spark-chip inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-xs font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {bt(camera.labelKo, camera.labelEn)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Fresh Ideas 관점 비틀기 4종 */}
      <div
        role="group"
        aria-label={bt("관점 비틀기 선택", "Choose narrative twist")}
        className="mt-2.5 flex flex-wrap items-center gap-1.5"
      >
        <span className="pr-1 text-xs font-medium text-fg-3">
          {bt("관점 비틀기", "Angle twist")}
        </span>
        {SPARK_LENS_TWISTS.map((twist, idx) => (
          <button
            key={twist.id}
            ref={(el) => { twistRefs.current[idx] = el; }}
            type="button"
            aria-pressed={lensTwist === twist.id}
            data-testid={`challenge-spark-twist-${twist.id}`}
            onClick={() => setLensTwist(twist.id)}
            onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
              const next = stepRoving(e.key, idx, SPARK_LENS_TWISTS.length);
              if (next === null) return;
              e.preventDefault();
              setLensTwist(SPARK_LENS_TWISTS[next]!.id);
              twistRefs.current[next]?.focus();
            }}
            style={{ "--chip-tone": plan.mood.toneVar } as CSSProperties}
            className="challenge-spark-chip inline-flex min-h-11 items-center rounded-xl px-3 py-1.5 text-xs font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {bt(twist.labelKo, twist.labelEn)}
          </button>
        ))}
      </div>

      {/* 3컷 / 4컷 비주얼 스트립 카드 */}
      <ol
        key={planKey}
        data-testid="challenge-spark-cuts"
        aria-label={
          cutCount === 4
            ? bt("4컷 콘티 스파크", "4-cut storyboard spark")
            : bt("3컷 콘티 스파크", "3-cut storyboard spark")
        }
        className={`mt-4 grid gap-2.5 ${cutCount === 4 ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}
      >
        {plan.cuts.map((cut) => (
          <li
            key={`${cut.stage}-${cut.index}`}
            data-testid={`challenge-spark-cut-${cut.index}`}
            style={{ "--cut-tone": cut.toneVar } as CSSProperties}
            className="challenge-spark-cut flex flex-col rounded-2xl p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <span
                  className="inline-grid size-5 shrink-0 place-items-center rounded-md text-xs font-bold tabular-nums text-on-accent"
                  style={{ backgroundColor: cut.toneVar }}
                >
                  0{cut.index}
                </span>
                <span>{bt(cut.stageLabelKo, cut.stageLabelEn)}</span>
              </span>
              <span className="rounded-md border border-line bg-raised/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
                {cut.frameRatio}
              </span>
            </div>

            <div className="challenge-spark-cut__guide mt-2.5 flex items-center justify-between gap-2 rounded-xl px-2.5 py-2">
              <span className="text-xs font-semibold text-fg">
                {bt(cut.shotTagKo, cut.shotTagEn)}
              </span>
              <CutCameraGuideGlyph cameraId={plan.camera.id} cutIndex={cut.index} />
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-fg-2">
              {isKorean ? cut.visualDirectionKo : cut.visualDirectionEn}
            </p>

            <p className="mt-auto pt-2.5 text-xs font-semibold text-fg">
              {bt(cut.dialogueHookKo, cut.dialogueHookEn)}
            </p>
          </li>
        ))}
      </ol>

      {/* 하단 액션 바: 추천 컷 비율 + 메모 복사 + 이 구상으로 스튜디오 열기 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-line/70 pt-3.5">
        <p
          data-testid="challenge-spark-ratio"
          className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-fg-2"
        >
          <Film size={14} aria-hidden="true" className="shrink-0 text-accent" />
          <span>{bt("추천 컷 비율", "Suggested cut ratio")}:</span>
          <strong className="font-semibold text-fg">
            {bt(plan.ratioLabelKo, plan.ratioLabelEn)}
          </strong>
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="challenge-spark-send-fresh-ideas-btn"
            onClick={handleSendToFreshIdeas}
            className={buttonClass({
              size: "sm",
              variant: "outline",
              className: "min-h-11 gap-1.5 px-3.5 text-xs",
            })}
          >
            {sentToFreshIdeas ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Layers size={14} aria-hidden="true" />
            )}
            <span>
              {sentToFreshIdeas
                ? bt("5렌즈 시드 전달됨", "Sent to 5-lens seed")
                : bt("5렌즈 시드로 확장", "Expand to 5-lens seed")}
            </span>
          </button>

          <button
            type="button"
            data-testid="challenge-spark-copy-btn"
            onClick={() => {
              void handleCopyMemo();
            }}
            className={buttonClass({
              size: "sm",
              variant: "outline",
              className: "min-h-11 gap-1.5 px-3.5 text-xs",
            })}
          >
            {activeCopyStatus === "copied" ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Copy size={14} aria-hidden="true" />
            )}
            <span>
              {activeCopyStatus === "copied"
                ? cutCount === 4
                  ? bt("4컷 메모 복사됨", "4-cut notes copied")
                  : bt("3컷 메모 복사됨", "3-cut notes copied")
                : cutCount === 4
                  ? bt("4컷 메모 복사", "Copy 4-cut notes")
                  : bt("3컷 메모 복사", "Copy 3-cut notes")}
            </span>
          </button>

          <Link
            href={plan.studioHref}
            data-testid="challenge-spark-studio-cta"
            data-no-sfx
            className={buttonClass({
              size: "sm",
              variant: "solid",
              className: "min-h-11 gap-1.5 px-3.5 text-xs",
            })}
          >
            <PenLine size={14} aria-hidden="true" />
            <span>{bt("이 구상으로 스튜디오 열기", "Open Studio with this spark")}</span>
          </Link>
        </div>
      </div>

      {sentToFreshIdeas ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="challenge-spark-fresh-ideas-status"
          className="mt-3 rounded-xl border border-accent/40 bg-card/85 px-3.5 py-2.5 text-xs text-fg-2"
        >
          <p className="font-medium text-fg">
            {cutCount === 4
              ? bt(
                  "이 4컷 스파크를 Fresh Ideas 시드함에 전달했어요. 스튜디오 워크벤치에서 5개 에디토리얼 렌즈로 바로 확장해 보세요.",
                  "Sent this 4-cut spark to Fresh Ideas. Open the Studio workbench to expand it across 5 editorial lenses.",
                )
              : bt(
                  "이 3컷 스파크를 Fresh Ideas 시드함에 전달했어요. 스튜디오 워크벤치에서 5개 에디토리얼 렌즈와 4컷 콘티로 바로 확장해 보세요.",
                  "Sent this 3-cut spark to Fresh Ideas. Open the Studio workbench to expand it across 5 editorial lenses.",
                )}
          </p>
        </div>
      ) : null}

      {activeCopyStatus ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="challenge-spark-copy-status"
          className="mt-3 rounded-xl border border-line bg-card/85 px-3.5 py-2.5 text-xs text-fg-2"
        >
          {activeCopyStatus === "copied" ? (
            <p className="font-medium text-good">
              {cutCount === 4
                ? bt(
                    "4컷 콘티 메모를 클립보드에 복사했어요. 스튜디오 노트에 바로 붙여 넣으세요.",
                    "Copied the 4-cut notes to your clipboard. Paste them straight into Studio notes.",
                  )
                : bt(
                    "3컷 콘티 메모를 클립보드에 복사했어요. 스튜디오 노트에 바로 붙여 넣으세요.",
                    "Copied the 3-cut notes to your clipboard. Paste them straight into Studio notes.",
                  )}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="font-medium text-warn">
                {bt(
                  "자동 복사를 사용할 수 없어 아래에 메모를 열었어요. 직접 선택해 복사해 주세요.",
                  "Automatic clipboard copy is unavailable here. Select and copy the notes below.",
                )}
              </p>
              <pre
                data-testid="challenge-spark-copy-fallback"
                className="max-h-36 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-relaxed text-fg select-all"
              >
                {clipboardText}
              </pre>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
