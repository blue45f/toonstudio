/**
 * 구인 광장 ↔ 정식 구인·의뢰 게시판(`/collaborations/posts`) 양방향 실무 채용 브리지.
 * - 광장 직군 코드를 정식 구인 게시판의 `CollaborationRole`과 검증 규격(`validateCollaborationInput`)에 맞춰 변환한다.
 * - 공개 중인 정식 구인 공고를 광장에서도 바로 확인·지원할 수 있도록 비동기 조회한다. 상태(불러오는 중·불러옴·실패)를 함께 돌려준다.
 */

import { useCallback, useEffect, useState } from "react";

import {
  validateCollaborationInput,
  type CollaborationInput,
  type CollaborationMode,
  type CollaborationPost,
  type CollaborationRole,
} from "../../../../../../../packages/core/src/collaboration";
import { collaborationClient } from "@/platform/collaboration-client";

import { ROLE_COPY } from "./plaza-role-copy";
import { zoneOfRole } from "./plaza-guild-icons";
import type { ExtendedWebtoonRoleCode, WebtoonGenreTag } from "./plaza-types";

export function mapPlazaRoleToCollaborationRole(roleCode: ExtendedWebtoonRoleCode): CollaborationRole {
  if (roleCode === "001.004") return "flat";
  if (roleCode === "001.008" || roleCode === "001.020" || roleCode === "001.021" || roleCode === "001.022") return "model3d";
  const zone = zoneOfRole(roleCode);
  switch (zone) {
    case "story-directing":
      return roleCode === "001.002" ? "sketch" : "story";
    case "character-art":
      return "ink";
    case "coloring-vfx":
      return "color";
    case "bg3d-rigging":
      return "background";
    case "lettering-global":
      return "lettering";
    case "production-ip":
      return "other";
    default:
      return "other";
  }
}

export interface PublishPlazaBoardInput {
  readonly title: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly genre: WebtoonGenreTag | null;
  readonly budgetPerCutKrw: number;
  readonly urgent: boolean;
  readonly workMode: CollaborationMode;
}

export function buildFormalCollaborationPayload(input: PublishPlazaBoardInput): CollaborationInput {
  const role = mapPlazaRoleToCollaborationRole(input.roleCode);
  const roleNameKo = ROLE_COPY[input.roleCode]?.labelKo ?? "작화 협업";
  const cleanTitle = input.title.trim();
  const paddedTitle = cleanTitle.length >= 5 ? cleanTitle.slice(0, 100) : `[모집] ${cleanTitle}`.slice(0, 100);
  const rate = Math.max(5000, Math.round(input.budgetPerCutKrw));
  const urgencyNote = input.urgent ? "48시간 이내 긴급 투입 우대 · " : "";

  const candidate: CollaborationInput = {
    type: "commission",
    role,
    title: paddedTitle,
    payType: "paid",
    workMode: input.workMode,
    details: {
      description: `${urgencyNote}${roleNameKo} 파트를 함께 진행할 작업자를 구인 광장과 정식 게시판에서 모집해요. 컷당 희망 예산은 ${rate.toLocaleString("ko-KR")}원 기준이며 세부 분량과 일정은 협의 후 확정해요.`,
      deliverables: `${roleNameKo} 작업 원고 파일 (.clip 또는 .psd 레이어 분리 납품)`,
      terms: "상업 연재 원고 활용 · 크레딧 표기 및 포함 수정 횟수 사전 합의",
      compensation: `컷당 ${rate.toLocaleString("ko-KR")}원 기준 · 검수 완료 후 직접 정산`,
      budgetMin: rate,
      budgetMax: null,
      budgetUnit: "cut",
      deadline: "",
      location: input.workMode === "remote" ? "" : "서울·수도권 협의",
      genre: input.genre ?? "",
      tools: ["Clip Studio Paint"],
      portfolioUrl: "",
    },
  };

  const checked = validateCollaborationInput(candidate);
  return checked.value ?? candidate;
}

/** 광장 모집을 정식 구인·의뢰 게시판(`/collaborations/posts`)에도 생성한다. 실패 시 null 반환. */
export async function publishPlazaOpeningToBoard(input: PublishPlazaBoardInput): Promise<string | null> {
  try {
    const payload = buildFormalCollaborationPayload(input);
    const created = await collaborationClient.create(payload);
    return typeof created?.id === "string" && created.id.trim().length > 0 ? created.id.trim() : null;
  } catch {
    return null;
  }
}

/** idle: 조회하지 않음(광장 서버가 응답하지 않거나 스트림이 없을 때) · loading · ready · error(실제로 거절·실패). */
export type PlazaBoardBridgeStatus = "idle" | "loading" | "ready" | "error";

export interface PlazaBoardBridgeState {
  readonly posts: readonly CollaborationPost[];
  readonly status: PlazaBoardBridgeStatus;
  /** 불러왔을 때만 true(예전 이름 유지). */
  readonly loaded: boolean;
  readonly reload: () => void;
}

const EMPTY_BOARD_POSTS: readonly CollaborationPost[] = [];

interface BridgeResult {
  readonly key: number;
  readonly status: "ready" | "error";
  readonly posts: readonly CollaborationPost[];
}

export function usePlazaBoardBridge(enabled: boolean): PlazaBoardBridgeState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<BridgeResult | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    void collaborationClient
      .list({ status: "open" }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.items) ? res.items.slice(0, 6) : EMPTY_BOARD_POSTS;
        setResult({ key: attempt, status: "ready", posts: items });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // 실패는 띠에 "불러오지 못했어요 · 다시 시도"로 드러낸다(빈 목록을 '아직 없어요'로 꾸미지 않는다).
        console.warn("[plaza] 게시판 공고 불러오기 실패", error);
        setResult({ key: attempt, status: "error", posts: EMPTY_BOARD_POSTS });
      });
    return () => controller.abort();
  }, [enabled, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const current = enabled && result?.key === attempt ? result : null;
  const status: PlazaBoardBridgeStatus = !enabled ? "idle" : current ? current.status : "loading";
  return { posts: current?.posts ?? EMPTY_BOARD_POSTS, status, loaded: status === "ready", reload };
}
