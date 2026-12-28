/** 모션 웹툰 에디터 — 컷·연출·카메라 시선 포커스·BGM·대사·숏폼 내보내기를 통합 편집한다. */

import { BookOpen, Clapperboard, ClipboardCheck, Play, SlidersHorizontal } from "lucide-react";
import type { JSX, ReactNode } from "react";
import { Suspense, useEffect, useMemo, useState } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { VOICE_CHARACTER_PRESET_IDS, getVoiceCharacterPreset } from "@/shared/voice/voice-character-presets";

import {
  STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT,
  consumePendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
  type PendingMotionTimelineSeedPayload,
} from "../editorial-remix/storyboard/motion-timeline-bridge";

import { MotionVisualDirectionPicker } from "../components/MotionAndBenchmarkVisuals";
import { MotionWebtoonAspectSafeZoneBar } from "./MotionWebtoonAspectSafeZoneBar";
import { MotionWebtoonCameraFocusPicker } from "./MotionWebtoonCameraFocusPicker";
import { MotionWebtoonDirectorRetakePanel } from "./MotionWebtoonDirectorRetakePanel";
import { MotionWebtoonCaptionPanel } from "./MotionWebtoonCaptionPanel";
import { MotionWebtoonCutAudioControls } from "./MotionWebtoonCutAudioControls";
import { MotionWebtoonCutListPanel } from "./MotionWebtoonCutListPanel";
import { MotionWebtoonEasingControl } from "./MotionWebtoonEasingControl";
import { MotionWebtoonEpisodeMasterQaBar } from "./MotionWebtoonEpisodeMasterQaBar";
import { MotionWebtoonExportPanel, type MotionWebtoonExportPanelProps } from "./MotionWebtoonExportPanel";
import { MotionWebtoonPlayer } from "./MotionWebtoonPlayer";
import { MotionWebtoonStudioSeedBanner } from "./MotionWebtoonStudioSeedBanner";
import { MotionVoiceAuditionButton } from "./MotionWebtoonVoiceAudition";
import { useMotionVoiceAudition } from "./use-motion-voice-audition";
import { duplicateEpisodeCut, moveEpisodeCut } from "./motion-webtoon-episode-ops";
import { DEFAULT_MOTION_ASPECT_RATIO, type MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";
import { DEFAULT_CAPTION_STYLE, type CaptionStyle } from "./motion-webtoon-captions";
import { resolveCutEasingPresetId } from "./motion-webtoon-keyframes";
import {
  autoDirectEpisode,
  analyzeDialogueEmotion,
  emotionToSceneMood,
} from "./motion-webtoon-ai-director";
import {
  CAMERA_MOVES,
  CUT_TRANSITIONS,
  MOTION_SCENE_MOODS,
  buildTimeline,
  clampCutDuration,
  clampIntensity,
  createMotionId,
  defaultCutBgmCue,
  defaultCutDirection,
  episodeDurationSeconds,
  validateMotionEpisode,
  type CameraMove,
  type CutTransition,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";
import {
  CAMERA_MOVE_LABELS,
  CUT_TRANSITION_LABELS,
  DETECTED_EMOTION_LABELS,
  MOTION_SCENE_MOOD_LABELS,
  MOTION_WEBTOON_UI_LABELS,
} from "./motion-webtoon-labels";
import {
  DialogueEmptyIllustration,
  StepCutIllustration,
  StepDirectIllustration,
  StepPreviewIllustration,
} from "./motion-webtoon-illustrations";
import { useMotionWebtoonCountUp } from "./useMotionWebtoonCountUp";
import { adaptStudioCutInputs } from "./motion-webtoon-studio-cut-adapter";
import { mapStudioCutsToMotionEpisode } from "./motion-webtoon-studio-map";
import { sampleCutImageUri } from "./motion-webtoon-sample-art";
import "./motion-webtoon.css";

export interface MotionWebtoonEditorProps {
  readonly initialEpisode: MotionEpisode;
  readonly onChange?: (episode: MotionEpisode) => void;
  readonly aspectRatio?: MotionAspectRatioId;
  readonly onAspectRatioChange?: (next: MotionAspectRatioId) => void;
  readonly onCueSheetSessionImport?: MotionWebtoonExportPanelProps["onCueSheetSessionImport"];
  /** 쪽 머리 더보기에 덧붙일 할 일. */
  readonly headMore?: readonly MoreItem[];
  /** 쪽 머리 바로 아래에 보일 저장·복원 안내. */
  readonly headNotice?: ReactNode;
}

const L = MOTION_WEBTOON_UI_LABELS;
const LazyMotionBookWorkspaceModal = lazyRetry(() => import("../motion-book/MotionBookWorkspaceModal"), "MotionBookWorkspaceModal");

function emptyCut(index: number): MotionCut {
  return { id: createMotionId("cut"), imageUrl: "", altKo: `컷 ${index + 1}`, altEn: `Cut ${index + 1}`, direction: defaultCutDirection(), transitionIn: "cut", bgm: defaultCutBgmCue(), dialogues: [] };
}

/** 샘플 컷 — 히어로 CTA·맛보기 버튼용. 대사 분위기와 어울리는 로컬 SVG 아트. */
function sampleEpisode(): MotionEpisode {
  const character: MotionCharacter = { id: createMotionId("char"), nameKo: "주인공", nameEn: "Hero", presetId: "narrator" };
  const dialogues: Array<[string, string]> = [
    ["두근거려… 오늘은 고백하는 날이야.", "My heart is pounding… today I confess."],
    ["조심해! 뒤에 뭔가 있어!", "Watch out! Something is behind you!"],
    ["정말 행복해! 우리가 해냈어!", "I'm so happy! We did it!"],
  ];
  const cuts = dialogues.map(([ko], index): MotionCut => ({
    id: createMotionId("cut"), imageUrl: sampleCutImageUri(index), altKo: `샘플 컷 ${index + 1}`, altEn: `Sample cut ${index + 1}`,
    direction: defaultCutDirection(), transitionIn: "cut", bgm: defaultCutBgmCue(),
    dialogues: [{ id: createMotionId("dlg"), text: ko, characterId: character.id, startOffsetSeconds: 1 }],
  }));
  return { id: createMotionId("episode"), titleKo: "샘플 회차", titleEn: "Sample episode", characters: [character], cuts };
}

export function MotionWebtoonEditor(props: MotionWebtoonEditorProps): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const voiceAudition = useMotionVoiceAudition();
  const [episode, setEpisode] = useState<MotionEpisode>(props.initialEpisode);
  /** 손대기 전에는 컷이 있을 때만 편집 판을 펼친다. */
  const [editOpen, setEditOpen] = useState<boolean | null>(null);
  const [selectedCutId, setSelectedCutId] = useState<string | null>(
    props.initialEpisode.cuts[0]?.id ?? null,
  );
  const [aiNotice, setAiNotice] = useState(false);
  const [motionBookOpen, setMotionBookOpen] = useState(false);
  const [sampleBackup, setSampleBackup] = useState<{ readonly episode: MotionEpisode; readonly aspectRatio: MotionAspectRatioId } | null>(null);
  const [bgmEnabled, setBgmEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(DEFAULT_CAPTION_STYLE);
  const [localAspect, setLocalAspect] = useState<MotionAspectRatioId>(DEFAULT_MOTION_ASPECT_RATIO);
  const aspectRatio = props.aspectRatio ?? localAspect;
  const setAspectRatio = (next: MotionAspectRatioId) => { setLocalAspect(next); props.onAspectRatioChange?.(next); };
  const [showSafeZone, setShowSafeZone] = useState(false);
  // 스튜디오 5-Lens 콘티 패킷 1클릭 수신 + JSON 배열 붙여넣기 폴백
  const [pendingMotionSeed, setPendingMotionSeed] = useState<PendingMotionTimelineSeedPayload | null>(() => peekPendingMotionTimelineSeed());
  const [studioImportJson, setStudioImportJson] = useState("");
  const [studioImportTitle, setStudioImportTitle] = useState("");
  const [studioImportError, setStudioImportError] = useState<string | null>(null);
  const [studioImportNotice, setStudioImportNotice] = useState<string | null>(null);

  useEffect(() => {
    setPendingMotionSeed(peekPendingMotionTimelineSeed());
    const onSeedSync = () => setPendingMotionSeed(peekPendingMotionTimelineSeed());
    window.addEventListener(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, onSeedSync);
    return () => window.removeEventListener(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, onSeedSync);
  }, []);

  const importPendingMotionSeed = () => {
    const consumed = consumePendingMotionTimelineSeed();
    setPendingMotionSeed(null);
    if (!consumed) return;
    if (episode.cuts.length > 0) setSampleBackup({ episode, aspectRatio });
    if (consumed.recommendedAspectRatio) setAspectRatio(consumed.recommendedAspectRatio);
    update(consumed.episode);
    setSelectedCutId(consumed.episode.cuts[0]?.id ?? null);
    setStudioImportError(null);
    const bridgeNote = consumed.transitionBridgeCount > 0 ? ` · 전환 브리지 ${consumed.transitionBridgeCount}건` : "";
    setStudioImportNotice(`5-Lens 콘티 패킷(${consumed.lensIndexTag} · ${consumed.lensAngleKo}) ${consumed.episode.cuts.length}컷${bridgeNote}과 SRT 자막을 바로 불러왔어요.`);
  };
  const importStudioCuts = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(studioImportJson);
    } catch {
      setStudioImportError("JSON 형식이 올바르지 않아요.");
      setStudioImportNotice(null);
      return;
    }
    if (!Array.isArray(parsed)) {
      setStudioImportError("컷 배열(JSON array)을 붙여넣어 주세요.");
      setStudioImportNotice(null);
      return;
    }
    const adapted = adaptStudioCutInputs(parsed);
    if (!adapted.ok) {
      setStudioImportError(adapted.reason);
      setStudioImportNotice(null);
      return;
    }
    const mapped = mapStudioCutsToMotionEpisode({
      episodeId: createMotionId("episode"),
      titleKo: studioImportTitle.trim() || "스튜디오에서 가져온 회차",
      cuts: adapted.cuts,
    });
    if (!mapped.ok) {
      setStudioImportError(
        mapped.reason === "empty_cuts"
          ? "가져올 컷이 없어요."
          : "이미지 주소가 없는 컷이 있어 전체 가져오기를 중단했어요.",
      );
      setStudioImportNotice(null);
      return;
    }
    if (episode.cuts.length > 0) setSampleBackup({ episode, aspectRatio });
    update(mapped.episode);
    setSelectedCutId(mapped.episode.cuts[0]?.id ?? null);
    setStudioImportError(null);
    setStudioImportNotice(`${mapped.episode.cuts.length}개 컷을 모션 회차로 가져왔어요.`);
  };

  const update = (next: MotionEpisode) => {
    setEpisode(next);
    props.onChange?.(next);
  };

  const updateCut = (cutId: string, patch: Partial<MotionCut>) => {
    update({
      ...episode,
      cuts: episode.cuts.map((cut) => (cut.id === cutId ? { ...cut, ...patch } : cut)),
    });
  };

  const selectedCut: MotionCut | null =
    episode.cuts.find((cut) => cut.id === selectedCutId) ?? episode.cuts[0] ?? null;

  const timeline = useMemo(() => buildTimeline(episode), [episode]);
  const issues = useMemo(() => validateMotionEpisode(episode), [episode]);
  const totalSeconds = useMemo(() => episodeDurationSeconds(episode), [episode]);
  const animatedTotal = useMotionWebtoonCountUp(totalSeconds);

  const labelOf = (table: Record<string, { titleKo: string; titleEn: string }>, key: string): string => {
    const entry = table[key];
    return entry ? t(entry.titleKo, entry.titleEn) : key;
  };

  const runAiDirectOn = (target: MotionEpisode) => {
    const directed = autoDirectEpisode(target);
    update(directed);
    setAiNotice(true);
    window.setTimeout(() => setAiNotice(false), 5000);
  };

  /** 히어로 핵심 액션: 컷이 없으면 샘플을 깔고 AI 연출까지 한 번에. */
  const hasCuts = episode.cuts.length > 0;

  const handleHeroCta = () => {
    if (episode.cuts.length === 0) {
      const samples = sampleEpisode();
      setSelectedCutId(samples.cuts[0]?.id ?? null);
      runAiDirectOn(samples);
    } else {
      runAiDirectOn(episode);
    }
  };

  const loadSamples = () => {
    if (episode.cuts.length > 0) setSampleBackup({ episode, aspectRatio });
    const samples = sampleEpisode();
    update(samples);
    setSelectedCutId(samples.cuts[0]?.id ?? null);
  };

  const restoreSampleBackup = () => {
    if (!sampleBackup) return;
    update(sampleBackup.episode);
    setAspectRatio(sampleBackup.aspectRatio);
    setSelectedCutId(sampleBackup.episode.cuts[0]?.id ?? null);
    setSampleBackup(null);
  };

  const addCut = () => {
    const cut = emptyCut(episode.cuts.length);
    update({ ...episode, cuts: [...episode.cuts, cut] });
    setSelectedCutId(cut.id);
  };

  const removeCut = (cutId: string) => {
    const cuts = episode.cuts.filter((cut) => cut.id !== cutId);
    update({ ...episode, cuts });
    if (selectedCutId === cutId) setSelectedCutId(cuts[0]?.id ?? null);
  };

  const addDialogue = (cutId: string) => {
    const cut = episode.cuts.find((c) => c.id === cutId);
    if (!cut) return;
    const firstCharacter = episode.characters[0];
    const line: DialogueLine = {
      id: createMotionId("dlg"),
      text: "",
      characterId: firstCharacter?.id ?? "",
      startOffsetSeconds: cut.dialogues.length * 2.5,
    };
    updateCut(cutId, { dialogues: [...cut.dialogues, line] });
  };

  const updateDialogue = (cutId: string, dialogueId: string, patch: Partial<DialogueLine>) => {
    const cut = episode.cuts.find((c) => c.id === cutId);
    if (!cut) return;
    updateCut(cutId, {
      dialogues: cut.dialogues.map((d) => (d.id === dialogueId ? { ...d, ...patch } : d)),
    });
  };

  const removeDialogue = (cutId: string, dialogueId: string) => {
    const cut = episode.cuts.find((c) => c.id === cutId);
    if (!cut) return;
    updateCut(cutId, { dialogues: cut.dialogues.filter((d) => d.id !== dialogueId) });
  };

  const addCharacter = () => {
    const character: MotionCharacter = {
      id: createMotionId("char"),
      nameKo: `캐릭터 ${episode.characters.length + 1}`,
      nameEn: `Character ${episode.characters.length + 1}`,
      presetId: "narrator",
    };
    update({ ...episode, characters: [...episode.characters, character] });
  };

  const updateCharacter = (characterId: string, patch: Partial<MotionCharacter>) => {
    update({
      ...episode,
      characters: episode.characters.map((c) => (c.id === characterId ? { ...c, ...patch } : c)),
    });
  };

  const steps = [
    { num: "01", title: L.step1Title, desc: L.step1Desc, Illustration: StepCutIllustration },
    { num: "02", title: L.step2Title, desc: L.step2Desc, Illustration: StepDirectIllustration },
    { num: "03", title: L.step3Title, desc: L.step3Desc, Illustration: StepPreviewIllustration },
  ];

  return (
    <div className="mw-editor">
      <SceneHead
        scene="zoetrope"
        size="strip"
        title={t(L.heroTitle.titleKo, L.heroTitle.titleEn)}
        action={{ label: t(L.heroCta.titleKo, L.heroCta.titleEn), icon: Clapperboard, onSelect: handleHeroCta }}
        moreLabel={t("더보기", "More")}
        more={[
          { id: "samples", label: t(L.heroSecondary.titleKo, L.heroSecondary.titleEn), icon: Play, onSelect: loadSamples },
          { id: "motion-book", label: t("모션북 · 역자산 2.5D", "Motion Book · 2.5D"), icon: BookOpen, onSelect: () => setMotionBookOpen(true) },
          ...(props.headMore ?? []),
        ]}
      />
      <div className="mb-2 flex justify-end"><button type="button" className="mw-btn mw-btn-small mw-btn-touch min-h-11" onClick={() => setMotionBookOpen(true)}><BookOpen size={15} aria-hidden="true" /><span>{t("모션북 · 역자산 2.5D", "Motion Book · 2.5D")}</span></button></div>
      {props.headNotice}
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2">{t(L.heroSubtitle.titleKo, L.heroSubtitle.titleEn)}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{t(L.heroCtaHint.titleKo, L.heroCtaHint.titleEn)}</p>
        <ol className="mw-steps" aria-label={t("사용 방법", "How to use")}>
          {steps.map(({ num, title, desc, Illustration }) => (
            <li key={num} className="mw-step-card">
              <span className="mw-step-num">{num}</span>
              <Illustration />
              <h2 className="mw-step-title">{t(title.titleKo, title.titleEn)}</h2>
              <p className="mw-step-desc">{t(desc.titleKo, desc.titleEn)}</p>
            </li>
          ))}
        </ol>
      </PageExtra>

      {aiNotice && (
        <p className="mw-ai-notice" role="status">
          {t(L.aiDirectDone.titleKo, L.aiDirectDone.titleEn)}
        </p>
      )}

      {sampleBackup && (
        <p className="mw-ai-notice" role="status">
          {t("샘플 회차로 교체했어요.", "Switched to the sample episode.")}{" "}
          <button type="button" className="mw-btn mw-btn-small" onClick={restoreSampleBackup}>
            {t("이전 회차로 되돌리기", "Restore previous episode")}
          </button>
        </p>
      )}

      {issues.length > 0 && (
        <div className="mw-issues" role="alert">
          <p className="mw-issues-title">
            {t(L.issuesFound.titleKo, L.issuesFound.titleEn)} ({issues.length})
          </p>
          <ul>
            {issues.map((issue, index) => (
              <li key={index}>
                <button
                  type="button"
                  onClick={() => setSelectedCutId(episode.cuts[issue.cutIndex]?.id ?? null)}
                >
                  {t(`컷 ${issue.cutIndex + 1}: `, `Cut ${issue.cutIndex + 1}: `)}
                  {t(issue.messageKo, issue.messageEn)}
                  {" → "}
                  {t(L.jumpToCut.titleKo, L.jumpToCut.titleEn)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasCuts ? null : (
        <div className="mx-auto my-6 grid w-full max-w-md justify-items-center gap-3 text-center">
          <ScenePanel scene="ninepanels" ratio="photo" decorative className="w-full overflow-hidden rounded-2xl" />
          <h2 className="m-0 text-base font-semibold text-fg [word-break:keep-all]">{t(L.emptyEpisodeTitle.titleKo, L.emptyEpisodeTitle.titleEn)}</h2>
          <button type="button" className="mw-empty-action" onClick={addCut}>
            {t(L.emptyEpisodeAction.titleKo, L.emptyEpisodeAction.titleEn)}
          </button>
        </div>
      )}

      <SiteDisclosure title={t("편집", "Edit")} icon={SlidersHorizontal} open={editOpen ?? hasCuts} onToggle={setEditOpen} className="mw-fold">
      <div className="mw-editor-grid">
        <div className="mw-editor-left">
          <section className="mw-panel" aria-label={t("회차 정보", "Episode info")}>
            <label className="mw-field">
              <span>{t("제목", "Title")}</span>
              <input
                type="text"
                value={episode.titleKo}
                onChange={(e) => update({ ...episode, titleKo: e.target.value })}
                placeholder={t("회차 제목", "Episode title")}
              />
            </label>
          </section>

          <section className="mw-panel" aria-label={t(L.characterLabel.titleKo, L.characterLabel.titleEn)}>
            <div className="mw-panel-head">
              <h2>{t(L.characterLabel.titleKo, L.characterLabel.titleEn)}</h2>
              <button type="button" className="mw-btn mw-btn-small" onClick={addCharacter}>
                {"+ "}
                {t(L.addCharacter.titleKo, L.addCharacter.titleEn)}
              </button>
            </div>
            {episode.characters.map((character) => (
              <div key={character.id} className="mw-charrow">
                <input
                  type="text"
                  value={character.nameKo}
                  onChange={(e) => updateCharacter(character.id, { nameKo: e.target.value })}
                  aria-label={t("캐릭터 이름", "Character name")}
                />
                <select
                  value={character.presetId}
                  onChange={(e) => updateCharacter(character.id, { presetId: e.target.value as MotionCharacter["presetId"] })}
                  aria-label={t(L.voicePresetLabel.titleKo, L.voicePresetLabel.titleEn)}
                >
                  {VOICE_CHARACTER_PRESET_IDS.map((presetId) => {
                    const preset = getVoiceCharacterPreset(presetId);
                    return (
                      <option key={presetId} value={presetId}>
                        {t(preset.nameKo, preset.nameEn)}
                      </option>
                    );
                  })}
                </select>
                <MotionVoiceAuditionButton
                  auditionKey={`char:${character.id}`}
                  activeKey={voiceAudition.activeKey}
                  text=""
                  presetId={character.presetId}
                  label={t(`${character.nameKo} 목소리 미리 듣기`, `Preview ${character.nameEn} voice`)}
                  onToggle={voiceAudition.toggleSpeak}
                />
              </div>
            ))}
          </section>

          <MotionWebtoonCutListPanel
            cuts={episode.cuts}
            selectedCutId={selectedCut?.id ?? null}
            onSelectCut={setSelectedCutId}
            onAddCut={addCut}
            onMoveCut={(cutId, delta) => update(moveEpisodeCut(episode, cutId, delta))}
            onDuplicateCut={(cutId) => {
              const dup = duplicateEpisodeCut(episode, cutId);
              update(dup.episode);
              if (dup.duplicatedCutId) setSelectedCutId(dup.duplicatedCutId);
            }}
          />
        </div>

        <div className="mw-editor-middle">
          {selectedCut ? (
            <section className="mw-panel" aria-label={t("컷 편집", "Edit cut")}>
              <div className="mw-panel-head">
                <h2>{t("컷 편집", "Edit cut")}</h2>
                <button type="button" className="mw-btn mw-btn-small mw-btn-danger" onClick={() => removeCut(selectedCut.id)}>
                  {t(L.removeCut.titleKo, L.removeCut.titleEn)}
                </button>
              </div>
              <label className="mw-field">
                <span>{t(L.imageUrlLabel.titleKo, L.imageUrlLabel.titleEn)}</span>
                <input
                  type="url"
                  value={selectedCut.imageUrl}
                  onChange={(e) => updateCut(selectedCut.id, { imageUrl: e.target.value })}
                  placeholder="https://…"
                />
              </label>
              <MotionWebtoonCameraFocusPicker
                cut={selectedCut}
                onChangeDirection={(nextDirection) => updateCut(selectedCut.id, { direction: nextDirection })}
              />
              <MotionVisualDirectionPicker
                cameraMove={selectedCut.direction.cameraMove}
                transitionIn={selectedCut.transitionIn}
                cameraOptions={CAMERA_MOVES.map((move) => ({ id: move, label: labelOf(CAMERA_MOVE_LABELS, move) }))}
                transitionOptions={CUT_TRANSITIONS.map((tr) => ({ id: tr, label: labelOf(CUT_TRANSITION_LABELS, tr) }))}
                cameraGroupLabel={t("카메라 무브 시각 선택", "Camera move quick pick")}
                transitionGroupLabel={t("전환 효과 시각 선택", "Transition quick pick")}
                onSelectCameraMove={(cameraMove) => updateCut(selectedCut.id, { direction: { ...selectedCut.direction, cameraMove } })}
                onSelectTransition={(transitionIn) => updateCut(selectedCut.id, { transitionIn })}
              />
              <MotionWebtoonDirectorRetakePanel
                cut={selectedCut}
                onUpdateCut={(patch) => updateCut(selectedCut.id, patch)}
              />

              {/* 복잡한 설정은 고급 설정으로 접기 */}
              <details className="mw-details">
                <summary>{t(L.advancedSettings.titleKo, L.advancedSettings.titleEn)}</summary>
                <div className="mw-details-body">
                  <h3 className="mw-details-title">{t(L.cameraSection.titleKo, L.cameraSection.titleEn)}</h3>
                  <div className="mw-fieldrow">
                    <label className="mw-field">
                      <span>{t("카메라 무브", "Camera move")}</span>
                      <select
                        value={selectedCut.direction.cameraMove}
                        onChange={(e) => updateCut(selectedCut.id, {
                          direction: { ...selectedCut.direction, cameraMove: e.target.value as CameraMove },
                        })}
                      >
                        {CAMERA_MOVES.map((move) => (
                          <option key={move} value={move}>{labelOf(CAMERA_MOVE_LABELS, move)}</option>
                        ))}
                      </select>
                    </label>
                    <label className="mw-field">
                      <span>{t(L.transitionLabel.titleKo, L.transitionLabel.titleEn)}</span>
                      <select
                        value={selectedCut.transitionIn}
                        onChange={(e) => updateCut(selectedCut.id, { transitionIn: e.target.value as CutTransition })}
                      >
                        {CUT_TRANSITIONS.map((tr) => (
                          <option key={tr} value={tr}>{labelOf(CUT_TRANSITION_LABELS, tr)}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <MotionWebtoonEasingControl
                    value={resolveCutEasingPresetId(selectedCut.direction)}
                    onChange={(easing) => updateCut(selectedCut.id, {
                      direction: { ...selectedCut.direction, easing },
                    })}
                  />
                  <div className="mw-fieldrow">
                    <label className="mw-field">
                      <span>{t(L.durationLabel.titleKo, L.durationLabel.titleEn)}</span>
                      <input
                        type="number"
                        min={2}
                        max={30}
                        step={1}
                        value={selectedCut.direction.durationSeconds}
                        onChange={(e) => updateCut(selectedCut.id, {
                          direction: { ...selectedCut.direction, durationSeconds: clampCutDuration(Number(e.target.value)) },
                        })}
                      />
                    </label>
                    <label className="mw-field">
                      <span>{t(L.intensityLabel.titleKo, L.intensityLabel.titleEn)}</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedCut.direction.intensity}
                        onChange={(e) => updateCut(selectedCut.id, {
                          direction: { ...selectedCut.direction, intensity: clampIntensity(Number(e.target.value)) },
                        })}
                      />
                    </label>
                  </div>
                  <label className="mw-field">
                    <span>{t(L.bgmLabel.titleKo, L.bgmLabel.titleEn)}</span>
                    <select
                      value={selectedCut.bgm.sceneMood}
                      onChange={(e) => updateCut(selectedCut.id, {
                        bgm: { ...selectedCut.bgm, sceneMood: e.target.value as MotionSceneMood },
                      })}
                    >
                      {MOTION_SCENE_MOODS.map((mood) => (
                        <option key={mood} value={mood}>{labelOf(MOTION_SCENE_MOOD_LABELS, mood)}</option>
                      ))}
                    </select>
                  </label>
                  <MotionWebtoonCutAudioControls
                    cut={selectedCut}
                    onChangeBgm={(nextBgm) => updateCut(selectedCut.id, { bgm: nextBgm })}
                    onChangeSfxCues={(nextCues) => updateCut(selectedCut.id, { sfxCues: nextCues })}
                    onChangeDialogues={(nextDialogues) => updateCut(selectedCut.id, { dialogues: nextDialogues })}
                  />

                </div>
              </details>

              <div className="mw-panel-head">
                <h3>{t(L.dialogueLabel.titleKo, L.dialogueLabel.titleEn)}</h3>
                <button type="button" className="mw-btn mw-btn-small" onClick={() => addDialogue(selectedCut.id)}>
                  {"+ "}
                  {t(L.addDialogue.titleKo, L.addDialogue.titleEn)}
                </button>
              </div>
              {episode.characters.length === 0 && (
                <div className="mw-empty mw-empty-compact" role="note">
                  <p className="mw-empty-desc">{t(L.noCharacterHint.titleKo, L.noCharacterHint.titleEn)}</p>
                  <button type="button" className="mw-empty-action" onClick={addCharacter}>
                    {t(L.addCharacterFirst.titleKo, L.addCharacterFirst.titleEn)}
                  </button>
                </div>
              )}
              {selectedCut.dialogues.length === 0 ? (
                <div className="mw-empty mw-empty-compact">
                  <DialogueEmptyIllustration />
                  <p className="mw-empty-title">{t(L.emptyDialogueTitle.titleKo, L.emptyDialogueTitle.titleEn)}</p>
                  <button type="button" className="mw-empty-action" onClick={() => addDialogue(selectedCut.id)}>
                    {t(L.emptyDialogueAction.titleKo, L.emptyDialogueAction.titleEn)}
                  </button>
                </div>
              ) : (
                selectedCut.dialogues.map((dialogue) => {
                  const emotion = analyzeDialogueEmotion(dialogue.text);
                  const speaker = episode.characters.find((c) => c.id === dialogue.characterId) ?? episode.characters[0];
                  return (
                    <div key={dialogue.id} className="mw-dlgrow">
                      <select
                        value={dialogue.characterId}
                        onChange={(e) => updateDialogue(selectedCut.id, dialogue.id, { characterId: e.target.value })}
                        aria-label={t(L.characterLabel.titleKo, L.characterLabel.titleEn)}
                      >
                        {episode.characters.map((c) => (
                          <option key={c.id} value={c.id}>{t(c.nameKo, c.nameEn)}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={dialogue.text}
                        onChange={(e) => updateDialogue(selectedCut.id, dialogue.id, { text: e.target.value })}
                        placeholder={t("대사를 입력하세요", "Enter dialogue")}
                        aria-label={t("대사", "Dialogue")}
                      />
                      <span className="mw-emotion-chip" title={t("AI 감정 분석", "AI emotion analysis")}>
                        {labelOf(DETECTED_EMOTION_LABELS, emotion)}
                        {" → "}
                        {labelOf(MOTION_SCENE_MOOD_LABELS, emotionToSceneMood(emotion))}
                      </span>
                      <MotionVoiceAuditionButton
                        auditionKey={`dlg:${dialogue.id}`}
                        activeKey={voiceAudition.activeKey}
                        text={dialogue.text}
                        presetId={speaker?.presetId ?? "narrator"}
                        label={t("대사 미리 듣기", "Preview dialogue")}
                        onToggle={voiceAudition.toggleSpeak}
                      />
                      <button
                        type="button"
                        className="mw-btn mw-btn-small"
                        onClick={() => removeDialogue(selectedCut.id, dialogue.id)}
                        aria-label={t("대사 삭제", "Delete dialogue")}
                      >
                        {"✕"}
                      </button>
                    </div>
                  );
                })
              )}
            </section>
          ) : null}

          <section className="mw-panel" aria-label={t(L.timelineTitle.titleKo, L.timelineTitle.titleEn)}>
            <div className="mw-panel-head">
              <h2>{t(L.timelineTitle.titleKo, L.timelineTitle.titleEn)}</h2>
            </div>
            <div className="mw-total-row">
              <span className="mw-total-num">{Math.round(animatedTotal)}</span>
              <span className="mw-total">{t(L.secondsUnit.titleKo, L.secondsUnit.titleEn)} · {t(L.totalDuration.titleKo, L.totalDuration.titleEn)}</span>
            </div>
            {episode.cuts.length > 0 && (
              <div className="mw-tl-visual" role="group" aria-label={t(L.timelineTitle.titleKo, L.timelineTitle.titleEn)}>
                {(() => {
                  const maxDuration = Math.max(...episode.cuts.map((c) => c.direction.durationSeconds));
                  return episode.cuts.map((cut, index) => (
                    <button
                      key={cut.id}
                      type="button"
                      className={`mw-tl-bar${cut.id === selectedCutId ? " mw-tl-bar-active" : ""}`}
                      style={{
                        height: `${Math.max(24, (cut.direction.durationSeconds / maxDuration) * 100)}%`,
                        ["--mw-bar-index" as string]: index,
                      }}
                      onClick={() => setSelectedCutId(cut.id)}
                      aria-label={t(`컷 ${index + 1} 선택`, `Select cut ${index + 1}`)}
                      title={t(`컷 ${index + 1} · ${Math.round(cut.direction.durationSeconds)}초`, `Cut ${index + 1} · ${Math.round(cut.direction.durationSeconds)}s`)}
                    />
                  ));
                })()}
              </div>
            )}
            {episode.cuts.length === 0 && (
              <p className="mw-empty-desc">
                {t("컷을 추가하면 재생 타임라인이 여기에 표시돼요.", "Add a cut and the playback timeline will appear here.")}
              </p>
            )}
            <ol className="mw-timeline">
              {timeline.map((event, index) => (
                <li key={index} className={`mw-tl-${event.kind}`}>
                  <span className="mw-tl-time">{event.atSeconds.toFixed(1)}s</span>
                  <span className="mw-tl-desc">
                    {event.kind === "cut-start" && t(`컷 ${event.cutIndex + 1} 시작`, `Cut ${event.cutIndex + 1} starts`)}
                    {event.kind === "bgm-change" && t("BGM 전환", "BGM change")}
                    {event.kind === "dialogue-start" && t("대사 시작", "Dialogue starts")}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="mw-editor-right">
          <section className="mw-panel mw-preview" aria-label={t(L.previewTitle.titleKo, L.previewTitle.titleEn)}>
            <div className="mw-panel-head">
              <h2>{t(L.previewTitle.titleKo, L.previewTitle.titleEn)}</h2>
            </div>
            <MotionWebtoonAspectSafeZoneBar
              aspectRatio={aspectRatio}
              onAspectRatioChange={setAspectRatio}
              showSafeZone={showSafeZone}
              onShowSafeZoneChange={setShowSafeZone}
            />
            <MotionWebtoonPlayer
              episode={episode}
              aspectRatio={aspectRatio}
              showSafeZone={showSafeZone}
              bgmEnabled={bgmEnabled}
              voiceEnabled={voiceEnabled}
              onBgmEnabledChange={setBgmEnabled}
              onVoiceEnabledChange={setVoiceEnabled}
            />
          </section>
          <MotionWebtoonExportPanel
            episode={episode}
            onEpisodeChange={update}
            captionStyle={captionStyle}
            aspectRatio={aspectRatio}
            onAspectRatioChange={setAspectRatio}
            onCueSheetSessionImport={(s) => { if (s.aspectRatio) setLocalAspect(s.aspectRatio); props.onCueSheetSessionImport?.(s); }}
          />
          <MotionWebtoonCaptionPanel
            episode={episode}
            onEpisodeChange={update}
            style={captionStyle}
            onStyleChange={setCaptionStyle}
            aspectRatio={aspectRatio}
          />
        </div>
      </div>
      </SiteDisclosure>

      <MotionWebtoonStudioSeedBanner
        pendingMotionSeed={pendingMotionSeed}
        studioImportTitle={studioImportTitle}
        studioImportJson={studioImportJson}
        studioImportError={studioImportError}
        studioImportNotice={studioImportNotice}
        onChangeTitle={setStudioImportTitle}
        onChangeJson={setStudioImportJson}
        onImportPendingSeed={importPendingMotionSeed}
        onImportStudioJson={importStudioCuts}
      />

      <SiteDisclosure title={t("출고 점검", "Release check")} icon={ClipboardCheck} className="mw-fold">
      <MotionWebtoonEpisodeMasterQaBar
        episode={episode}
        selectedCutId={selectedCut?.id ?? null}
        onSelectCut={setSelectedCutId}
        onEpisodeChange={update}
      />
      </SiteDisclosure>
      {motionBookOpen ? <Suspense fallback={null}><LazyMotionBookWorkspaceModal episode={episode} onClose={() => setMotionBookOpen(false)} /></Suspense> : null}
    </div>
  );
}
