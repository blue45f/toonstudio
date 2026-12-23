import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type StudioEnginePreset =
  | "gsap-parallax-25d"
  | "rive-spine-state-rig"
  | "vrew-insertoon-beat-sync"
  | "elevenlabs-typecast-lufs14";

type StudioTargetFps = "60fps-webgpu" | "120fps-promotion" | "24fps-anime-cel";

type CameraCurvePreset =
  | "spring-impact"
  | "smooth-pan-25d"
  | "shonen-shake-burst"
  | "emotional-slowzoom";

type DuckingProfilePreset = "dialogue-minus12db" | "sfx-punch-minus6db" | "cinema-lufs14";

/** 컷츠 스튜디오 접이식 고급 모션·프레임·배경음 미세 조정 섹션. */
export function CutsStudioMotionTuningDetails() {
  const t = useBilingual("cuts");
  const [studioEngine, setStudioEngine] = useState<StudioEnginePreset>("gsap-parallax-25d");
  const [targetFps, setTargetFps] = useState<StudioTargetFps>("60fps-webgpu");
  const [cameraCurve, setCameraCurve] = useState<CameraCurvePreset>("spring-impact");
  const [duckingProfile, setDuckingProfile] = useState<DuckingProfilePreset>("dialogue-minus12db");

  // 고른 값이 기본과 다르면 접어도 줄이 남는다.
  const changed = studioEngine !== "gsap-parallax-25d" || targetFps !== "60fps-webgpu"
    || cameraCurve !== "spring-impact" || duckingProfile !== "dialogue-minus12db";

  const engineLabel = studioEngine === "gsap-parallax-25d"
    ? t("깊이감 스크롤 연출", "Layered depth motion")
    : studioEngine === "rive-spine-state-rig"
      ? t("캐릭터 관절 모션", "Character rig motion")
      : studioEngine === "vrew-insertoon-beat-sync"
        ? t("대사 박자 자막 맞춤", "Dialogue beat sync")
        : t("성우 톤·음량 균일화", "Voice tone & level balance");
  const fpsLabel = targetFps === "60fps-webgpu"
    ? t("60fps 부드러운 재생", "60fps smooth")
    : targetFps === "120fps-promotion"
      ? t("120fps 고주사율", "120fps high refresh")
      : t("24fps 만화 영화 호흡", "24fps animation cadence");
  const dotCount = targetFps === "24fps-anime-cel" ? 6 : targetFps === "60fps-webgpu" ? 12 : 18;
  const gap = 324 / Math.max(1, dotCount - 1);

  return (
    <details
      id="cuts-studio-advanced"
      data-testid="cuts-studio-advanced-disclosure"
      className={cn("group/cuts-adv mt-6 rounded-2xl border border-line bg-panel/60", !changed && TUCKED_FOLD)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-card/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span>{t("고급 모션·오디오 설정", "Advanced motion & audio settings")}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/cuts-adv:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-3 border-t border-line p-4">
        <div
          data-testid="cuts-rea-movingtoon-preset-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card/85 px-3.5 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <img
              src="/assets/site-experience/site-art-v1/motion-previews/atelier-interactive-stage-640.webp"
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              width={56}
              height={32}
              onError={(event) => { event.currentTarget.style.display = "none"; }}
              className="h-8 w-14 shrink-0 rounded-md border border-line object-cover"
            />
            <span className="font-semibold text-fg">
              {t("지원 연출 방식", "Supported motion styles")}
            </span>
            {[
              t("전경·배경 깊이감 이동", "Layered depth parallax"),
              t("부드러운 카메라 곡선", "Smooth camera curves"),
              t("장면 전환·화면 흔들림", "Impact camera shake"),
              t("내레이션·효과음 맞춤", "Voice & sound sync"),
              t("대사 자막·세로 안전영역", "Subtitle timing & 9:16 safe zone"),
            ].map((presetLabel) => (
              <span
                key={presetLabel}
                className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg-2"
              >
                {presetLabel}
              </span>
            ))}
          </div>
        </div>

        <section
          data-testid="cuts-studio-rea-engine-controller"
          aria-label={t("모션 방식 및 프레임 속도 설정", "Motion mode & frame-rate settings")}
          className="rounded-xl border border-line bg-card/85 px-3.5 py-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("모션 연출 방식 선택", "Motion style selection")}>
              <span className="font-semibold text-fg">{t("모션 방식", "Motion style")}</span>
              {([
                { id: "gsap-parallax-25d", ko: "깊이감 스크롤 연출", en: "Layered depth motion" },
                { id: "rive-spine-state-rig", ko: "캐릭터 관절 모션", en: "Character rig motion" },
                { id: "vrew-insertoon-beat-sync", ko: "대사 박자 자막 맞춤", en: "Dialogue beat sync" },
                { id: "elevenlabs-typecast-lufs14", ko: "성우 톤·음량 균일화", en: "Voice tone & level balance" },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`cuts-studio-rea-engine-${item.id}`}
                  aria-pressed={studioEngine === item.id}
                  onClick={() => setStudioEngine(item.id)}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    studioEngine === item.id
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/50"
                  }`}
                >
                  {t(item.ko, item.en)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("목표 프레임 속도 선택", "Target frame-rate selection")}>
              <span className="font-semibold text-fg">{t("프레임 속도", "Frame rate")}</span>
              {([
                { id: "60fps-webgpu", ko: "60fps 부드러운 재생", en: "60fps smooth" },
                { id: "120fps-promotion", ko: "120fps 고주사율", en: "120fps high refresh" },
                { id: "24fps-anime-cel", ko: "24fps 만화 영화 호흡", en: "24fps animation cadence" },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`cuts-studio-rea-fps-${item.id}`}
                  aria-pressed={targetFps === item.id}
                  onClick={() => setTargetFps(item.id)}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    targetFps === item.id
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/50"
                  }`}
                >
                  {t(item.ko, item.en)}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 rounded-xl border border-line/70 bg-panel/70 px-3 py-2">
            <svg viewBox="0 0 360 36" className="h-auto w-full text-fg-2" aria-hidden="true">
              <g className="text-accent">
                {Array.from({ length: dotCount }, (_, i) => (
                  <circle key={i} cx={18 + i * gap} cy="13" r={targetFps === "120fps-promotion" ? 3.2 : 4} fill="currentColor" />
                ))}
              </g>
              <text x="18" y="31" fill="currentColor" fontSize="9.5" fontWeight="600">
                {targetFps === "24fps-anime-cel"
                  ? t("24fps · 묵직한 한 컷 리듬", "24fps · Crisp anime cadence")
                  : targetFps === "60fps-webgpu"
                    ? t("60fps · 표준 부드러운 전환", "60fps · Balanced smooth playback")
                    : t("120fps · 고주사율 초매끄러움", "120fps · Ultra-fluid high refresh")}
              </text>
            </svg>
          </div>
          <p data-testid="cuts-studio-rea-engine-status" className="mt-2 break-keep text-xs text-fg-2">
            {t(
              `선택된 설정: ${engineLabel} · ${fpsLabel} · 세로형 9:16 클립 미리보기에 반영돼요`,
              `Selected preset: ${engineLabel} · ${fpsLabel} · Applied to 9:16 vertical clip preview`,
            )}
          </p>
        </section>

        <section
          data-testid="cuts-studio-rea-keyframe-ducking-bar"
          aria-label={t("카메라 움직임 곡선 및 배경음 자동 조절", "Camera motion curve & auto background volume")}
          className="rounded-xl border border-line bg-card/90 p-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="font-semibold text-fg">{t("카메라 움직임 곡선 · 배경음 자동 조절", "Camera motion curve & auto background volume")}</strong>
            <span data-testid="cuts-studio-rea-ducking-badge" className="rounded-md border border-line bg-panel px-2.5 py-0.5 text-xs font-medium text-fg-2">
              {duckingProfile === "dialogue-minus12db"
                ? t("대사 구간 배경음 낮춤", "Lower music on dialogue")
                : duckingProfile === "sfx-punch-minus6db"
                  ? t("효과음 구간 강조", "Emphasize sound effects")
                  : t("전체 음량 균일 맞춤", "Balanced overall loudness")}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("카메라 움직임 곡선 프리셋", "Camera motion curve presets")}>
              {([
                { id: "spring-impact", ko: "탄력 줌인 강조", en: "Crisp focus zoom" },
                { id: "smooth-pan-25d", ko: "다층 깊이 패닝", en: "Layered depth pan" },
                { id: "shonen-shake-burst", ko: "액션 화면 흔들림", en: "Action impact shake" },
                { id: "emotional-slowzoom", ko: "천천히 다가가는 클로즈업", en: "Slow emotional zoom" },
              ] as const).map((curve) => (
                <button
                  key={curve.id}
                  type="button"
                  aria-pressed={cameraCurve === curve.id}
                  data-testid={`cuts-studio-rea-curve-${curve.id}`}
                  onClick={() => setCameraCurve(curve.id)}
                  className={cameraCurve === curve.id ? "inline-flex min-h-11 items-center rounded-lg border border-accent bg-accent/15 px-3 py-1.5 font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" : "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-fg-2 transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"}
                >
                  {t(curve.ko, curve.en)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label={t("배경음 조절 방식", "Background audio balance")}>
              {([
                { id: "dialogue-minus12db", ko: "대사 중심 조절", en: "Dialogue focus" },
                { id: "sfx-punch-minus6db", ko: "효과음 중심 조절", en: "SFX focus" },
                { id: "cinema-lufs14", ko: "전체 음량 균일화", en: "Balanced loudness" },
              ] as const).map((duck) => (
                <button
                  key={duck.id}
                  type="button"
                  aria-pressed={duckingProfile === duck.id}
                  data-testid={`cuts-studio-rea-duck-${duck.id}`}
                  onClick={() => setDuckingProfile(duck.id)}
                  className={duckingProfile === duck.id ? "inline-flex min-h-11 items-center rounded-md border border-accent bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" : "inline-flex min-h-11 items-center rounded-md border border-line bg-panel px-3 py-1.5 text-xs text-fg-3 transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"}
                >
                  {t(duck.ko, duck.en)}
                </button>
              ))}
            </div>
          </div>
          <p data-testid="cuts-studio-rea-keyframe-status" className="mt-2 rounded-xl border border-line bg-panel/70 px-3 py-2 text-xs leading-relaxed text-fg-2">
            {cameraCurve === "spring-impact"
              ? t("핵심 대사 장면에 진입할 때 빠르게 초점을 맞추고 말풍선 등장 시점을 함께 맞춰요.", "Focuses quickly on key dialogue panels in sync with speech-balloon timing.")
              : cameraCurve === "smooth-pan-25d"
                ? t("전경 인물과 배경의 이동 속도를 다르게 두어 자연스러운 공간감을 만들어요.", "Moves foreground characters and backgrounds at distinct speeds for natural depth.")
                : cameraCurve === "shonen-shake-burst"
                  ? t("강한 동작 장면에 짧은 화면 흔들림을 더해 역동적인 인상을 줘요.", "Adds brief camera shake on action beats for a crisp sense of impact.")
                  : t("독백 구간에서 천천히 화면을 당겨 대사에 시선이 머물도록 도와요.", "Slowly pushes in during monologues so attention stays on the dialogue.")}
          </p>
        </section>
      </div>
    </details>
  );
}
