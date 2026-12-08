import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { issueStudioSpaceEntryCode } from "./studio-virtual-space-access-client";
import {
  createEntryCode,
  createEntryCodeRecord,
  type StudioEntryCodeRecord,
} from "./studio-virtual-space-entry-code";

export type StudioVirtualInviteIssuanceStatus =
  | "idle"
  | "issuing"
  | "server-live"
  | "local-fallback"
  | "local-only";

export interface UseStudioVirtualSpaceInviteCodeOptions {
  readonly projectId: string;
  readonly spaceName: string;
  readonly personal: boolean;
  readonly signedIn: boolean;
  readonly isGuest: boolean;
  readonly serverAvailable: boolean;
  readonly inviteSurfaceOpen: boolean;
  readonly spaceUrlBase: string;
  readonly notify?: (message: string, tone?: "info" | "success" | "warn") => void;
  readonly bt?: (ko: string, en: string) => string;
}

export interface StudioVirtualSpaceInviteState {
  readonly inviteRecord: StudioEntryCodeRecord;
  readonly inviteLink: string;
  readonly status: StudioVirtualInviteIssuanceStatus;
  readonly hostedEligible: boolean;
  readonly reissueInvite: (force?: boolean) => Promise<void>;
}

const INVITE_ISSUE_THROTTLE_MS = 8_000;
const sessionIssuedCache = new Map<string, StudioEntryCodeRecord>();

export function clearSessionInviteCodeCacheForTest(): void {
  sessionIssuedCache.clear();
}

export function isHostedSpaceInviteEligible(input: {
  readonly projectId: string;
  readonly personal: boolean;
  readonly signedIn: boolean;
  readonly isGuest: boolean;
}): boolean {
  if (input.personal || !input.signedIn || input.isGuest) return false;
  const trimmed = input.projectId.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return false;
  return !/^(?:virtual-demo|draft|local)(?:$|[:_-])/u.test(trimmed);
}

