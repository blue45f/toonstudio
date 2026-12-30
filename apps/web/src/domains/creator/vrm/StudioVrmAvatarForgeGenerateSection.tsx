import { ChevronDown, Download, SlidersHorizontal, UserPlus } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { StudioVrmWebtoonSettings } from "./StudioVrmWebtoonSettings";
import { editedWebtoonExpressions, studioWebtoonCharacter, type StudioWebtoonOptions } from "./studio-vrm-webtoon-preset";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";
import { avatarForgeAppearanceSignature, readAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { useAvatarForgeNames } from "./studio-vrm-avatar-forge-names-i18n";
import { useAvatarGenerateText, WRAP_UNLESS_KOREAN } from "./studio-vrm-avatar-generate-i18n";
import {
  avatarGenerateCustomExpressionName,
  avatarGenerateStyleName,
  useAvatarGenerateNames,
} from "./studio-vrm-avatar-generate-names-i18n";
import { useAvatarGenerateReason } from "./studio-vrm-avatar-generate-reasons-i18n";
import { StudioVrmExportError } from "./studio-vrm-export-error";
import {
  createStudioVrmExportProfileStore,
  type StudioVrmExportProfileStore,
} from "./studio-vrm-export-profile-store";
import {
  createStudioVrmGenerateExportMetaDraft,
  inspectStudioVrmThumbnailBytes,
  STUDIO_VRM_THUMBNAIL_MAX_BYTES,
  STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
  studioVrmExportProfileFromDraft,
  studioVrmGenerateFileName,
  validateStudioVrmGenerateExportMeta,
  type StudioVrmGenerateExportMetaDraft,
  type StudioVrmGenerateExportMetaIssue,
  type StudioVrmThumbnailImage,
} from "./studio-vrm-generate-export-meta";
import {
  countStudioVrmEditedExpressions,
  STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS,
} from "./studio-vrm-generate-expressions";
import {
  countStudioVrmHairSwayScopes,
  matchStudioVrmHairSwayPreset,
  resolveStudioVrmHairSwayScope,
  studioVrmHairSwayTakesBones,
} from "./studio-vrm-generate-hair-sway";
import { generateStudioVrmCharacter, type StudioVrmGenerateResult } from "./studio-vrm-generate-mcp";
import { resolveStudioVrmSkirtParam } from "./studio-vrm-generate-outfit";
import {
  createStudioVrmGenerateRecipe,
  exportStudioVrmFromGenerateRecipe,
  listStudioVrmGenerateHairSwayChains,
} from "./studio-vrm-generate-recipe";
import {
  rasterizeStudioVrmSvgThumbnail,
  squareStudioVrmThumbnailImage,
  studioVrmThumbnailDataUrl,
} from "./studio-vrm-generate-thumbnail";
import { formatStudioVrmHeadUnits, resolveStudioVrmProportionMetrics } from "./studio-vrm-proportion-core";
import { resolveStudioVrmGenerateSkirtPlan } from "./studio-vrm-generate-skirt-rig";
import { describeStudioVrmAvatarForgeState, StudioVrmAvatarForgePreview } from "./StudioVrmAvatarForgePreview";
import {
  StudioVrmGenerateExportInfoForm,
  type StudioVrmExportProfileStatus,
  type StudioVrmThumbnailMode,
} from "./StudioVrmGenerateExportInfoForm";
import { StudioVrmGenerateExpressionEditor } from "./StudioVrmGenerateExpressionEditor";
import { StudioVrmGenerateHairSwayControls } from "./StudioVrmGenerateHairSwayControls";
import { StudioVrmGenerateOutfitControls } from "./StudioVrmGenerateOutfitControls";
import { StudioVrmGenerateThumbnailShot, type StudioVrmThumbnailExpressionOption } from "./StudioVrmGenerateThumbnailShot";

import type { AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { StudioVrmExportMeta } from "./studio-vrm-export-vrm-extension";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";

type GenerateOption = "expressions" | "hairSway" | "outfit" | "exportInfo";


type GeneratedVrm = {
  readonly result: Extract<StudioVrmGenerateResult, { status: "ok" }>;
  readonly name: string;
  readonly fileName: string;
};

function OptionDisclosure({
  id,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  readonly id: GenerateOption;
  readonly title: string;
  readonly summary: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const regionId = `${useId()}-${id}`;
  return (
    <div className="rounded-xl border border-line bg-card/55" data-studio-vrm-generate-option={id}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        className="flex min-h-11 w-full items-center gap-2 px-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onClick={onToggle}
      >
        <span className={`min-w-0 flex-1 truncate text-xs font-semibold text-fg-2 ${WRAP_UNLESS_KOREAN}`}>{title}</span>
        <span className={`max-w-[55%] shrink-0 truncate text-xs font-medium text-fg-3 ${WRAP_UNLESS_KOREAN} [&:not(:lang(ko))]:line-clamp-2`}>{summary}</span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 text-fg-3 motion-safe:transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div id={regionId} role="region" aria-label={title} className="border-t border-line/60 p-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export interface StudioVrmAvatarForgeGenerateSectionProps {
  readonly state: AvatarForgeState;
  /**
   * 조형 대상(불러온 모델)의 신원. 바뀌면 조형이 새로 시작되므로 캐릭터마다 다른 입력(이름·버전·참조·
   * 직접 고른 썸네일)을 비운다. 제작자·연락처·이용 조건은 작가 단위라 그대로 둔다.
   */
  readonly sessionKey?: string;
  /** 헤어 실루엣을 직접 고르지 않았을 때만 순정 상태를 기본 스타일로 바꿔 생성한다. */
  readonly allowDefaultPreset: boolean;
  /** 캐릭터 작업실에서는 생성한 인물을 바로 등록하고 파일 내보내기는 생성 후에만 제공한다. */
  readonly libraryMode?: boolean;
  readonly onGeneratingChange?: (busy: boolean) => void;
  readonly disabled?: boolean;
  readonly onChange: (state: AvatarForgeState) => void;
  readonly onGeneratedFile?: (file: File) => void;
  /** 테스트·호스트가 저장소를 주입할 수 있다. 생략하면 Studio 로컬 SQLite 를 쓴다. */
  readonly exportProfileStore?: StudioVrmExportProfileStore;
}

/**
 * 조형 패널의 "새 VRM 캐릭터" 구역. 조형 상태를 레시피로 휴머노이드 VRM 을 만들고, VRoid Studio 의
 * 내보내기 흐름처럼 표정·헤어 흔들림·아바타 정보(이용 조건·썸네일)를 정한 뒤 내보낸다.
 */
export function StudioVrmAvatarForgeGenerateSection({
  state,
  sessionKey,
  libraryMode = false,
  onGeneratingChange,
  allowDefaultPreset,
  disabled = false,
  onChange,
  onGeneratedFile,
  exportProfileStore,
}: StudioVrmAvatarForgeGenerateSectionProps) {
  const text = useAvatarGenerateText();
  const names = useAvatarGenerateNames();
  const forgeNames = useAvatarForgeNames();
  const reasonText = useAvatarGenerateReason();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [portrait, setPortrait] = useState<StudioWebtoonOptions>({});
  const [generated, setGenerated] = useState<GeneratedVrm | null>(null);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);
  const [generateBusy, setGenerateBusy] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [openOption, setOpenOption] = useState<GenerateOption | null>(null);
  const [draft, setDraft] = useState<StudioVrmGenerateExportMetaDraft>(() =>
    createStudioVrmGenerateExportMetaDraft({ avatarName: "" }));
  const [nameEdited, setNameEdited] = useState(false);
  const [customized, setCustomized] = useState(false);
  const [issues, setIssues] = useState<readonly StudioVrmGenerateExportMetaIssue[]>([]);
  const [profileStatus, setProfileStatus] = useState<StudioVrmExportProfileStatus>("loading");
  // 제작자 정보를 이 기기에 기억할지. 기억한 정보를 지우면 함께 꺼져 다음 생성에서 다시 저장하지 않는다.
  const [rememberProfile, setRememberProfile] = useState(true);
  const [thumbnailMode, setThumbnailMode] = useState<StudioVrmThumbnailMode>("auto");
  const [customThumbnail, setCustomThumbnail] = useState<{
    readonly image: StudioVrmThumbnailImage;
    readonly fileName: string;
  } | null>(null);
  const [thumbnailError, setThumbnailError] = useState<string | null>(null);
  // 자동 썸네일 촬영: 고른 표정과 미리 찍은 사진. 사진은 찍을 때의 레시피·표정과 함께 두고, 둘 다 같을 때만 쓴다.
  const [thumbnailExpression, setThumbnailExpression] = useState("neutral");
  const [thumbnailShot, setThumbnailShot] = useState<{
    readonly recipe: object;
    readonly expression: string;
    readonly image: StudioVrmThumbnailImage;
    readonly url: string;
  } | null>(null);
  const [thumbnailShotBusy, setThumbnailShotBusy] = useState(false);
  const [thumbnailShotFailed, setThumbnailShotFailed] = useState(false);
  const [seenSessionKey, setSeenSessionKey] = useState(sessionKey);
  if (seenSessionKey !== sessionKey) {
    // 렌더 중에 이전 값과 비교해 바로 비운다. 효과로 미루면 이전 캐릭터의 이름이 한 번 그려진다.
    setSeenSessionKey(sessionKey);
    setPortrait({});
    setNameEdited(false);
    setDraft((current) => createStudioVrmGenerateExportMetaDraft({
      avatarName: "",
      profile: studioVrmExportProfileFromDraft(current),
    }));
    setIssues([]);
    setThumbnailMode((mode) => (mode === "file" ? "auto" : mode));
    setCustomThumbnail(null);
    setThumbnailError(null);
    setUnavailableMessage(null);
  }
  const previewRef = useRef<HTMLSpanElement | null>(null);
  const touchedRef = useRef(false);
  const store = useMemo(
    () => exportProfileStore ?? createStudioVrmExportProfileStore(),
    [exportProfileStore],
  );

  // 기억해 둔 제작자 정보를 한 번 불러온다. 그 사이 작가가 폼을 고쳤다면 작가의 입력이 이긴다.
  useEffect(() => {
    let cancelled = false;
    void store.load().then((profile) => {
      if (cancelled) return;
      // 불러오기 전에 작가가 이미 폼을 고쳤다면 기억한 값을 덮어쓰지 않는다(다음 생성 때 새 값으로 바뀐다).
      if (!profile || touchedRef.current) {
        setProfileStatus("none");
        return;
      }
      setProfileStatus("remembered");
      setDraft((current) => ({ ...current, ...profile }));
      setCustomized(true);
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  // 폼을 칠 때마다 레시피를 새로 만들면 미리보기·묶음 계산이 매번 새 상태를 받는다. 조형이 바뀔 때만 만든다.
  const character = useMemo(() => ({
    presetId: state.presetId,
    allowDefaultPreset,
    ...(libraryMode ? studioWebtoonCharacter(state, portrait) : { state }),
  }), [state, libraryMode, portrait, allowDefaultPreset]);
  const previewRecipe = useMemo(() => createStudioVrmGenerateRecipe(character, "srgb", "scalp"), [character]);
  // 흔들리는 가닥은 외형으로만 정해진다. 표정·흔들림만 바꿀 때는 외형 서명이 같아 다시 세우지 않는다.
  const swayAppearanceKey = avatarForgeAppearanceSignature(previewRecipe.state);
  const swayChains = useMemo(
    () => listStudioVrmGenerateHairSwayChains(JSON.parse(swayAppearanceKey) as AvatarForgeState, true),
    [swayAppearanceKey],
  );
  // 치마 길이를 바꿀 수 있는지는 생성될 체형(비율·얼굴)으로 정해진다. 조형이 바뀔 때만 잰다.
  const skirtLengthAdjustable = useMemo(
    () => resolveStudioVrmGenerateSkirtPlan(previewRecipe.state).adjustable,
    [previewRecipe.state],
  );
  const describedPreview = describeStudioVrmAvatarForgeState(previewRecipe.state, undefined, forgeNames);
  const styleName = avatarGenerateStyleName(names, previewRecipe.presetId);
  const effectiveDraft: StudioVrmGenerateExportMetaDraft = {
    ...draft,
    avatarName: nameEdited ? draft.avatarName : styleName,
  };

  const updateDraft = (patch: Partial<StudioVrmGenerateExportMetaDraft>) => {
    touchedRef.current = true;
    if (patch.avatarName !== undefined) setNameEdited(true);
    setDraft((current) => ({ ...current, ...patch }));
    setCustomized(true);
    setIssues([]);
  };

  const toggle = (option: GenerateOption) => setOpenOption((current) => (current === option ? null : option));

  // 자동 썸네일은 생성할 캐릭터를 3D 로 정면에서 찍는다. WebGL 이 없거나 그리다 실패하면 조형 미리보기 그림을 쓴다.
  // 렌더 모듈(three·three-vrm)은 이때만 불러와 편집기 첫 로딩에 싣지 않는다.
  // 썸네일 표정: 무표정, 감정 프리셋, 그리고 VRM 에 실제로 들어가는(조정한) 커스텀 표정. 고른 커스텀 표정을
  // 지웠으면 무표정으로 찍는다.
  const thumbnailExpressions: readonly StudioVrmThumbnailExpressionOption[] = [
    { id: "neutral", label: text("shotNeutral") },
    ...STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS.filter((spec) => spec.parts.length > 1).map((spec) => ({ id: spec.name, label: names(`expression.${spec.name}`) })),
    ...(readAvatarForgeVrmAuthoring(previewRecipe.state)?.expressions?.custom ?? [])
      .filter((entry) => Object.keys(entry.delta).length > 0)
      .map((entry) => ({ id: entry.name, label: avatarGenerateCustomExpressionName(names, entry) })),
  ];
  const shotExpression = thumbnailExpressions.some((option) => option.id === thumbnailExpression) ? thumbnailExpression : "neutral";
  const canShootThumbnail = typeof WebGL2RenderingContext !== "undefined";
  const renderThumbnail = async (): Promise<StudioVrmThumbnailImage | null> => {
    if (!canShootThumbnail) return null;
    try {
      const { renderStudioVrmGenerateThumbnail } = await import("./studio-vrm-generate-render-thumbnail");
      return await renderStudioVrmGenerateThumbnail(
        () => exportStudioVrmFromGenerateRecipe(previewRecipe),
        shotExpression === "neutral" ? {} : { expression: shotExpression },
      );
    } catch {
      return null;
    }
  };
  const currentShot = thumbnailShot && thumbnailShot.recipe === previewRecipe && thumbnailShot.expression === shotExpression
    ? thumbnailShot
    : null;

  const handleThumbnailPreview = async () => {
    setThumbnailShotBusy(true);
    setThumbnailShotFailed(false);
    try {
      const image = await renderThumbnail();
      setThumbnailShot(image ? { recipe: previewRecipe, expression: shotExpression, image, url: studioVrmThumbnailDataUrl(image) } : null);
      setThumbnailShotFailed(!image);
    } finally {
      setThumbnailShotBusy(false);
    }
  };

  const resolveThumbnail = async (): Promise<StudioVrmThumbnailImage | null> => {
    if (thumbnailMode === "none") return null;
    if (thumbnailMode === "file") return customThumbnail?.image ?? null;
    if (currentShot) return currentShot.image;
    const rendered = await renderThumbnail();
    if (rendered) return rendered;
    const svg = previewRef.current?.querySelector("svg");
    return svg ? rasterizeStudioVrmSvgThumbnail(svg) : null;
  };

  const revealExportInfo = () => {
    setOpenOption("exportInfo");
    const details = detailsRef.current;
    if (!details) return;
    details.open = true;
    requestAnimationFrame(() => {
      if (!details.isConnected || !details.open) return;
      const info = details.querySelector('[data-studio-vrm-generate-option="exportInfo"]');
      const field = info?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? info?.querySelector("button");
      field?.focus();
    });
  };

  const handleGenerate = async () => {
    // "내 이미지"를 골라 놓고 이미지가 없으면 썸네일 없이 조용히 내보내지 않는다.
    if (thumbnailMode === "file" && !customThumbnail) {
      setThumbnailError(vrmGenerateStatusText(
        "studio.vrmGenerateStatus.thumbnailMissing",
        "썸네일로 쓸 이미지를 아직 고르지 않았어요. 이미지를 고르거나 자동·넣지 않음을 골라 주세요.",
      ));
      revealExportInfo();
      return;
    }
    let exportMeta: StudioVrmExportMeta | undefined;
    if (customized) {
      const validation = validateStudioVrmGenerateExportMeta(effectiveDraft);
      if (!validation.ok) {
        setIssues(validation.issues);
        revealExportInfo();
        return;
      }
      exportMeta = validation.meta;
    }
    setGenerateBusy(true);
    onGeneratingChange?.(true);
    try {
      const thumbnail = await resolveThumbnail();
      const result = await generateStudioVrmCharacter({
        ...character,
        ...(exportMeta ? { exportMeta } : { characterName: styleName }),
        ...(thumbnail ? { thumbnail } : {}),
      });
      if (result.status !== "ok") {
        setGenerated(null);
        setUnavailableMessage(result.message);
        return;
      }
      const name = exportMeta?.name ?? styleName;
      const fileName = studioVrmGenerateFileName(name);
      setUnavailableMessage(null);
      setGenerated({ result, name, fileName });
      onGeneratedFile?.(new File([result.bytes], fileName, { type: "model/gltf-binary" }));
      if (customized && rememberProfile) {
        const saved = await store.save(studioVrmExportProfileFromDraft(effectiveDraft));
        setProfileStatus(saved ? "remembered" : "memory-only");
      }
    } finally {
      setGenerateBusy(false);
      onGeneratingChange?.(false);
    }
  };

  // VRM 0.0 은 내려받을 때만 VRM 1.0 파일에서 바꾼다. 포저·라이브러리에는 계속 1.0 을 넘긴다.
  const handleExportVrm0 = async () => {
    if (!generated) return;
    let converter: typeof import("./studio-vrm-export-vrm0");
    try {
      converter = await import("./studio-vrm-export-vrm0");
    } catch {
      // 변환 모듈은 따로 받는 청크라 새 배포·오프라인이면 못 받는다. VRM 1.0 은 라이브러리에 저장되지만, 이 버튼이 쓰는
      // 생성 결과와 아바타 정보 입력은 이 화면 메모리에만 있어서 자동 새로고침(loadChunkWithReloadRecovery)으로 복구하지
      // 않고, 무엇을 하면 되는지만 알린다.
      setUnavailableMessage(vrmGenerateStatusText(
        "studio.vrmGenerateStatus.vrm0ModuleUnavailable",
        "VRM 0.0 변환 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 페이지를 새로 고쳐 주세요. 새로 고치면 VRM 을 다시 만들어야 해요.",
      ));
      return;
    }
    try {
      downloadStudioVrmFile(converter.convertStudioVrmToVrm0(generated.result.bytes), converter.studioVrm0FileName(generated.fileName));
      setUnavailableMessage(null);
    } catch (error) {
      // 변환은 결정적이라 같은 VRM 을 다시 만들어도 결과가 같다 — 1.0 파일을 쓰라고만 안내한다.
      setUnavailableMessage(
        error instanceof StudioVrmExportError
          ? error.message
          : vrmGenerateStatusText(
              "studio.vrmGenerateStatus.vrm0Unavailable",
              "VRM 0.0 파일을 만들지 못했어요. 이 캐릭터는 VRM 1.0 파일로 내려받아 주세요.",
            ),
      );
    }
  };

  const handleThumbnailFile = async (file: File) => {
    setThumbnailError(null);
    // 새로 고른 이미지가 쓸 수 없으면 이전 이미지로 몰래 내보내지 않도록 먼저 비운다.
    setCustomThumbnail(null);
    // 큰 파일은 메모리로 읽기 전에 거른다.
    if (file.size > STUDIO_VRM_THUMBNAIL_MAX_BYTES) {
      setThumbnailError(STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON);
      return;
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      setThumbnailError(vrmGenerateStatusText(
        "studio.vrmGenerateStatus.thumbnailUnreadable",
        "이미지를 읽지 못했어요. 다른 PNG·JPEG 이미지를 골라 주세요.",
      ));
      return;
    }
    const inspection = inspectStudioVrmThumbnailBytes(bytes);
    if (!inspection.ok) {
      setThumbnailError(inspection.reason);
      return;
    }
    const squared = await squareStudioVrmThumbnailImage(inspection.image);
    if (!squared) {
      setThumbnailError(vrmGenerateStatusText(
        "studio.vrmGenerateStatus.thumbnailSquareFailed",
        "정사각형으로 자르지 못했어요. 정사각형 이미지를 골라 주세요.",
      ));
      return;
    }
    setCustomThumbnail({ image: squared, fileName: file.name });
  };

  const authoring = readAvatarForgeVrmAuthoring(state);
  const expressionCount = (libraryMode ? editedWebtoonExpressions : countStudioVrmEditedExpressions)(authoring?.expressions);
  const swayPreset = matchStudioVrmHairSwayPreset(authoring?.hairSway);
  const swayGroups = countStudioVrmHairSwayScopes(authoring?.hairSway, swayChains) - (authoring?.hairSway?.global ? 1 : 0);
  // 프리셋 판정은 움직임만 보므로, 전체 충돌 반경을 바꿨다면 요약에 따로 적는다.
  const swayReach = resolveStudioVrmHairSwayScope(authoring?.hairSway, "global").hitRadius;
  // 전체 본 수도 프리셋 판정 밖이라 자동과 다르면 따로 적는다. 묶음·가닥 본 수는 위 곳 수에 들어간다.
  // 땋은 머리만 있는 헤어에는 본 수가 닿지 않으므로 적지 않는다.
  const swayBones = studioVrmHairSwayTakesBones(swayChains) ? authoring?.hairSway?.global?.bones : undefined;
  const swaySummary = [
    swayPreset ? names(`swayPreset.${swayPreset}`) : text("swayCustom"),
    ...(swayGroups > 0 ? [text("swayScopes", { count: swayGroups })] : []),
    ...(swayReach !== 1 ? [text("swayReach", { value: swayReach.toFixed(2) })] : []),
    ...(swayBones !== undefined ? [text("swayBones", { count: swayBones })] : []),
  ].join(" · ");
  const skirt = authoring?.outfit?.bottoms;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const skirtFlare = skirt ? resolveStudioVrmSkirtParam(skirt, "flare") : 0;
  const trousers = previewRecipe.webtoonStyle === "kr-webtoon-action";
  const outfitSummary = skirt
    ? [
      text("skirt"),
      skirtLengthAdjustable
        ? text("skirtLength", { value: percent(resolveStudioVrmSkirtParam(skirt, "length")) })
        : text("skirtLengthFixed"),
      ...(skirtFlare > 0 ? [text("skirtFlare", { value: percent(skirtFlare) })] : []),
    ].join(" · ")
    : text(trousers ? "trousers" : "fittedBottom");
  const usageSummary = [
    text("summaryPermission", { permission: names(`permission.${effectiveDraft.avatarPermission}`) }),
    names(`commercial.${effectiveDraft.commercialUsage}`),
    text(effectiveDraft.creditNotation === "required" ? "summaryCredit" : "summaryNoCredit"),
    text(effectiveDraft.allowRedistribution ? "summaryRedistribution" : "summaryNoRedistribution"),
    names(`modification.${effectiveDraft.modification}`),
  ].join(" · ");
  const headUnits = formatStudioVrmHeadUnits(resolveStudioVrmProportionMetrics(previewRecipe.state.proportions).headUnits);
  const headUnitsValue = /^[\d.]+/u.exec(headUnits)?.[0];

  const basicPreview = (
      <div
        data-studio-vrm-generate-preview=""
        className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3 overflow-hidden rounded-xl border border-line bg-card/70 p-2.5"
      >
        <span ref={previewRef} className="block h-20 overflow-hidden rounded-lg border border-line/70 bg-panel/60 px-1">
          <StudioVrmAvatarForgePreview
            state={previewRecipe.state}
            variant="compact"
            label={text("previewLabel", { style: styleName })}
          />
        </span>
        <span className="min-w-0 text-xs leading-relaxed text-fg-3">
          <span className="flex items-center gap-1.5">
            <span
              className="size-3 rounded-full border border-line shrink-0"
              style={{ background: previewRecipe.state.hair.baseColor }}
              aria-hidden
            />
            <span className="truncate text-xs font-semibold text-fg-2">{styleName}</span>
          </span>
          <span className="mt-0.5 block">{describedPreview.face} · {describedPreview.hair}</span>
          <span className="block">
            {headUnitsValue ? text("headUnits", { value: headUnitsValue }) : headUnits} · {describedPreview.body}
            {skirt ? ` · ${text("skirt")}` : ""}
          </span>
          <span className="mt-1 flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-full border border-line/70 shadow-inner"
              style={{ backgroundColor: previewRecipe.state.hair.baseColor }}
            />
            <span className="truncate">{text("hairColor", { color: previewRecipe.state.hair.baseColor.toUpperCase() })}</span>
          </span>
        </span>
      </div>
  );
  const settings = (
    <>
      {libraryMode ? (
        <>
          <StudioVrmWebtoonSettings open={settingsOpen} options={portrait} onChange={setPortrait}
            disabled={disabled || generateBusy} recipe={previewRecipe} expressions={thumbnailExpressions}
            name={styleName} />
          <div hidden>{basicPreview}</div>
        </>
      ) : basicPreview}
      {previewRecipe.appliedDefaultPresetId ? (
        <p
          data-studio-vrm-generate-default-preset={previewRecipe.appliedDefaultPresetId}
          className="rounded-xl border border-line bg-raised/60 px-3 py-2 text-xs leading-relaxed text-fg-3"
        >
          {text("defaultStyleBefore")} <b className="text-fg-2">{styleName}</b>{text("defaultStyleAfter")}
        </p>
      ) : null}

      <div className="space-y-1.5" data-studio-vrm-generate-options="">
        <OptionDisclosure
          id="expressions"
          title={text("expressions")}
          summary={expressionCount > 0 ? text("expressionsEdited", { count: expressionCount }) : text("expressionsDefault")}
          open={openOption === "expressions"}
          onToggle={() => toggle("expressions")}
        >
          <StudioVrmGenerateExpressionEditor
            state={state}
            previewState={previewRecipe.state}
            disabled={disabled}
            onChange={onChange}
          />
        </OptionDisclosure>
        <OptionDisclosure
          id="hairSway"
          title={text("hairSway")}
          summary={swaySummary}
          open={openOption === "hairSway"}
          onToggle={() => toggle("hairSway")}
        >
          <StudioVrmGenerateHairSwayControls
            state={state}
            previewState={previewRecipe.state}
            chains={swayChains}
            disabled={disabled}
            onChange={onChange}
          />
        </OptionDisclosure>
        <OptionDisclosure
          id="outfit"
          title={text("outfit")}
          summary={outfitSummary}
          open={openOption === "outfit"}
          onToggle={() => toggle("outfit")}
        >
          <StudioVrmGenerateOutfitControls
            state={state}
            lengthAdjustable={skirtLengthAdjustable}
            trousers={trousers}
            disabled={disabled}
            onChange={onChange}
          />
        </OptionDisclosure>
        <OptionDisclosure
          id="exportInfo"
          title={text("exportInfo")}
          summary={customized ? `${effectiveDraft.avatarName} · ${usageSummary}` : text("exportInfoDefault")}
          open={openOption === "exportInfo"}
          onToggle={() => toggle("exportInfo")}
        >
          <StudioVrmGenerateExportInfoForm
            draft={effectiveDraft}
            customized={customized}
            issues={issues}
            disabled={disabled || generateBusy}
            profileStatus={profileStatus}
            rememberProfile={rememberProfile}
            thumbnailMode={thumbnailMode}
            thumbnailFileName={customThumbnail?.fileName ?? null}
            thumbnailError={thumbnailError}
            onDraftChange={updateDraft}
            onUseDefaults={() => {
              setCustomized(false);
              setIssues([]);
            }}
            onRememberProfileChange={setRememberProfile}
            onForgetProfile={() => {
              setRememberProfile(false);
              void store.clear().then((cleared) => setProfileStatus(cleared ? "none" : "memory-only"));
            }}
            onThumbnailModeChange={(mode) => {
              setThumbnailMode(mode);
              setThumbnailError(null);
            }}
            onThumbnailFile={(file) => void handleThumbnailFile(file)}
            autoThumbnail={(
              <StudioVrmGenerateThumbnailShot
                canShoot={canShootThumbnail}
                expression={shotExpression}
                expressions={thumbnailExpressions}
                previewUrl={currentShot?.url ?? null}
                busy={thumbnailShotBusy}
                failed={thumbnailShotFailed && !currentShot}
                disabled={disabled || generateBusy}
                onExpressionChange={(expression) => {
                  setThumbnailExpression(expression);
                  setThumbnailShotFailed(false);
                }}
                onPreview={() => void handleThumbnailPreview()}
              />
            )}
          />
        </OptionDisclosure>
      </div>
    </>
  );

  return (
    <div data-studio-vrm-generate="" className={libraryMode ? "space-y-2.5" : "space-y-2.5 border-t border-line/70 px-3.5 py-3"}>
      {!libraryMode && <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <UserPlus size={14} className="text-accent" aria-hidden />
            {text("title")}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {text("intro")}
          </p>
        </div>
        <span
          data-studio-vrm-generate-preset={previewRecipe.presetId ?? "custom"}
          className="shrink-0 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-2"
        >
          {styleName}
        </span>
      </div>}

      {libraryMode ? (
        <details ref={detailsRef} className="group/settings" onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <ActionIcon icon={SlidersHorizontal} size={20} className="shrink-0" />
            <span className="min-w-0 flex-1">{text("characterSettings")}</span>
            <ChevronDown size={16} aria-hidden className="shrink-0 text-fg-2 motion-safe:transition-transform group-open/settings:rotate-180" />
          </summary>
          <div className="space-y-2.5 pt-2.5">{settings}</div>
        </details>
      ) : settings}

      {issues.length > 0 ? (
        <p role="alert" data-studio-vrm-generate-meta-invalid="" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-danger">
          {vrmGenerateStatusText(
            "studio.vrmGenerateStatus.metaInvalid",
            { count: issues.length },
            "아바타 정보에 고칠 항목이 {count}개 있어요. 위 폼에서 표시된 칸을 채워 주세요.",
          )}
        </p>
      ) : null}

      {unavailableMessage ? (
        <p
          data-studio-vrm-generate-unavailable=""
          data-studio-vrm-generate-status="unavailable"
          role="status"
          className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-danger"
        >
          {reasonText(unavailableMessage)}
        </p>
      ) : null}

      {generated ? (
        <p
          data-studio-vrm-generate-status="ok"
          role="status"
          className="rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-accent"
        >
          {vrmGenerateStatusText(
            "studio.vrmGenerateStatus.generated",
            { name: generated.name },
            "{name} VRM을 만들었어요. 라이브러리에 넣고 뷰포트에서 미리볼 수 있어요.",
          )}
        </p>
      ) : null}

      <div className={libraryMode ? "sticky bottom-0 z-10 grid grid-cols-2 gap-2 bg-panel py-1.5" : "grid grid-cols-2 gap-2"}>
        <button
          type="button"
          data-studio-vrm-generate-submit=""
          disabled={generateBusy || (libraryMode && disabled)}
          title={generateBusy ? text("creatingHint") : undefined}
          onClick={() => void handleGenerate()}
          className={libraryMode
            ? "col-span-2 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-on-accent hover:bg-accent-2 disabled:opacity-50"
            : "flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/15 disabled:opacity-40"}
        >
          <UserPlus size={14} aria-hidden />
          {generateBusy ? frozenStatus5Text("studio.frozenStatus5.forge.generating", "생성 중…") : text(libraryMode ? "createCharacter" : "create")}
        </button>
        {(!libraryMode || generated) && <>
          <button
            type="button"
            data-studio-vrm-generate-export=""
            disabled={generateBusy || !generated}
            title={!generated ? text("createFirst") : undefined}
            onClick={() => {
              if (!generated) return;
              downloadStudioVrmFile(generated.result.bytes, generated.fileName);
            }}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-40"
          >
            <Download size={14} aria-hidden />
            {text("export")}
          </button>
          <button
            type="button"
            data-studio-vrm-generate-export-vrm0=""
            disabled={generateBusy || !generated}
            title={text(generated ? "exportVrm0Hint" : "createFirst")}
            onClick={() => void handleExportVrm0()}
            className="col-span-2 flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-40"
          >
            <Download size={14} aria-hidden />
            {text("exportVrm0")}
          </button>
        </>}
      </div>
    </div>
  );
}

/** 만든 VRM 바이트를 파일로 내려받게 한다. */
function downloadStudioVrmFile(bytes: Uint8Array<ArrayBuffer>, fileName: string): void {
  const blob = new Blob([bytes], { type: "model/gltf-binary" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
