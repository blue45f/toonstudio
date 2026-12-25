import { AlertTriangle, ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { SpaceAccessGuardGlyph } from "./VirtualOfficeVisualDiagrams";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { StudioLiveCollaborationProvider } from "../live/StudioLiveCollaborationProvider";
import { StudioProjectSpaceLiveLayer } from "./StudioProjectSpaceLiveLayer";
import { useStudioLiveTransportAuth } from "../live/use-studio-live-transport-auth";
import { readStudioVirtualArtStyle, writeStudioVirtualArtStyle, type StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import { resolveStudioVirtualBuiltinWorld } from "./studio-virtual-space-campus-world";
import { parseCodeInviteFragment } from "./studio-virtual-space-entry-code";
import {
  normalizeStudioVirtualSpaceNickname,
  readStudioVirtualSpaceAvatarIndex,
  readStudioVirtualSpaceEntryPreference,
  studioVirtualSpaceNicknameFromAccount,
  validStudioVirtualSpaceAvatarIndex,
  validStudioVirtualSpaceStoredAvatarIndex,
  writeStudioVirtualSpaceEntryPreference,
} from "./studio-virtual-space-entry-preference";
import { readStudioVirtualExperiencePreference } from "./studio-virtual-space-experience-preference";
import { STUDIO_VIRTUAL_SPACE_AUTO_AVATAR } from "./studio-virtual-space-model";
import {
  clearStudioGuestSession,
  createStudioGuestSession,
  parseStudioGuestInviteFragment,
  readStudioGuestSession,
  writeStudioGuestSession,
  type StudioGuestSession,
} from "./studio-virtual-space-guest-session";
import {
  clearStudioVirtualSpaceLastPosition,
  readStudioVirtualSpaceLastPosition,
  studioVirtualSpaceResumeDecision,
} from "./studio-virtual-space-last-position";
import {
  readStudioVirtualPlaceId,
  studioVirtualPlaceById,
  studioVirtualPlaceSearch,
} from "./studio-virtual-space-place-world";
import {
  clearStudioVirtualSpaceSessionPoint,
  studioVirtualSpacePositionScope,
  writeStudioVirtualSpaceSessionPoint,
} from "./studio-virtual-space-session-position";
import { isStudioSpatialInviteToken } from "./studio-spatial-invite-context";
import { verifyStudioSpaceEntryCode, verifyStudioSpatialInvite } from "./studio-virtual-space-access-client";
import { StudioVirtualSpaceEntryLobby } from "./StudioVirtualSpaceEntryLobby";
import type { StudioEntryCodeEntryResult } from "./StudioVirtualSpaceEntryCodePanel";
import type { VirtualSpaceExperienceProps } from "./studio-virtual-space-page-props";
import {
  createStudioVirtualDemoPreviewTransportFactory,
  isStudioVirtualDemoPreviewProject,
} from "./studio-virtual-space-local-preview-transport";
import { useStudioWorldPublication } from "./world-publication/use-studio-world-publication";
import { resolveStudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";

function decodeProjectId(projectId: string): string {
  try {
    return decodeURIComponent(projectId);
  } catch {
    return projectId;
  }
}

function validProjectId(projectId: string): boolean {
  return Boolean(projectId && projectId !== "." && projectId !== ".." && projectId.length <= 160 && !projectId.includes("\\"));
}

/** 게스트가 제시한 자격. 링크로 막 도착한 자격(fragment)과 이전에 검증돼 저장된 자격(stored)을 구분한다. */
interface SpaceAccessCredential {
  readonly source: "fragment" | "stored";
  readonly kind: "invite" | "code";
  readonly value: string;
}

/** 서버가 거절한 자격의 사유별 로비 안내(F-B06-1: 조용한 로비 착지 금지). */
const ACCESS_DENIAL_COPY: Readonly<Record<string, { readonly ko: string; readonly en: string }>> = {
  "not-found": {
    ko: "확인할 수 없는 초대예요. 링크가 올바른지, 초대를 보낸 사람에게 다시 확인해 주세요.",
    en: "We couldn't find this invitation. Check the link, or ask the sender to confirm it.",
  },
  expired: {
    ko: "만료된 초대예요. 보낸 사람에게 새 초대를 요청해 주세요.",
    en: "This invitation has expired. Ask the sender for a new one.",
  },
  revoked: {
    ko: "취소된 초대예요. 보낸 사람에게 확인해 주세요.",
    en: "This invitation was revoked. Please check with the sender.",
  },
  consumed: {
    ko: "이미 사용된 초대예요. 이미 팀에 참여했다면 로그인하면 바로 입장할 수 있어요.",
    en: "This invitation was already used. If you already joined the team, sign in to enter.",
  },
  "space-mismatch": {
    ko: "이 공간에 대한 초대가 아니에요. 링크가 올바른지 확인해 주세요.",
    en: "This invitation is for a different space. Please check the link.",
  },
  locked: {
    ko: "시도가 너무 많아 이 공간이 잠시 잠겼어요. 잠시 후 다시 시도해 주세요.",
    en: "Too many attempts — this space is briefly locked. Please try again shortly.",
  },
};

export function StudioVirtualSpacePage({ projectIdOverride, projectTitle, homeHeader, personal = false, Experience: VirtualSpaceExperience }: { readonly projectIdOverride?: string; readonly projectTitle?: string; readonly homeHeader?: ReactNode; readonly personal?: boolean; readonly Experience: ComponentType<VirtualSpaceExperienceProps> }) {
  const bt = useBilingual("StudioVirtualSpacePage");
  const { projectId = "" } = useParams<{ projectId: string }>();
  const decodedProjectId = projectIdOverride ?? decodeProjectId(projectId);
  const location = useLocation();
  const initialEntryPreference = useMemo(() => readStudioVirtualSpaceEntryPreference(), []);
  const [entryAvatarIndex, setEntryAvatarIndex] = useState(initialEntryPreference.avatarIndex);
  const [entryArtStyle, setEntryArtStyle] = useState<StudioVirtualArtStyleKey>(() => readStudioVirtualArtStyle());
  const [entryNickname, setEntryNickname] = useState(initialEntryPreference.nickname);
  const lobbyRequested = new URLSearchParams(location.search).get("lobby") === "1";
  // 비차단 게스트 즉시 진입: 첫 방문자는 로비 모달 없이 바로 스튜디오에 입장하며
  // 인스페이스 프로필 팝오버에서 닉네임·아바타를 변경한다(?lobby=1 또는 초대 검증 대기 시에만 로비 표시).
  const [entryRequested, setEntryOpen] = useState(() => lobbyRequested);
  const session = useSession();
  const guestInvite = useMemo(() => parseStudioGuestInviteFragment(location.hash), [location.hash]);
  // #code=XXXXXX 코드 초대도 같은 게스트 세션 흐름으로 태우되, 초대 토큰과
  // 마찬가지로 서버 검증(access 게이트)을 통과해야만 세션이 생긴다(F-B06-1).
  const codeInvite = useMemo(() => parseCodeInviteFragment(location.hash), [location.hash]);
  const [guestSession, setGuestSession] = useState<StudioGuestSession | null>(() => readStudioGuestSession());
  // 저장된 게스트 세션은 그 공간의 세션일 때만 이 페이지의 자격이 된다.
  const guestSessionForSpace = guestSession && guestSession.spaceId === decodedProjectId ? guestSession : null;
  const isGuest = !personal && session.ready && !session.data
    && (guestInvite.token !== null || codeInvite !== null || guestSessionForSpace !== null);
  // 자격 기반 입장 게이트(F-B06-1): 자격이 제시된 경우에만 서버로 검증한다.
  // 막 도착한 자격은 확인 불가(unavailable)여도 통과시키지 않고(fail-closed),
  // 저장된 자격은 발급 시점에 이미 검증됐으므로 확인 불가만으로 내쫓지 않는다.
  const accessCredential = useMemo<SpaceAccessCredential | null>(() => {
    if (guestInvite.token) return { source: "fragment", kind: "invite", value: guestInvite.token };
    if (codeInvite) return { source: "fragment", kind: "code", value: codeInvite };
    if (guestSessionForSpace) {
      return {
        source: "stored",
        kind: isStudioSpatialInviteToken(guestSessionForSpace.inviteToken) ? "invite" : "code",
        value: guestSessionForSpace.inviteToken,
      };
    }
    return null;
  }, [guestInvite.token, codeInvite, guestSessionForSpace]);
  const returningGuest = guestSessionForSpace && guestSessionForSpace.inviteToken === accessCredential?.value ? guestSessionForSpace : null;
  const [admittedGuest, setAdmittedGuest] = useState<StudioGuestSession | null>(null);
  // 같은 공간을 새로 열어도 저장된 초대는 서버 확인 후에만 무대에 연결한다.
  const entryOpen = entryRequested || (isGuest && (!returningGuest || admittedGuest !== returningGuest));
  const [accessGate, setAccessGate] = useState<"idle" | "checking" | "allowed" | "unavailable">("idle");
  const [accessDenial, setAccessDenial] = useState<string | null>(null);
  const [accessRetry, setAccessRetry] = useState(0);
  useEffect(() => {
    if (!entryOpen || personal || !session.ready || session.data || !accessCredential) {
      setAccessGate("idle");
      return;
    }
    let cancelled = false;
    setAccessGate("checking");
    setAccessDenial(null);
    const verification = accessCredential.kind === "invite"
      ? verifyStudioSpatialInvite(accessCredential.value, { kind: "project-space", projectId: decodedProjectId })
      : verifyStudioSpaceEntryCode(decodedProjectId, accessCredential.value);
    void verification.then((result) => {
      if (cancelled) return;
      if (result.status === "valid") {
        setAccessGate("allowed");
        if (returningGuest) {
          setEntryNickname(returningGuest.nickname);
          if (!lobbyRequested) {
            setAdmittedGuest(returningGuest);
            setEntryOpen(false);
          }
        }
      } else if (result.status === "invalid") {
        setEntryOpen(true);
        setAccessGate("idle");
        setAccessDenial(result.reason);
        if (accessCredential.source === "stored") {
          // 서버가 거절한 저장 세션은 더 이상 자격이 아니다 — 지우되 사유는 로비에 남긴다.
          clearStudioGuestSession();
          setGuestSession(null);
        }
      } else {
        if (returningGuest) setEntryNickname(returningGuest.nickname);
        setAccessGate("unavailable");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [accessCredential, accessRetry, decodedProjectId, entryOpen, lobbyRequested, personal, returningGuest, session.data, session.ready]);
  const accessBlocked = Boolean(isGuest && accessCredential && (
    accessGate === "checking"
    || accessGate === "idle"
    || accessDenial !== null
    || (accessGate === "unavailable" && accessCredential.source === "fragment")
  ));
  const accessNotice = accessDenial !== null
    ? { tone: "error" as const, ...(ACCESS_DENIAL_COPY[accessDenial] ?? ACCESS_DENIAL_COPY["not-found"]) }
    : !isGuest || !accessCredential
      ? null
      : accessGate === "checking" || accessGate === "idle"
        ? { tone: "info" as const, ko: "초대 자격을 확인하고 있어요…", en: "Checking your invitation…" }
        : accessGate === "unavailable" && accessCredential.source === "fragment"
          ? {
              tone: "error" as const,
              ko: "초대 자격을 확인하지 못했어요. 연결 상태를 확인한 뒤 다시 확인해 주세요.",
              en: "We couldn't verify your invitation. Check your connection and try again.",
            }
          : null;
  const userId = session.data?.user.id ?? null;
  const accountNickname = studioVirtualSpaceNicknameFromAccount(session.data?.user.name);
  useEffect(() => {
    if (entryNickname.trim()) return;
    setEntryNickname(accountNickname ?? bt("크리에이터", "Creator"));
  }, [accountNickname, bt, entryNickname]);
  const publication = useStudioWorldPublication(decodedProjectId, userId, !entryOpen && !personal && session.ready && Boolean(userId)
    && validProjectId(decodedProjectId) && !/^(?:virtual-demo|draft|local)(?:$|[:_-])/u.test(decodedProjectId));
  const baseTransportFactory = useStudioLiveTransportAuth({
    authReady: !entryOpen && session.ready && !personal,
    userId: personal ? null : userId,
  });
  const isDemoPreview = !personal && isStudioVirtualDemoPreviewProject(decodedProjectId);
  const transportFactory = useMemo(
    () => (
      !entryOpen && session.ready && isDemoPreview
        ? createStudioVirtualDemoPreviewTransportFactory(baseTransportFactory)
        : baseTransportFactory
    ),
    [baseTransportFactory, entryOpen, isDemoPreview, session.ready],
  );
  const publicNickname = normalizeStudioVirtualSpaceNickname(entryNickname)
    ?? accountNickname
    ?? bt("게스트 크리에이터", "Guest creator");
  const participant = useMemo(() => {
    if (personal || !session.ready || !transportFactory) return null;
    const role = session.data
      ? ("editor" as const)
      : (isGuest && Boolean(admittedGuest || returningGuest))
        ? ("commenter" as const)
        : ("viewer" as const);
    return {
      displayName: publicNickname,
      role,
    };
  }, [admittedGuest, isGuest, personal, publicNickname, returningGuest, session.data, session.ready, transportFactory]);

  useDocumentTitle(`${personal ? bt("나의 스튜디오", "My studio") : bt("협업 스튜디오", "Collaboration Studio")} · ToonStudio`);

  // 위치 복원(W-2): 로그인 사용자의 마지막 위치 기록을 읽어 복원 방식을 정한다.
  const navigate = useNavigate();
  const [resumeChoiceMade, setResumeChoiceMade] = useState(false);
  const currentPlaceId = readStudioVirtualPlaceId(location.search, personal);
  const resumeRecord = !personal && session.ready && session.data
    ? readStudioVirtualSpaceLastPosition(decodedProjectId)
    : null;
  const resumeDecision = studioVirtualSpaceResumeDecision(resumeRecord, currentPlaceId);
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const sessionActiveKey = `toonspectrum:virtual-space:session-active:${decodedProjectId}`;
  const returningInSession = useMemo(() => {
    if (searchParams.has("zone") || searchParams.has("place") || searchParams.get("worldEdit") === "1") return true;
    try {
      return typeof window !== "undefined" && window.sessionStorage.getItem(sessionActiveKey) === "1";
    } catch {
      return false;
    }
  }, [searchParams, sessionActiveKey]);
  // 게이트는 새 탭 최초 입장 전에만 평가한다. 3D 작업실 등 하위 경로를 다녀왔거나 이미 입장한 뒤에는 로비로 되돌리지 않는다.
  const enteredRef = useRef(false);
  const resumeGate = resumeDecision === "ask" && !resumeChoiceMade && !enteredRef.current && !returningInSession && !lobbyRequested;
  if (!entryOpen && !resumeGate) {
    enteredRef.current = true;
    try {
      if (typeof window !== "undefined") window.sessionStorage.setItem(sessionActiveKey, "1");
    } catch {
      // sessionStorage 접근 불가 환경에서는 ref 가드만 유지한다.
    }
  }
  // 같은 장소 복원은 묻지 않는다: Experience가 마운트되기 전, 렌더 단계에서 세션 위치로 심어 둔다.
  const seededResumeRef = useRef<string | null>(null);
  if (
    !personal
    && resumeRecord
    && resumeDecision === "silent"
    && readStudioVirtualExperiencePreference().startLocation === "last"
  ) {
    const seedKey = `${resumeRecord.placeId}:${resumeRecord.point.x}:${resumeRecord.point.y}`;
    if (seededResumeRef.current !== seedKey) {
      seededResumeRef.current = seedKey;
      const targetWorld = resolveStudioVirtualBuiltinWorld(resumeRecord.placeId, personal);
      writeStudioVirtualSpaceSessionPoint(
        studioVirtualSpacePositionScope(decodedProjectId, false, targetWorld.positionPlaceId),
        resumeRecord.point,
      );
    }
  }
  const enterGuest = (token: string, nickname: string) => {
    const guest = guestSessionForSpace?.inviteToken === token
      ? { ...guestSessionForSpace, nickname }
      : createStudioGuestSession({ token, spaceId: decodedProjectId, nickname, spawn: guestInvite.spawn });
    writeStudioGuestSession(guest);
    setGuestSession(guest);
    setAdmittedGuest(guest);
    setEntryNickname(nickname);
    setAccessDenial(null);
    setResumeChoiceMade(true);
    setEntryOpen(false);
    if (guestInvite.token || codeInvite) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  };
  const completeEntry = (resume: boolean) => {
    const resolvedNickname = normalizeStudioVirtualSpaceNickname(entryNickname);
    if (!resolvedNickname) return;
    // 자격이 제시된 게스트는 서버 검증을 통과하기 전에는 세션을 만들지 않는다(F-B06-1).
    if (accessBlocked) return;
    if (isGuest && accessCredential) {
      enterGuest(accessCredential.value, resolvedNickname);
      return;
    }
    if (!validStudioVirtualSpaceAvatarIndex(entryAvatarIndex)) return;
    if (resumeRecord && resume) {
      const targetWorld = resolveStudioVirtualBuiltinWorld(resumeRecord.placeId, personal);
      writeStudioVirtualSpaceSessionPoint(
        studioVirtualSpacePositionScope(decodedProjectId, false, targetWorld.positionPlaceId),
        resumeRecord.point,
      );
      if (resumeRecord.placeId !== currentPlaceId) {
        const nextSearch = new URLSearchParams(studioVirtualPlaceSearch(location.search, resumeRecord.placeId, personal));
        // 이어서 시작에서는 딥링크 입구보다 저장 좌표가 우선하도록 일회성 표시를 남긴다(Experience가 소비 후 제거).
        nextSearch.set("resume", "1");
        const value = nextSearch.toString();
        navigate({ pathname: location.pathname, search: value ? `?${value}` : "" });
      }
    } else if (resumeRecord && resumeDecision === "ask") {
      // 처음부터: 지난 기록과 그 장소·현재 장소의 세션 위치를 지워 스폰에서 시작한다.
      clearStudioVirtualSpaceLastPosition(decodedProjectId);
      const recordWorld = resolveStudioVirtualBuiltinWorld(resumeRecord.placeId, personal);
      clearStudioVirtualSpaceSessionPoint(studioVirtualSpacePositionScope(decodedProjectId, false, recordWorld.positionPlaceId));
      const currentWorld = resolveStudioVirtualBuiltinWorld(currentPlaceId, personal);
      if (currentWorld.positionPlaceId !== recordWorld.positionPlaceId) {
        clearStudioVirtualSpaceSessionPoint(studioVirtualSpacePositionScope(decodedProjectId, false, currentWorld.positionPlaceId));
      }
    }
    setEntryNickname(resolvedNickname);
    void writeStudioVirtualSpaceEntryPreference(entryAvatarIndex, resolvedNickname);
    void writeStudioVirtualArtStyle(entryArtStyle);
    setResumeChoiceMade(true);
    setEntryOpen(false);
  };

  if (!validProjectId(decodedProjectId)) {
    return (
      <Container size="wide" className="py-10">
        <section className="rounded-3xl border border-line bg-card p-6" role="alert">
          <SpaceAccessGuardGlyph />
          <h1 className="inline-flex items-center gap-2 text-xl font-bold">
            <AlertTriangle className="size-5 text-warn" aria-hidden="true" />
            {bt("프로젝트를 찾을 수 없어요.", "Project not found.")}
          </h1>
          <Link href="/studio" className={buttonClass({ className: "mt-5 inline-flex items-center gap-1.5" })}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {bt("내 작업으로", "Go to My work")}
          </Link>
        </section>
      </Container>
    );
  }

  if (entryOpen || resumeGate) {
    const guestMode = isGuest;
    const stageKind = resolveStudioVirtualStageKind({ engineMode: "2d",
      authoringMode: new URLSearchParams(location.search).get("worldEdit") === "1" && !isGuest, search: location.search });
    return <StudioVirtualSpaceEntryLobby
      stageKind={stageKind} identity={`space:${decodedProjectId}`}
      avatarIndex={entryAvatarIndex}
      artStyle={entryArtStyle}
      nickname={entryNickname}
      returning={initialEntryPreference.confirmed && !guestMode}
      personal={personal}
      guestMode={guestMode}
      projectName={personal ? bt("나의 스튜디오", "My studio") : (projectTitle?.trim() || bt("팀 작업실", "Team workspace"))}
      onAvatarIndex={setEntryAvatarIndex}
      onArtStyle={setEntryArtStyle}
      onNickname={setEntryNickname}
      resumePlace={resumeGate && resumeRecord
        ? { labelKo: studioVirtualPlaceById(resumeRecord.placeId).labelKo, labelEn: studioVirtualPlaceById(resumeRecord.placeId).labelEn }
        : null}
      onResume={() => completeEntry(true)}
      accessNotice={accessNotice}
      accessBlocked={accessBlocked}
      onRetryAccess={accessGate === "unavailable" ? () => setAccessRetry((count) => count + 1) : undefined}
      initialEntryCode={codeInvite}
      onEnterWithCode={session.data ? undefined : async (code): Promise<StudioEntryCodeEntryResult> => {
        // 코드는 서버 발급 기록과 대조한 뒤에만 세션을 만든다(F-B06-1).
        const verification = await verifyStudioSpaceEntryCode(decodedProjectId, code);
        if (verification.status === "unavailable") return { ok: false, reason: "unavailable" };
        if (verification.status === "invalid") {
          return { ok: false, reason: verification.reason, retryAfterSeconds: verification.retryAfterSeconds };
        }
        const resolvedNickname = normalizeStudioVirtualSpaceNickname(entryNickname) ?? publicNickname;
        enterGuest(code, resolvedNickname);
        return { ok: true };
      }}
      onEnter={() => completeEntry(false)}
    />;
  }

  // 무대 렌더러는 순수 2D 오피스 캔버스(StudioOffice2dCanvas)로 단일화되어 있으며, 레거시 Phaser 무대는
  // 월드 저작(`worldEdit=1`) 및 `?stage=legacy` 호환 경로로만 격리되어 있다.
  // 팀·게스트 공간은 Yjs 공간 CRDT 문서를 활성화하고, 개인 솔로 공간은 로컬 영속을 사용한다.
  return (
    <StudioLiveCollaborationProvider
        workId={decodedProjectId}
        participant={participant}
        currentPageId="virtual-space"
        currentTool="spatial-presence"
        outboxScope={personal ? null : userId}
        transportFactory={transportFactory}
        serverRequired
        ephemeralOnly={personal}
        showHuddleLauncher={false}
      >
        <StudioProjectSpaceLiveLayer workId={decodedProjectId} enabled={!personal && Boolean(session.data) && !entryOpen} />
        <VirtualSpaceExperience
          key={JSON.stringify([decodedProjectId, userId, publication.snapshot.active?.scope ?? "bundled"])}
          publication={publication}
          projectId={decodedProjectId}
          initialAvatarIndexOverride={entryAvatarIndex}
          initialArtStyleOverride={entryArtStyle}
          nickname={publicNickname}
          onNicknameChange={(value) => {
            const resolvedNickname = normalizeStudioVirtualSpaceNickname(value);
            if (!resolvedNickname) return;
            if (isGuest && returningGuest) {
              enterGuest(returningGuest.inviteToken, resolvedNickname);
              return;
            }
            const latestPreference = readStudioVirtualSpaceEntryPreference();
            const storedAvatarIndex = readStudioVirtualSpaceAvatarIndex();
            const nextAvatarIndex = latestPreference.confirmed && validStudioVirtualSpaceStoredAvatarIndex(storedAvatarIndex)
              ? storedAvatarIndex
              : validStudioVirtualSpaceStoredAvatarIndex(entryAvatarIndex)
                ? entryAvatarIndex
                : STUDIO_VIRTUAL_SPACE_AUTO_AVATAR;
            setEntryNickname(resolvedNickname);
            setEntryAvatarIndex(nextAvatarIndex);
            void writeStudioVirtualSpaceEntryPreference(nextAvatarIndex, resolvedNickname);
          }}
          homeHeader={homeHeader}
          personal={personal}
          preparing={!personal && (!session.ready || !transportFactory)}
          signedIn={!personal && Boolean(session.data)}
          isGuest={isGuest}
          guestSpawn={guestSessionForSpace?.spawn ?? guestInvite.spawn}
          entryJustConfirmed={!initialEntryPreference.confirmed}
        />
    </StudioLiveCollaborationProvider>
  );
}

export default StudioVirtualSpacePage;
