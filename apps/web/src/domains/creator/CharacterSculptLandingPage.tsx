import { SITE_URL } from "@toonstudio/contracts/business";
import { Download, Link2 } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";

import {
  buildCharacterShaperSpecCsv,
  downloadCharacterShaperCsv,
  parseShaperLandingSectionParam,
  type ShaperLandingSection,
} from "./character-platform/sculpt-workspace/landing/character-studio-landing-csv";
import {
  CHARACTER_SHAPER_LANDING_PATH,
  probeCharacterShaperWebGl,
} from "./character-platform/sculpt-workspace/character-sculpt-entry";
import { CharacterShaperLandingClosing } from "./character-platform/sculpt-workspace/landing/CharacterSculptLandingClosing";
import { CharacterShaperLandingFaq } from "./character-platform/sculpt-workspace/landing/CharacterSculptLandingFaq";
import { CharacterShaperLandingGuide } from "./character-platform/sculpt-workspace/landing/CharacterSculptLandingGuide";
import { CharacterShaperLandingHero } from "./character-platform/sculpt-workspace/landing/CharacterSculptLandingHero";
import { CharacterShaperLandingSteps } from "./character-platform/sculpt-workspace/landing/CharacterSculptLandingSteps";
import { useCharacterShaperEditorEntry } from "./character-platform/sculpt-workspace/landing/use-character-sculpt-editor-entry";
import { CharacterSculptCraftHeroStrip } from "./character-platform/CharacterSculptCraftHeroStrip";