export function useStudioVirtualSpaceInviteCode({
  projectId,
  spaceName,
  personal,
  signedIn,
  isGuest,
  serverAvailable,
  inviteSurfaceOpen,
  spaceUrlBase,
  notify,
  bt = (ko) => ko,
}: UseStudioVirtualSpaceInviteCodeOptions): StudioVirtualSpaceInviteState {
  const fallbackCode = useMemo(() => {
    try {
      return createEntryCode();
    } catch {
      return "ST24AB";
    }
  }, []);
  const [fallbackIssuedAt] = useState(() => Date.now());
  const fallbackRecord = useMemo<StudioEntryCodeRecord>(
    () =>
      createEntryCodeRecord({ code: fallbackCode, spaceId: projectId, spaceName, now: fallbackIssuedAt })
      ?? {
        code: fallbackCode,
        spaceId: projectId,
        spaceName: spaceName.trim().slice(0, 40) || "ToonStudio",
        issuedAt: fallbackIssuedAt,
        expiresAt: fallbackIssuedAt + 86_400_000,
      },
    [fallbackCode, fallbackIssuedAt, projectId, spaceName],
  );

  const hostedEligible = isHostedSpaceInviteEligible({ projectId, personal, signedIn, isGuest });
  const [issuedRecord, setIssuedRecord] = useState<StudioEntryCodeRecord | null>(
    () => (hostedEligible ? sessionIssuedCache.get(projectId) ?? null : null),
  );
  const [status, setStatus] = useState<StudioVirtualInviteIssuanceStatus>(() => {
    if (!hostedEligible) return "local-only";
    return sessionIssuedCache.has(projectId) ? "server-live" : "idle";
  });

  const inflightRef = useRef<Promise<void> | null>(null);
  const lastAttemptAtRef = useRef(0);
  const warnedFallbackRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hostedEligible) {
      setIssuedRecord(null);
      setStatus("local-only");
      return;
    }
    const cached = sessionIssuedCache.get(projectId) ?? null;
    setIssuedRecord(cached);
    setStatus(cached ? "server-live" : "idle");
  }, [hostedEligible, projectId]);

  const warnLocalFallback = useCallback(() => {
    if (warnedFallbackRef.current === projectId) return;
    warnedFallbackRef.current = projectId;
    notify?.(
      bt(
        "서버 입장코드를 발급하지 못해 이 기기 임시 링크만 표시해요. 온라인·로그인 상태에서 다시 발급해 주세요.",
        "Couldn't register a server entry code — showing a temporary local link only. Reissue once online.",
      ),
      "warn",
    );
  }, [bt, notify, projectId]);

  const reissueInvite = useCallback(async (force = false) => {
    if (!hostedEligible) {
      setStatus("local-only");
      return;
    }
    if (!force) {
      const cached = sessionIssuedCache.get(projectId);
      if (cached && cached.expiresAt > Date.now() + 60_000) {
        setIssuedRecord(cached);
        setStatus("server-live");
        return;
      }
    }
    if (!serverAvailable) {
      setStatus("local-fallback");
      warnLocalFallback();
      return;
    }
    if (inflightRef.current) return inflightRef.current;
    const now = Date.now();
    if (!force && now - lastAttemptAtRef.current < INVITE_ISSUE_THROTTLE_MS) {
      return;
    }
    if (force && sessionIssuedCache.has(projectId) && now - lastAttemptAtRef.current < 1_500) {
      return;
    }
    lastAttemptAtRef.current = now;
    setStatus("issuing");

    const run = (async () => {
      try {
        const issued = await issueStudioSpaceEntryCode(projectId, { spaceName });
        const expiresAtMs = Date.parse(issued.expiresAt);
        const ttlMs = Number.isFinite(expiresAtMs) && expiresAtMs > Date.now()
          ? expiresAtMs - Date.now()
          : undefined;
        const record = createEntryCodeRecord({
          code: issued.code,
          spaceId: issued.spaceId || projectId,
          spaceName: issued.spaceName || spaceName,
          now: Date.now(),
          ttlMs,
        }) ?? {
          code: issued.code.trim().toUpperCase(),
          spaceId: issued.spaceId || projectId,
          spaceName: (issued.spaceName || spaceName).trim().slice(0, 40) || "ToonStudio",
          issuedAt: Date.now(),
          expiresAt: Number.isFinite(expiresAtMs) ? expiresAtMs : Date.now() + 86_400_000,
        };
        sessionIssuedCache.set(projectId, record);
        if (!mountedRef.current) return;
        warnedFallbackRef.current = null;
        setIssuedRecord(record);
        setStatus("server-live");
        if (force) {
          notify?.(
            bt("새 서버 인증 입장코드를 발급했어요.", "Issued a new server-verified entry code."),
            "success",
          );
        }
      } catch {
        if (!mountedRef.current) return;
        setStatus("local-fallback");
        warnLocalFallback();
      } finally {
        inflightRef.current = null;
      }
    })();

    inflightRef.current = run;
    return run;
  }, [bt, hostedEligible, notify, projectId, serverAvailable, spaceName, warnLocalFallback]);

  useEffect(() => {
    if (!inviteSurfaceOpen || !hostedEligible) return;
    if (sessionIssuedCache.has(projectId)) {
      const cached = sessionIssuedCache.get(projectId)!;
      setIssuedRecord(cached);
      setStatus("server-live");
      return;
    }
    void reissueInvite(false);
  }, [hostedEligible, inviteSurfaceOpen, projectId, reissueInvite]);

  const inviteRecord = issuedRecord ?? fallbackRecord;
  const inviteLink = `${spaceUrlBase}#code=${inviteRecord.code}`;

  return {
    inviteRecord,
    inviteLink,
    status,
    hostedEligible,
    reissueInvite,
  };
}
