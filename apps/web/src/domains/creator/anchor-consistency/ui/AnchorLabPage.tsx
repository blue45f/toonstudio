/**
 * 캐릭터 앵커 연구실 — 3D 캐릭터의 정/반측 턴테이블 앵커 세트를 만들고, 후보 이미지를 앵커와 견주어 보는 Labs 화면.
 */
import { Download, ImagePlus, ScanFace, SlidersHorizontal, UserRound } from "lucide-react";
import { useMemo, useState } from "react";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { Container } from "@/shared/components/section";
import { useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import { SectionTabsFooter } from "../../publishing/SectionTabs";
import "../anchor-lab-i18n";
import type { AnchorCandidateDeps } from "../anchor-candidate-session";
import {
  ANCHOR_ANGLE_PRESETS,
  ANCHOR_DRIFT_GUARDS,
  buildAnchorLabShareHref,
  downloadAnchorLabPresetsCsv,
  parseAnchorLabSearch,
  type AnchorAnglePresetId,
  type AnchorDriftGuardId,
} from "./anchor-lab-csv";
import { AnchorCandidatePanel } from "./AnchorCandidatePanel";
import { AnchorExportPanel } from "./AnchorExportPanel";
import { AnchorTurnaroundRadarSvg } from "./AnchorIdentityVisualRadar";
import { AnchorLimitsNotice } from "./AnchorLimitsNotice";
import { AnchorSetPanel } from "./AnchorSetPanel";
import { useAnchorCandidates } from "./use-anchor-candidates";
import { useAnchorExport, type AnchorExportDeps } from "./use-anchor-export";
import { useAnchorSetBuilder } from "./use-anchor-set-builder";
import { useAnchorShots } from "./use-anchor-shots";
import { useObjectUrls } from "./use-object-urls";

type AnchorStep = "set" | "compare" | "export";

export interface AnchorLabDeps {
  readonly candidates?: AnchorCandidateDeps;
  readonly export?: AnchorExportDeps;
}

export function AnchorLabPage({ deps }: { readonly deps?: AnchorLabDeps } = {}) {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const initialQuery = useMemo(
    () => parseAnchorLabSearch(typeof window === "undefined" ? "" : window.location.search),
    [],
  );
  const [anglePreset, setAnglePreset] = useState<AnchorAnglePresetId>(initialQuery.angle);
  const [driftGuard, setDriftGuard] = useState<AnchorDriftGuardId>(initialQuery.guard);
  // 설정이 담긴 주소로 들어오면 그 설정을 펼쳐 보인다.
  const [sharedPreset] = useState(() => initialQuery.angle !== ANCHOR_ANGLE_PRESETS[0].id || initialQuery.guard !== ANCHOR_DRIFT_GUARDS[0].id);
  const [copiedPresetLink, setCopiedPresetLink] = useState(false);
  const activeAngle = ANCHOR_ANGLE_PRESETS.find((item) => item.id === anglePreset) ?? ANCHOR_ANGLE_PRESETS[0];
  const activeDrift = ANCHOR_DRIFT_GUARDS.find((item) => item.id === driftGuard) ?? ANCHOR_DRIFT_GUARDS[0];
  const [step, setStep] = useState<AnchorStep>("set");
  const steps = [
    { id: "set", label: pickLang("그림 넣기", "Add pictures"), icon: ImagePlus },
    { id: "compare", label: pickLang("비교하기", "Compare"), icon: ScanFace },
    { id: "export", label: pickLang("내려받기", "Download"), icon: Download },
  ] as const;
  const builder = useAnchorSetBuilder();
  const shots = useAnchorShots();
  const exporter = useAnchorExport({
    set: builder.set,
    frames: builder.frames,
    rights: builder.rights,
    shots: shots.frames,
    deps: deps?.export,
  });
  const candidates = useAnchorCandidates({
    frames: builder.frames,
    canAcceptFiles: builder.rightsConfirmed,
    deps: deps?.candidates,
  });
  const anchorPreviewEntries = useMemo(
    () => builder.frames.map((frame) => ({ id: frame.imageSha256, blob: new Blob([frame.bytes.slice()], { type: frame.mimeType }) })),
    [builder.frames],
  );
  const anchorPreviewUrls = useObjectUrls(anchorPreviewEntries);

  return (
    <Container size="wide" className="break-keep py-4 sm:py-8">
      <SceneHead
        scene="versus"
        size="strip"
        title={pickLang("캐릭터 닮음 비교", "Character likeness")}
        corner={(
          <SceneSwitch
            label={pickLang("비교 순서", "Comparison steps")}
            items={steps.map((item) => ({ id: item.id, label: item.label, icon: item.icon, active: item.id === step, onSelect: () => setStep(item.id) }))}
          />
        )}
        moreLabel={pickLang("더보기", "More")}
        more={[
          { label: pickLang("비교 설정", "Comparison settings"), icon: SlidersHorizontal, opensPanel: true, onSelect: () => openTuckedFold("anchor-lab-settings") },
          { label: pickLang("캐릭터 만들기", "Make a character"), icon: UserRound, to: "/studio/assets/characters/new" },
        ]}
      />
      <PageExtra>
        <p className="m-0 text-sm font-bold text-fg">{t("anchorLab.header.title")} · {t("anchorLab.header.eyebrow")}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{t("anchorLab.header.lead")}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{t("anchorLab.candidates.lead")}</p>
        <AnchorLimitsNotice />
      </PageExtra>

      <details id="anchor-lab-settings" open={sharedPreset} className={cn(TUCKED_FOLD, "mt-4 rounded-2xl border border-line bg-card px-4")}>
        <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-fg">
          {pickLang("비교 설정", "Comparison settings")}
        </summary>
        <section
          data-testid="anchor-lab-rea-identity-lock-bar"
          aria-label={pickLang("캐릭터 일관성 앵커 잠금 워크벤치", "Character Identity Lock Workbench")}
          className="mb-4 border-t border-line pt-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-xs font-semibold text-accent">
              {pickLang("캐릭터 앵커 잠금 · 일관성 가드", "CHARACTER IDENTITY LOCK · CONSISTENCY GUARD")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2">
                KomikoAI · Dashtoon · Scenario · Midjourney --cref
              </span>
              <button
                type="button"
                data-testid="anchor-lab-copy-link"
                onClick={() => {
                  const href = buildAnchorLabShareHref(
                    window.location.origin,
                    window.location.pathname,
                    anglePreset,
                    driftGuard,
                  );
                  void navigator.clipboard?.writeText?.(href);
                  setCopiedPresetLink(true);
                }}
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:border-accent/60 hover:text-fg"
              >
                {copiedPresetLink
                  ? pickLang("프리셋 링크 복사됨", "Preset link copied")
                  : pickLang("프리셋 링크 복사", "Copy preset link")}
              </button>
              <button
                type="button"
                data-testid="anchor-lab-export-csv"
                onClick={() =>
                  downloadAnchorLabPresetsCsv({
                    activeAngle: anglePreset,
                    activeGuard: driftGuard,
                    frameCount: builder.frames.length,
                    shotCount: shots.frames.length,
                    isKo,
                  })
                }
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:border-accent/60 hover:text-fg"
              >
                {pickLang("앵커 가드 규격 CSV", "Anchor Guard CSV")}
              </button>
            </div>
          </div>
          <AnchorTurnaroundRadarSvg
            anglePreset={anglePreset}
            driftGuard={driftGuard}
            frameCount={builder.frames.length}
            shotCount={shots.frames.length}
            isKo={isKo}
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("앵글 시트:", "Angle Preset:")}
            </span>
            {ANCHOR_ANGLE_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`anchor-lab-rea-angle-${item.id}`}
                aria-pressed={anglePreset === item.id}
                onClick={() => setAnglePreset(item.id)}
                className={
                  anglePreset === item.id
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("드리프트 가드:", "Drift Guard:")}
            </span>
            {ANCHOR_DRIFT_GUARDS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`anchor-lab-rea-drift-${item.id}`}
                aria-pressed={driftGuard === item.id}
                onClick={() => setDriftGuard(item.id)}
                className={
                  driftGuard === item.id
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            ))}
          </div>
          <p
            data-testid="anchor-lab-rea-status"
            aria-live="polite"
            className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2"
          >
            {pickLang(
              `앵글: ${activeAngle.ko} (${anglePreset}) · 가드: ${activeDrift.ko} (${driftGuard}) · 기준 유사도 cos=${activeAngle.sim}`,
              `Angle: ${activeAngle.en} (${anglePreset}) · Guard: ${activeDrift.en} (${driftGuard}) · Target similarity cos=${activeAngle.sim}`,
            )}
          </p>
        </section>
      </details>

      {/* 세 단계를 모두 그려 두고 하나만 보인다. 오가도 넣은 그림과 적은 글이 남는다. */}
      <div className="mt-5">
        <div hidden={step !== "set"}><AnchorSetPanel builder={builder} previewUrls={anchorPreviewUrls} /></div>
        <div hidden={step !== "compare"}>
          <AnchorCandidatePanel
            candidates={candidates}
            frames={builder.frames}
            anchorPreviewUrls={anchorPreviewUrls}
            rightsConfirmed={builder.rightsConfirmed}
          />
        </div>
        <div hidden={step !== "export"}><AnchorExportPanel builder={builder} shots={shots} exporter={exporter} /></div>
      </div>
      <SectionTabsFooter
        label={pickLang("이전·다음 순서", "Previous and next step")}
        tabs={steps}
        active={step}
        onSelect={(id) => {
          setStep(id);
          window.scrollTo?.({ top: 0 });
        }}
        previousLabel={pickLang("이전", "Previous")}
        nextLabel={pickLang("다음", "Next")}
      />
    </Container>
  );
}