import "./scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { copyText } from "@/shared/lib/copy-text";
import { getActiveI18nLocale, useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";

// 캐릭터 셰이퍼 워크벤치 진입(/studio/assets/characters/new, /shaper 별칭).
// 기본 진입과 예전 편집기 링크는 같은 Studio 원고에서 캐릭터를 만들고 배치한다.
// `?guide=1` / `#how-to`로 들어온 사용자는 가이드를 먼저 본다.

const SHAPER_PATH = CHARACTER_SHAPER_LANDING_PATH;

const LazyStudioCharacterShaperUnifiedPanel = lazyRetry(
  () =>
    import("./character-platform/silhouette-audit/StudioCharacterSculptUnifiedPanel").then((module) => ({
      default: module.StudioCharacterShaperUnifiedPanel,
    })),
  "StudioCharacterShaperUnifiedPanel",
);

export function CharacterShaperLandingPage() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const editor = useCharacterShaperEditorEntry();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSection = parseShaperLandingSectionParam(
    searchParams.get("section"),
    typeof window !== "undefined" ? window.location.hash : "",
  );
  const [unifiedWorkbenchOpen, setUnifiedWorkbenchOpen] = useState(
    () => activeSection === "quick-setup",
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const webglStatus = useMemo(() => {
    if (!editor.editorOpen || editor.webglBlocked) return null;
    return probeCharacterShaperWebGl();
  }, [editor.editorOpen, editor.webglBlocked]);

  const showEditor = editor.editorOpen && !editor.webglBlocked && webglStatus !== "unsupported";

  const handleCloseEditor = () => {
    editor.close();
  };

  const syncSectionParam = (nextSection: ShaperLandingSection) => {
    if (nextSection === activeSection) return;
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextSection === "none") next.delete("section");
        else next.set("section", nextSection);
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyStudioLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}${SHAPER_PATH}${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const shaperTitle = bt("3D 캐릭터 작업실", "3D Character Studio");
  const shaperDescription = bt(
    "프리셋으로 3D 웹툰 캐릭터를 만들고, 사진이나 웹캠으로 포즈를 잡은 뒤, 모델 위에 직접 그려 투명 PNG와 레이어 PSD로 컷에 넣는 브라우저 도구예요. 설치하지 않고 스튜디오에서 바로 열 수 있어요.",
    "Create 3D webtoon characters from presets, pose them with photos or a webcam, draw directly on the model, and drop them into your panels as transparent PNGs and layered PSDs — right in the studio, no installation.",
  );
  const socialTitle = bt("3D 캐릭터 작업실 · 툰스튜디오", "3D Character Studio · ToonStudio");

  useDocumentTitle(shaperTitle);
  useMetaDescription(shaperDescription);
  usePageSocialMeta({
    canonicalPath: SHAPER_PATH,
    title: socialTitle,
    description: shaperDescription,
  });
  useJsonLd({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: socialTitle,
    url: `${SITE_URL}${SHAPER_PATH}`,
    description: shaperDescription,
    inLanguage: localize("ko", "en"),
    isPartOf: { "@type": "WebSite", name: bt("툰스튜디오", "ToonStudio"), url: SITE_URL },
    mainEntity: {
      "@type": "SoftwareApplication",
      name: shaperTitle,
      applicationCategory: "DesignApplication",
      operatingSystem: "Web",
      browserRequirements: bt("WebGL을 지원하는 최신 브라우저", "A modern browser with WebGL support"),
      url: `${SITE_URL}${SHAPER_PATH}`,
    },
  });

  if (showEditor) return <Navigate replace to={editor.canvas} />;

  return (
    <div className="studio-character-guide pb-16 sm:pb-0">
      <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6">
        <SiteContextualSubNav pathnameOverride="/studio/assets/characters/new" />
      </div>
      <CharacterShaperLandingHero
        editor={{ ...editor, webglBlocked: editor.webglBlocked || webglStatus === "unsupported", close: handleCloseEditor }}
      />
      <CharacterShaperLandingSteps />
      <CharacterSculptCraftHeroStrip />
      <section className="mx-auto max-w-7xl space-y-4 px-4 pb-6 pt-4 sm:px-6">
        <SurfaceTelemetryAudioHud
          testId="character-sculpt-telemetry-hud"
          audioButtonTestId="character-sculpt-telemetry-audio-btn"
          locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
          title={bt("3D 캐릭터 작업실 파이프라인 구성", "3D character studio pipeline readiness")}
          summaryBadge={webglStatus === "unsupported" || editor.webglBlocked ? bt("WebGL 점검 필요", "Check WebGL") : bt("브라우저 즉시 실행", "Zero-install WebGL")}
          segments={[
            { id: "steps", label: bt("제작 단계", "Workflow steps"), value: 5, tone: "accent" },
            { id: "exports", label: bt("출고 포맷", "Layer formats"), value: 2, tone: "good" },
            { id: "quick", label: bt("빠른 초안 도구", "Quick setup"), value: unifiedWorkbenchOpen || activeSection === "quick-setup" ? 1 : 0, tone: "cool" },
          ]}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopyStudioLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors hover:bg-raised"
          >
            <Link2 size={14} aria-hidden="true" />
            {copiedLink
              ? bt("작업실 링크 복사됨", "Copied studio link")
              : bt("작업실 링크 복사", "Copy studio link")}
          </button>
          <button
            type="button"
            onClick={() =>
              downloadCharacterShaperCsv(
                "toonstudio-character-studio-spec.csv",
                buildCharacterShaperSpecCsv(),
              )
            }
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors hover:bg-raised"
          >
            <Download size={14} aria-hidden="true" />
            {bt("입출력 규격표 CSV", "Export pipeline spec CSV")}
          </button>
        </div>
        <details
          data-testid="character-shaper-guide-disclosure"
          open={activeSection === "guide"}
          onToggle={(event) => {
            if (event.currentTarget.open) syncSectionParam("guide");
            else if (activeSection === "guide") syncSectionParam("none");
          }}
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold text-fg [word-break:keep-all]">
            <span>{bt("기능 · 5단계 사용법 · 학습 · 조작법 가이드", "Features, 5-step guide, tutorials & controls")}</span>
          </summary>
          <div className="mt-4 border-t border-line pt-4">
            <CharacterShaperLandingGuide />
          </div>
        </details>
        <details
          data-testid="character-shaper-faq-disclosure"
          open={activeSection === "faq"}
          onToggle={(event) => {
            if (event.currentTarget.open) syncSectionParam("faq");
            else if (activeSection === "faq") syncSectionParam("none");
          }}
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold text-fg [word-break:keep-all]">
            <span>{bt("지원 범위 · 한계 · 자주 묻는 질문", "Scope, limits & FAQ")}</span>
          </summary>
          <div className="mt-4 border-t border-line pt-4">
            <CharacterShaperLandingFaq />
          </div>
        </details>
      </section>
      <CharacterShaperLandingClosing editor={editor} />

      <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6">
        <details
          data-testid="studio-character-shaper-unified-disclosure"
          open={unifiedWorkbenchOpen || activeSection === "quick-setup"}
          className="rounded-2xl border border-line bg-panel p-4"
          onToggle={(event) => {
            const nextOpen = event.currentTarget.open;
            setUnifiedWorkbenchOpen(nextOpen);
            if (nextOpen) syncSectionParam("quick-setup");
            else if (activeSection === "quick-setup") syncSectionParam("none");
          }}
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold text-fg">
            <span className="min-w-0 [word-break:keep-all]">
              {bt(
                "체형과 손 포즈 초안 만들기",
                "Draft body proportions and hand poses",
              )}
            </span>
          </summary>
          {unifiedWorkbenchOpen || activeSection === "quick-setup" ? (
            <div className="mt-4 border-t border-line pt-4">
              <Suspense
                fallback={
                  <div className="rounded-xl border border-line bg-card p-4 text-xs text-fg-2">
                    {bt(
                      "3D 캐릭터 빠른 설정 도구를 불러오는 중이에요.",
                      "Loading the quick 3D character setup workbench.",
                    )}
                  </div>
                }
              >
                <LazyStudioCharacterShaperUnifiedPanel showInternalAudit={searchParams.get("internalAudit") === "1"} />
              </Suspense>
            </div>
          ) : null}
        </details>
      </section>

    </div>
  );
}
