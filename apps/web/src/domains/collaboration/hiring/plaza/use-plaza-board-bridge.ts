/**
 * 구인 광장 ↔ 정식 구인·의뢰 게시판(`/collaborations/posts`) 양방향 실무 채용 브리지.
 * - 광장 직군 코드를 정식 구인 게시판의 `CollaborationRole`과 검증 규격(`validateCollaborationInput`)에 맞춰 변환한다.
 * - 공개 중인 정식 구인 공고를 광장에서도 바로 확인·지원할 수 있도록 비동기 조회한다(실패 시 조용히 빈 목록 유지).
 */

import { useEffect, useState } from "react";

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

export interface PlazaBoardBridgeState {
  readonly posts: readonly CollaborationPost[];
  readonly loaded: boolean;
}

const EMPTY_BOARD_POSTS: readonly CollaborationPost[] = [];

export function usePlazaBoardBridge(enabled: boolean): PlazaBoardBridgeState {
  const [state, setState] = useState<PlazaBoardBridgeState>({ posts: EMPTY_BOARD_POSTS, loaded: false });

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    void collaborationClient
      .list({ status: "open" }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.items) ? res.items.slice(0, 6) : EMPTY_BOARD_POSTS;
        if (items.length > 0) {
          setState({ posts: items, loaded: true });
        }
      })
      .catch(() => {
        // 오프라인·단위 시험 환경에서는 불필요한 비동기 상태 변경 없이 기본 빠른 링크 줄만 유지한다.
      });
    return () => controller.abort();
  }, [enabled]);

  return state;
}
