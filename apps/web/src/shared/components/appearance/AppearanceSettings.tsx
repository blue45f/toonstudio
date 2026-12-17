import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from "lucide-react";
import { useId, useState } from "react";

import { CreatorExperienceModeSwitch } from "@/shared/components/CreatorExperienceModeSwitch";
import { useI18n } from "@/shared/lib/i18n";
import { useTheme } from "@/shared/lib/theme";
import {
  readWorkspaceSceneArtEnabled, setWorkspaceSceneArtEnabled,
} from "@/shared/lib/workspace-scene-art";
import { getThemeSceneAsset } from "@/shared/lib/theme-scene-assets";
import {
  BRAND_DARK_THEME, THEME_PRESETS, getThemePreset, resolveDesignTheme,
  type AppearanceScope, type ThemeGroup,
} from "@/shared/lib/theme-presets";

const GROUPS: readonly ThemeGroup[] = ["signature", "classic", "accessibility"];

export function AppearanceSettings({ initialScope = "site" }: { initialScope?: AppearanceScope }) {
  const [scope, setScope] = useState<AppearanceScope>(initialScope);
  const id = useId();
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const preference = useTheme((state) => state.preference);
  const studioPreference = useTheme((state) => state.studioPreference);
  const setPreference = useTheme((state) => state.setPreference);
  const setStudioPreference = useTheme((state) => state.setStudioPreference);
  const resetScope = useTheme((state) => state.resetScope);
  const storageAvailable = useTheme((state) => state.storageAvailable);
  const systemDark = useTheme((state) => state.systemDark);
  const systemContrast = useTheme((state) => state.systemContrast);
  const selected = scope === "studio" ? studioPreference : preference;
  const resolvedTheme = resolveDesignTheme(
    { preference, studioPreference }, scope, systemDark, systemContrast,
  );
  const resolvedPreset = getThemePreset(resolvedTheme);
  const resolvedLabel = korean ? resolvedPreset.ko : resolvedPreset.en;
  // 씬 아트 전경 배경은 기본 끔(opt-in) — BLUEPRINT §6.3 "조용한 스펙터클".
  const [sceneArtEnabled, setSceneArtEnabled] = useState<boolean>(() => readWorkspaceSceneArtEnabled());
  const [failedSceneSrcs, setFailedSceneSrcs] = useState<ReadonlySet<string>>(() => new Set());
  const markSceneFailed = (src: string) => {
    setFailedSceneSrcs((current) => {
      if (current.has(src)) return current;
      const next = new Set(current);
      next.add(src);
      return next;
    });
  };
  const studioDiverged = studioPreference !== "inherit";
  const studioResolvedLabel = (() => {
    const preset = getThemePreset(resolveDesignTheme(
      { preference, studioPreference }, "studio", systemDark, systemContrast,
    ));
    return korean ? preset.ko : preset.en;
  })();
  const quickToggleLabel = resolvedPreset.mode === "dark"
    ? (korean ? "밝은 화면으로 전환" : "Switch to Light")
    : (korean ? "어두운 화면으로 전환" : "Switch to Dark");
  const toggleSceneArt = (enabled: boolean) => {
    setWorkspaceSceneArtEnabled(enabled);
    setSceneArtEnabled(enabled);
  };
  const choose = (value: typeof preference) => {
    if (scope === "studio") setStudioPreference(value);
    else setPreference(value);
  };
  const toggleBrightness = () => choose(resolvedPreset.mode === "dark" ? "light" : BRAND_DARK_THEME);
  const groupCopy = {
    signature: {
      title: korean ? "시그니처 테마" : "Signature themes",
      description: korean ? "이미지 색감과 배경 모션까지 함께 바뀌어요." : "Artwork treatment and ambient motion change together.",
    },
    classic: {
      title: korean ? "클래식 작업실" : "Classic workspaces",
      description: korean ? "오래 집중하기 좋은 익숙하고 안정적인 팔레트예요." : "Familiar, steady palettes made for long sessions.",
    },
    accessibility: {
      title: korean ? "접근성" : "Accessibility",
      description: korean ? "더 선명한 경계와 가독성을 먼저 챙겨요." : "Prioritises stronger boundaries and legibility.",
    },
  } as const;

  return (
    <div className="appearance-settings">
      <section className="appearance-experience-mode" aria-labelledby={`${id}-experience`}>
        <div>
          <h3 id={`${id}-experience`}>{korean ? "홈 경험" : "Home experience"}</h3>
          <p>{korean ? "지금 홈을 그대로 쓰거나 협업 공간 중심의 Virtual Studio 홈으로 바꿔요. 기능과 데이터는 똑같이 이어져요." : "Keep the current home or switch to the collaboration-first Virtual Studio home. Both views share the same tools and data."}</p>
        </div>
        <CreatorExperienceModeSwitch />
      </section>
      <section className="appearance-experience-mode" aria-labelledby={`${id}-scene-art`}>
        <div>
          <h3 id={`${id}-scene-art`}>{korean ? "작업공간 배경 아트" : "Workspace background art"}</h3>
          <p>{korean ? "작업공간 배경에 테마 씬 아트를 옅게 깔아요. 기본은 꺼져 있고, 켜도 집중 화면에서는 보이지 않아요. 움직임 없이 멈춘 그림으로만 보여요." : "Lays theme scene art faintly behind the workspace. Off by default; focused views never show it, and it stays still with no motion."}</p>
        </div>
        <label className="appearance-option-row">
          <input type="checkbox" checked={sceneArtEnabled} onChange={(event) => toggleSceneArt(event.target.checked)} />
          <span>{korean ? "배경 아트 켜기" : "Show background art"}</span>
        </label>
      </section>
      <div className="appearance-scope" role="group" aria-label={korean ? "테마 적용 범위" : "Theme scope"}>
        {(["site", "studio"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)}>
            {value === "site" ? korean ? "사이트" : "Site" : korean ? "스튜디오" : "Studio"}
          </button>
        ))}
      </div>
      <div className="appearance-current" aria-live="polite" aria-atomic="true">
        <span>{korean ? "현재 적용" : "Applied now"}</span>
        <strong>{resolvedLabel}</strong>
        <small>{selected === "system"
          ? korean ? "OS의 밝기와 고대비 설정을 자동으로 따라요." : "Automatically follows the OS color and contrast preferences."
          : scope === "studio" && selected === "inherit"
            ? korean ? "사이트 테마를 그대로 써요." : "Uses the current site theme."
            : resolvedTheme === "contrast"
              ? korean ? "최대 가독성" : "Maximum legibility"
              : resolvedPreset.mode === "light"
                ? korean ? "밝은 화면" : "Light appearance"
                : korean ? "어두운 화면" : "Dark appearance"}</small>
        <button
          type="button"
          data-testid="appearance-quick-brightness-toggle"
          onClick={toggleBrightness}
          className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg [word-break:keep-all] hover:border-accent hover:bg-raised"
        >
          {resolvedPreset.mode === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          <span>{quickToggleLabel}</span>
        </button>
      </div>
      {studioDiverged && (
        <div className="appearance-experience-mode" data-testid="appearance-scope-sync-notice">
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {korean
              ? `스튜디오가 별도 테마(${studioResolvedLabel})로 설정되어 있어 사이트와 이동할 때 화면 분위기가 달라져요.`
              : `Studio uses a separate theme (${studioResolvedLabel}), so the palette changes when switching between site and Studio.`}
          </p>
          <button
            type="button"
            className="min-h-11 shrink-0 rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
            onClick={() => setStudioPreference("inherit")}
          >
            {korean ? "전체 테마 하나로 맞추기" : "Sync site & Studio"}
          </button>
        </div>
      )}
      <p id={`${id}-hint`} className="appearance-hint">
        {scope === "studio"
          ? korean ? "스튜디오 도구와 패널에만 적용해요. 원고와 브러시 색상, 내보내기 결과는 바뀌지 않아요." : "Changes Studio tools and panels only. Artwork, brush colors and exported files stay unchanged."
          : korean ? "사이트 기본 테마예요. 공개 화면의 이미지 연출과 모션도 테마에 맞춰 바뀌어요." : "The site's default theme. Public artwork treatment and motion adapt to it too."}
      </p>
      <fieldset aria-describedby={`${id}-hint`}>
        <legend className="sr-only">{korean ? "디자인 테마 선택" : "Choose a design theme"}</legend>
        <div className="appearance-preferences">
          {scope === "studio" && (
            <label className="appearance-option-row">
              <input type="radio" name={`${id}-theme`} checked={selected === "inherit"} onChange={() => setStudioPreference("inherit")} />
              <span>{korean ? "사이트와 동일" : "Use site theme"}</span>
            </label>
          )}
          <label className="appearance-option-row">
            <input type="radio" name={`${id}-theme`} checked={selected === "system"} onChange={() => choose("system")} />
            <Monitor size={16} aria-hidden />
            <span className="appearance-option-copy">
              <span>{korean ? "시스템 설정 따르기" : "Follow system appearance"}</span>
              <small>{korean ? "라이트·다크 감지, OS 고대비 감지 시 어두운 고대비로 전환돼요" : "Detects light/dark; OS high contrast switches to dark high contrast"}</small>
            </span>
          </label>
        </div>
        <div className="appearance-theme-groups">
          {GROUPS.map((group) => {
            const copy = groupCopy[group];
            const presets = THEME_PRESETS.filter((preset) => preset.group === group);
            return (
              <section className="appearance-theme-group" data-theme-group={group} key={group} aria-labelledby={`${id}-${group}`}>
                <header className="appearance-theme-group-heading">
                  <h3 id={`${id}-${group}`}>{group === "signature" && <Palette size={15} aria-hidden="true" />}{copy.title}</h3>
                  <p>{copy.description}</p>
                </header>
                <div className="appearance-grid">
                  {presets.map((preset) => {
                    const label = korean ? preset.ko : preset.en;
                    const scene = getThemeSceneAsset(preset.id);
                    const sceneFailed = failedSceneSrcs.has(scene.src);
                    return (
                      <label
                        className="appearance-card"
                        key={preset.id}
                        data-selected={selected === preset.id}
                        data-featured={preset.group === "signature" || undefined}
                        data-theme-mode={preset.mode}
                        data-theme-contrast={preset.id === "contrast" ? "enhanced" : undefined}
                      >
                        <input className="sr-only" type="radio" name={`${id}-theme`} aria-label={label}
                          checked={selected === preset.id} onChange={() => choose(preset.id)} />
                        <span className="appearance-preview" data-appearance-preview={preset.id} aria-hidden="true">
                          {!sceneFailed && (
                            <img
                              className="appearance-preview-scene"
                              src={scene.src}
                              width={1200}
                              height={800}
                              loading="lazy"
                              decoding="async"
                              alt=""
                              onError={() => markSceneFailed(scene.src)}
                            />
                          )}
                          <span className="appearance-preview-toolbar"><i /><i /><i /></span>
                          <span className="appearance-preview-rail"><i /><i /><i /></span>
                          <span className="appearance-preview-paper"><i /><i /><i /></span>
                          <span className="appearance-preview-panel"><i /><i /><i /></span>
                          <span className="appearance-preview-art" data-motif={preset.motif}><i /><i /><i /><i /></span>
                        </span>
                        <span className="appearance-card-title">
                          <span>
                            {label}
                            {preset.group === "signature" && <small>{korean ? "시그니처" : "Signature"}</small>}
                            <small className="appearance-card-mode">{preset.id === "contrast"
                              ? korean ? "어두움 · 최대 대비" : "Dark · maximum contrast"
                              : preset.mode === "light"
                                ? korean ? "밝음" : "Light"
                                : korean ? "어두움" : "Dark"}</small>
                          </span>
                          {selected === preset.id && <Check size={16} aria-hidden />}
                        </span>
                        <span className="appearance-card-description">{korean ? preset.descriptionKo : preset.descriptionEn}</span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </fieldset>
      <div className="appearance-footer">
        <p role="status">{storageAvailable
          ? korean ? "선택 즉시 적용 · 이 브라우저에 자동 저장" : "Applied immediately · saved in this browser"
          : korean ? "브라우저 저장이 막혀 있어 이번 세션에만 적용돼요." : "Browser storage is unavailable. Applied for this session only."}</p>
        <button type="button" onClick={() => resetScope(scope)}>
          <RotateCcw size={14} aria-hidden />
          {korean ? "기본값 복원" : "Restore default"}
        </button>
      </div>
    </div>
  );
}
