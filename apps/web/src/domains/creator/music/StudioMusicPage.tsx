import { ArrowLeft, FileAudio, Headphones, Link2, PlugZap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { completeAutomaticFreeText } from "@/domains/creator/workspace/server-ai-client";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { resolveStudioMusicPageError } from "../status-i18n/studio-producer-error-i18n";
import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
import type { FlowImportableItem } from "./flow-sound-brief";
import { importFlowSound } from "./import-flow-sound";
import { musicEntryFromHash } from "./music-entry";
import { LINE_BUTTON } from "./music-form-styles";
import { musicOstFlow } from "./music-ost-flow";
import type { MusicOstStepId } from "./music-ost-flow";
import { MusicBriefStep } from "./MusicBriefStep";
import { MusicCreateStep } from "./MusicCreateStep";
import { MusicExternalImportPanel } from "./MusicExternalImportPanel";
import { MusicListeningRoom } from "./MusicListeningRoom";
import { MusicOstFlow } from "./MusicOstFlow";
import { MusicProviderToolkit } from "./MusicProviderToolkit";
import { MusicPublicationHint, MusicPublicationPanel } from "./MusicPublicationPanel";
import { ANIME_OST_STARTERS } from "./studio-anime-ost-presets";
import { generateMusic, getMusicStatus } from "./studio-music-client";
import type { LocalMusicTrack } from "./studio-music-client";
import { deleteMusicTrack, loadMusicTracks, saveMusicTrack } from "./studio-music-library";
import {
  buildMusicLyricsUserPrompt,
  MUSIC_LYRICS_SYSTEM_PROMPT,
  normalizeGeneratedLyrics,
} from "./studio-music-lyrics";
import { StudioMusicPageError } from "./studio-music-page-error";
import { createMusicRecovery } from "./studio-music-recovery";
import { readMusicEpisodeId, readMusicWorkId, scopeMusicBrief } from "./studio-music-work-scope";
import { StudioMusicServiceStatusBanner, StudioMusicVisualHero } from "./StudioMusicAudiovisualDeck";
import { StudioMusicLibrarySection, StudioMusicStatusLines } from "./StudioMusicPageSections";

import {
  applyMusicThemePack,
  buildMusicPrompt,
  defaultMusicBrief,
  MUSIC_MOODS,
  parseMusicBrief,
  type MusicBrief,
  type MusicStatus,
} from "@toonstudio/contracts/studio-music";

function StudioMusicWorkspace({ ownerId }: { readonly ownerId: string }) {
  const bt = useBilingual("StudioMusicPage");
  const ko = useI18n((state) => state.lang).toLowerCase().startsWith("ko");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const workId = readMusicWorkId(params.get("workId"));
  const episodeId = readMusicEpisodeId(params.get("episodeId"), workId);
  const [brief, setBrief] = useState<MusicBrief>(() => ({
    ...defaultMusicBrief(),
    title: "나의 첫 오리지널 OST",
    purpose: "opening",
    bpm: 138,
    instruments: ["guitar", "drums", "synth", "strings"],
    vocals: true,
    vocalStyle: "bright-heroine",
    songStructure: "anime-op",
    lyricTheme: "작품의 첫 페이지를 함께 열어가는 청춘과 도전",
    intensity: "cinematic",
    arc: "build",
    workId,
    episodeId,
  }));
  const [status, setStatus] = useState<MusicStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [recovery] = useState(() => createMusicRecovery(ownerId, {
    load: loadMusicTracks,
    save: saveMusicTrack,
    remove: deleteMusicTrack,
  }));
  const library = useSyncExternalStore(recovery.subscribe, recovery.getSnapshot, recovery.getSnapshot);
  const { tracks, savedIds, pendingIds } = library;
  const libraryLoading = Boolean(ownerId)
    && (library.loading || (!library.loaded && !library.loadError));
  const [busy, setBusy] = useState(false);
  const [savingTrack, setSavingTrack] = useState(false);
  const [lyricsBusy, setLyricsBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [onlyWork, setOnlyWork] = useState(Boolean(workId));
  const [onlyEpisode, setOnlyEpisode] = useState(Boolean(episodeId));
  const [query, setQuery] = useState("");
  const [bgmLinkedTrackId, setBgmLinkedTrackId] = useState("");
  const pending = useRef<AbortController | null>(null);
  const lyricsPending = useRef<AbortController | null>(null);
  const lyricsDraft = useRef("");
  const briefEditSeqRef = useRef(0);
  const sheetTop = useRef<HTMLDivElement>(null);
  const [entry] = useState(() => musicEntryFromHash(window.location.hash));
  // 작품에서 들어왔거나 안내서가 자리를 짚어 주면 만들기 판을 바로 연다.
  const [sheetOpen, setSheetOpen] = useState(Boolean(entry || workId));
  const [step, setStep] = useState<MusicOstStepId>(entry?.step ?? "brief");
  const [otherWay, setOtherWay] = useState<"" | "import" | "tools">(entry?.otherWay ?? "");
  const [keepingId, setKeepingId] = useState<string | null>(null);
  const unsavedCount = tracks.filter((track) => !savedIds.includes(track.metadata.id)).length;
  const needsLeaveWarning = busy || lyricsBusy || pendingIds.length > 0 || unsavedCount > 0;

  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    setStatusError("");
    void getMusicStatus(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatusError(frozenStatus4Text("studio.frozenStatus4.music.statusConnectFailed", "음악 서비스에 연결하지 못했어요. 아직 생성 요청은 보내지 않았어요."));
        }
      });
    return () => controller.abort();
  }, [statusAttempt]);

  useEffect(() => {
    if (ownerId) void recovery.load().catch(() => undefined);
  }, [ownerId, recovery]);

  useEffect(() => {
    // Route changes must not remount the account library or discard unsaved paid output.
    // A lyric draft belongs to the scene that requested it, so never carry a late response
    // into a different episode scope.
    lyricsPending.current?.abort();
    setBrief((previous) => {
      if (previous.workId === workId && previous.episodeId === episodeId) return previous;
      briefEditSeqRef.current += 1;
      return scopeMusicBrief(previous, workId, episodeId);
    });
    setOnlyWork(Boolean(workId));
    setOnlyEpisode(Boolean(episodeId));
    setBgmLinkedTrackId("");
  }, [episodeId, workId]);

  useEffect(() => () => {
    pending.current?.abort();
    lyricsPending.current?.abort();
    pending.current = null;
    lyricsPending.current = null;
  }, []);

  useEffect(() => {
    if (!needsLeaveWarning) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [needsLeaveWarning]);

  const openStep = (next: MusicOstStepId, way?: "import" | "tools") => {
    setStep(next);
    if (way) setOtherWay(way);
    setSheetOpen(true);
    sheetTop.current?.closest<HTMLElement>("[role=dialog]")?.scrollTo?.({ top: 0 });
  };
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const patch = (next: Partial<MusicBrief>) => {
    briefEditSeqRef.current += 1;
    setBrief((previous) => ({ ...previous, ...next }));
  };

  const applyTheme = (themeId: string) => {
    briefEditSeqRef.current += 1;
    setBrief((previous) => applyMusicThemePack(previous, themeId));
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.themeApplied", "웹툰 테마의 분위기, 악기, 템포, 감정 곡선을 적용했어요. 장면에 맞게 세부 값을 조정하세요."));
    setError("");
  };

  const chooseCreationMode = (vocals: boolean) => {
    briefEditSeqRef.current += 1;
    if (!vocals) lyricsDraft.current = brief.lyrics || lyricsDraft.current;
    setBrief((previous) => ({
      ...previous,
      vocals,
      lyrics: vocals ? (previous.lyrics || lyricsDraft.current) : "",
      purpose: vocals
        ? (["opening", "ending", "ost"].includes(previous.purpose) ? previous.purpose : "opening")
        : "bgm",
      rightsConfirmed: false,
    }));
    setNotice(vocals ? frozenStatus4Text("studio.frozenStatus4.music.modeVocals", "보컬 애니 OST 모드예요. OP·ED·캐릭터 테마 프리셋과 AI 가사를 조합해 한 곡처럼 설계하세요.") : frozenStatus4Text("studio.frozenStatus4.music.modeBgm", "장면 BGM 모드예요. 대사와 독서를 방해하지 않는 연주 중심으로 생성해요."));
    setError("");
  };

  const applyAnimeOstStarter = (starterId: string) => {
    const starter = ANIME_OST_STARTERS.find((entry) => entry.id === starterId);
    if (!starter) return;
    briefEditSeqRef.current += 1;
    setBrief((previous) => ({
      ...previous,
      ...starter.patch,
      scene: previous.scene.trim() || MUSIC_MOODS.find((entry) => entry.id === starter.patch.mood)?.scene || previous.scene,
      lyrics: previous.lyrics || lyricsDraft.current,
      rightsConfirmed: false,
    }));
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.starterApplied", { label: starter.label }, "{label}의 곡 구조, 보컬, 악기, 템포를 적용했어요. 장면과 가사를 작품에 맞게 바꿔 주세요."));
    setError("");
  };

  const cancel = () => {
    pending.current?.abort();
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.generationCancelled", "생성 응답 수신을 취소했어요. 공급자가 이미 처리한 요청은 과금될 수 있으며 자동으로 다시 요청하지 않아요."));
  };

  const cancelLyrics = () => {
    lyricsPending.current?.abort();
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.lyricsCancelled", "AI 가사 초안 요청을 취소했어요."));
  };

  const generateLyrics = async () => {
    if (lyricsPending.current || busy || !brief.scene.trim()) {
      if (!brief.scene.trim()) setError(frozenStatus4Text("studio.frozenStatus4.music.lyricsNeedScene", "AI 가사 초안을 만들려면 장면 설명을 먼저 입력해 주세요."));
      return;
    }
    setError("");
    setNotice("");
    const controller = new AbortController();
    const requestSeq = briefEditSeqRef.current;
    lyricsPending.current = controller;
    setLyricsBusy(true);
    try {
      const result = await completeAutomaticFreeText(
        MUSIC_LYRICS_SYSTEM_PROMPT,
        buildMusicLyricsUserPrompt(brief),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (briefEditSeqRef.current !== requestSeq) {
        setNotice(bt(
          "가사 생성 중에 설정이나 가사가 바뀌어 기존 입력을 유지했어요. 새 초안이 필요하면 다시 생성해 주세요.",
          "Settings or lyrics changed while generating, so your current input was kept. Generate again if you want a new draft.",
        ));
        return;
      }
      const lyrics = normalizeGeneratedLyrics(result.data.content);
      lyricsDraft.current = lyrics;
      patch({ vocals: true, lyrics, rightsConfirmed: false });
      setNotice(frozenStatus4Text("studio.frozenStatus4.music.lyricsCreated", { provider: result.data.provider, model: result.data.model }, "AI 가사 초안을 만들었어요 · {provider} / {model}. 작품 설정에 맞게 검토·수정하고 권리 확인을 다시 체크하세요."));
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : frozenStatus4Text("studio.frozenStatus4.music.lyricsFailed", "AI 가사 초안을 만들지 못했어요."));
      }
    } finally {
      if (lyricsPending.current === controller) {
        lyricsPending.current = null;
        setLyricsBusy(false);
      }
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const currentLibrary = recovery.getSnapshot();
    if (
      pending.current
      || lyricsPending.current
      || currentLibrary.loading
      || !currentLibrary.loaded
      || currentLibrary.loadError
      || currentLibrary.pendingIds.length
      || brief.workId !== workId
      || brief.episodeId !== episodeId
      || !ownerId
      || !status?.enabled
    ) return;
    setError("");
    setNotice("");
    let parsed: MusicBrief;
    try {
      parsed = parseMusicBrief({ ...brief, workId, episodeId });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : frozenStatus4Text("studio.frozenStatus4.music.checkInput", "입력을 확인해 주세요."));
      if (!brief.title.trim() || !brief.scene.trim()) openStep("brief");
      return;
    }
    if (currentLibrary.tracks.length >= 20) {
      setError(frozenStatus4Text("studio.frozenStatus4.music.libraryFull", "보관함의 기존 곡을 다운로드한 뒤 삭제해 공간을 확보해 주세요. 최대 20곡이에요."));
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const track = await generateMusic(
        parsed,
        ownerId,
        crypto.randomUUID(),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      recovery.retain(track);
      setQuery("");
      setOnlyWork(false);
      setOnlyEpisode(false);
      openStep("listen");
      setSavingTrack(true);
      try {
        await recovery.save(track.metadata.id);
        if (!controller.signal.aborted) {
          setNotice(frozenStatus4Text("studio.frozenStatus4.music.generatedSaved", "음원을 생성해 이 기기에 저장했어요. 재생 버튼으로 들어보세요."));
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setNotice(frozenStatus4Text("studio.frozenStatus4.music.generatedSaveUnconfirmed", { detail: reason instanceof Error ? reason.message : "" }, "음원은 생성됐지만 저장 완료를 확인하지 못했어요. MP3를 먼저 다운로드하거나 같은 음원을 기기에 다시 저장해 주세요. {detail}"));
        }
      }
    } catch (reason) {
      if (controller.signal.aborted) return;
      const message = await getApiErrorMessage(
        reason,
        frozenStatus4Text("studio.frozenStatus4.music.generateFailed", "음악 생성에 실패했어요. 자동 재시도하지 않아요."),
      );
      if (!controller.signal.aborted) setError(message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
        setSavingTrack(false);
      }
    }
  };

  const saveAgain = async (track: LocalMusicTrack) => {
    if (pending.current) throw new StudioMusicPageError("saveWhilePending");
    await recovery.save(track.metadata.id);
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.savedExisting", "기존 음원을 기기에 저장했어요. 외부 AI 생성 요청은 보내지 않았어요."));
  };

  const remove = async (track: LocalMusicTrack) => {
    if (pending.current) throw new StudioMusicPageError("deleteWhilePending");
    await recovery.remove(track.metadata.id);
    setNotice(frozenStatus4Text("studio.frozenStatus4.music.trackDeleted", "이 기기의 음원을 삭제했어요."));
  };

  const refresh = async () => {
    if (pending.current) return;
    try {
      await recovery.load();
      setNotice(frozenStatus4Text("studio.frozenStatus4.music.libraryRefreshed", "보관함을 다시 확인했어요. 저장되지 않은 음원도 화면에 유지돼요."));
    } catch {
      // The store exposes its read error without discarding existing output.
    }
  };

  const importExternalTrack = async (track: LocalMusicTrack) => {
    const currentLibrary = recovery.getSnapshot();
    if (pending.current || lyricsPending.current || currentLibrary.loading || !currentLibrary.loaded
      || currentLibrary.loadError || currentLibrary.pendingIds.length) {
      throw new StudioMusicPageError("importWhilePending");
    }
    if (currentLibrary.tracks.length >= 20) {
      throw new StudioMusicPageError("libraryFull");
    }
    recovery.retain(track);
    setQuery("");
    setOnlyWork(false);
    setOnlyEpisode(false);
    setSavingTrack(true);
    try {
      await recovery.save(track.metadata.id);
    } catch (reason) {
      setNotice(frozenStatus4Text("studio.frozenStatus4.music.fileSaveUnconfirmed", "파일은 화면에 유지되지만 기기 저장 완료를 확인하지 못했어요. 먼저 음원 파일을 별도로 보관해 주세요."));
      throw reason;
    } finally {
      setSavingTrack(false);
    }
  };

  const preview = (() => {
    try {
      return buildMusicPrompt({ ...brief, rightsConfirmed: true });
    } catch {
      return "장면 설명과 음악 설정을 입력하면 생성 프롬프트를 확인할 수 있어요.";
    }
  })();

  const visibleTracks = tracks.filter((track) => {
    const matchesWork = !onlyWork || !workId || track.metadata.brief.workId === workId;
    const matchesEpisode = !onlyEpisode
      || !episodeId
      || track.metadata.brief.episodeId === episodeId;
    const matchesQuery = `${track.metadata.brief.title} ${track.metadata.brief.scene}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase());
    return matchesWork && matchesEpisode && matchesQuery;
  });

  const publicationTracks = useMemo(
    () => workId ? tracks.filter((track) => track.metadata.brief.workId === workId) : [],
    [tracks, workId],
  );

  const flow = musicOstFlow({
    briefReady: Boolean(brief.title.trim() && brief.scene.trim()),
    trackCount: tracks.length,
    savedCount: savedIds.length,
    bgmLinked: Boolean(bgmLinkedTrackId),
  });

  const routeScope = workId
    ? episodeId
      ? frozenStatus4Text("studio.frozenStatus4.music.scopeLinkedEpisode", { work: workId, episode: episodeId }, "새 음악 연결 작품: {work} · 회차: {episode}")
      : frozenStatus4Text("studio.frozenStatus4.music.scopeLinked", { work: workId }, "새 음악 연결 작품: {work}")
    : frozenStatus4Text("studio.frozenStatus4.music.scopeUnlinked", "새 음악은 특정 작품에 연결하지 않아요.");

  const leave = () => {
    if (needsLeaveWarning && !window.confirm(bt("생성·저장이 진행 중이거나 저장 확인이 필요한 음원이 있어요. MP3를 먼저 보관해 주세요. 그래도 나갈까요?", "Audio is still generating or waiting for save confirmation. Keep your MP3 first. Leave anyway?"))) return;
    void navigate(workId ? `/showcase/work/${encodeURIComponent(workId)}` : "/studio");
  };

  const alerts = { onNotice: (message: string) => { setError(""); setNotice(message); }, onError: (message: string) => { setNotice(""); setError(message); } };
  const importLocked = busy || lyricsBusy || libraryLoading || Boolean(library.loadError) || pendingIds.length > 0;
  const keepBlocked = !ownerId
    ? bt("로그인하면 내 음악에 담을 수 있어요.", "Sign in to keep this in My music.")
    : tracks.length >= 20 ? bt("보관함이 20곡으로 가득 찼어요.", "Your library is full (20 tracks).") : "";

  const keepSound = async (item: FlowImportableItem) => {
    if (keepingId || importLocked || keepBlocked) return;
    setKeepingId(item.data.id);
    alerts.onError("");
    try {
      await importExternalTrack(await importFlowSound(item, brief, ownerId, ko));
      alerts.onNotice(bt(`내 음악에 담았어요 · ${item.data.labelKo}`, `Added ${item.data.labelEn} to my music.`));
    } catch (reason) {
      alerts.onError(resolveStudioMusicPageError(reason)
        ?? (reason instanceof Error ? reason.message : bt("내 음악에 담지 못했어요.", "Couldn't add this to my music.")));
    } finally {
      setKeepingId(null);
    }
  };

  const statusLines = (
    <StudioMusicStatusLines busy={busy} savingTrack={savingTrack} lyricsBusy={lyricsBusy} notice={notice} error={error} />
  );
  const making = step === "brief" || step === "create";

  return (
    <Container size="wide" className="break-keep py-4 text-fg sm:py-6">
      <div data-testid="studio-music-page">
        <MusicListeningRoom
          onMake={() => openStep(making ? step : "brief")}
          onKeep={(item) => void keepSound(item)}
          keepingId={keepingId}
          keepBlocked={keepBlocked}
          keepDisabled={keepingId !== null || importLocked}
          more={[
            { id: "library", label: bt(`내 음악 ${tracks.length}`, `My music ${tracks.length}`), icon: Headphones, opensPanel: true, onSelect: () => openStep("listen") },
            { id: "import", label: bt("파일 가져오기", "Import a file"), icon: FileAudio, opensPanel: true, onSelect: () => openStep("create", "import") },
            { id: "tools", label: bt("다른 도구로 만들기", "Use another tool"), icon: PlugZap, opensPanel: true, onSelect: () => openStep("create", "tools") },
            { id: "connect", label: bt("작품에 연결", "Link to a work"), icon: Link2, opensPanel: true, onSelect: () => openStep("connect") },
            { id: "leave", label: workId ? bt("작품으로 돌아가기", "Back to the work") : bt("툰스튜디오로", "Back to ToonStudio"), icon: ArrowLeft, onSelect: leave },
          ]}
        >
          <StudioMusicVisualHero starterCount={ANIME_OST_STARTERS.length} />
          {sheetOpen ? null : <div className="mt-4 empty:hidden">{statusLines}</div>}
        </MusicListeningRoom>

        <WorkbenchSheet title={bt("음악 만들기", "Make music")} open={sheetOpen} onClose={closeSheet}>
          <div ref={sheetTop} className="grid grid-cols-[minmax(0,1fr)] gap-5">
            <MusicOstFlow steps={flow} active={step} onSelect={openStep} />
            <div className="empty:hidden">{statusLines}</div>

            <form
              id="music-brief"
              noValidate
              hidden={!making}
              onSubmit={(event) => void submit(event)}
              aria-label={translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "오리지널 애니 OST 만들기")}
            >
              <div hidden={step !== "brief"}>
                <MusicBriefStep
                  brief={brief}
                  busy={busy}
                  lyricsBusy={lyricsBusy}
                  routeScope={routeScope}
                  patch={patch}
                  onChooseCreationMode={chooseCreationMode}
                  onApplyAnimeOstStarter={applyAnimeOstStarter}
                  onApplyTheme={applyTheme}
                  onNext={() => openStep("create")}
                />
              </div>
              <div hidden={step !== "create"}>
                <MusicCreateStep
                  brief={brief}
                  busy={busy}
                  savingTrack={savingTrack}
                  lyricsBusy={lyricsBusy}
                  ready={!libraryLoading && !library.loadError && pendingIds.length === 0
                    && brief.workId === workId && brief.episodeId === episodeId
                    && Boolean(ownerId) && status?.enabled === true && brief.rightsConfirmed}
                  prompt={preview}
                  serviceStatus={(
                    <StudioMusicServiceStatusBanner
                      status={status}
                      statusError={statusError}
                      ownerId={ownerId}
                      buttonClass={LINE_BUTTON}
                      onRetryStatus={() => setStatusAttempt((value) => value + 1)}
                      onJumpImport={() => setOtherWay("import")}
                    />
                  )}
                  patch={patch}
                  onLyricsTyped={(lyrics) => { lyricsDraft.current = lyrics; patch({ lyrics }); }}
                  onChooseCreationMode={chooseCreationMode}
                  onGenerateLyrics={() => void generateLyrics()}
                  onCancelLyrics={cancelLyrics}
                  onCancel={cancel}
                />
              </div>
            </form>

            <div hidden={step !== "create"} className="grid gap-3">
              <SiteDisclosure id="music-import" title={bt("가진 파일 가져오기", "Import my own file")} icon={FileAudio}
                open={otherWay === "import"} onToggle={(open) => setOtherWay((now) => (open ? "import" : now === "import" ? "" : now))}>
                <MusicExternalImportPanel brief={brief} ownerId={ownerId} trackCount={tracks.length} disabled={importLocked}
                  onImport={async (track) => { await importExternalTrack(track); openStep("listen"); }} {...alerts} />
              </SiteDisclosure>
              <SiteDisclosure title={bt("다른 도구로 만들기", "Use another tool")} icon={PlugZap}
                open={otherWay === "tools"} onToggle={(open) => setOtherWay((now) => (open ? "tools" : now === "tools" ? "" : now))}>
                <MusicProviderToolkit brief={brief} prompt={preview} {...alerts} />
              </SiteDisclosure>
            </div>

            <div hidden={step !== "listen"}>
              <StudioMusicLibrarySection
                ownerId={ownerId}
                workId={workId}
                episodeId={episodeId}
                tracks={tracks}
                visibleTracks={visibleTracks}
                savedIds={savedIds}
                pendingIds={pendingIds}
                unsavedCount={unsavedCount}
                busy={busy}
                libraryLoading={libraryLoading}
                loadError={library.loadError}
                query={query}
                onlyWork={onlyWork}
                onlyEpisode={onlyEpisode}
                onQueryChange={setQuery}
                onOnlyWorkChange={setOnlyWork}
                onOnlyEpisodeChange={setOnlyEpisode}
                onRefresh={refresh}
                onSaveAgain={saveAgain}
                onRemove={remove}
                onReuseTrack={(track) => {
                  briefEditSeqRef.current += 1;
                  lyricsDraft.current = track.metadata.brief.lyrics;
                  setBrief(scopeMusicBrief(track.metadata.brief, workId, episodeId));
                  setNotice(frozenStatus4Text("studio.frozenStatus4.music.previousSettingsLoaded", "이전 설정을 불러왔어요. 내용을 수정한 뒤 생성하면 새로운 유료 요청이 접수돼요."));
                  openStep("brief");
                }}
              />
            </div>

            <div hidden={step !== "connect"}>
              {workId && publicationTracks.length > 0 ? (
                <MusicPublicationPanel key={`${workId}:${episodeId ?? ""}`} workId={workId} tracks={publicationTracks} onLinked={setBgmLinkedTrackId} />
              ) : (
                <MusicPublicationHint workLinked={Boolean(workId)} />
              )}
            </div>
          </div>
        </WorkbenchSheet>
      </div>
    </Container>
  );
}

export function StudioMusicPage() {
  const session = useSession();
  const ownerId = session.data?.user.id ?? "";
  return <StudioMusicWorkspace key={ownerId || translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "en", "guest")} ownerId={ownerId} />;
}
