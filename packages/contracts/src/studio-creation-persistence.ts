import { z } from "zod";

/**
 * 생성·캐릭터 문서의 서버 저장 계약.
 *
 * 웹 모듈(생성 후보 비교·채택, 캐릭터 정체성 앵커)이 쓰는 데이터 모양을
 * 그대로 옮긴 것이다. 채택은 후보 그룹마다 하나만 남는다는 규칙과,
 * 정체성 앵커의 호출명이 프로젝트 안에서 겹치지 않는다는 규칙을
 * 서버 경계에서도 검사한다.
 */

export const STUDIO_CREATION_DOCUMENT_VERSION = 1;
export const STUDIO_CREATION_DOCUMENT_MAX_BYTES = 2 * 1024 * 1024;

const id = z.string().trim().min(1).max(160);

function refineDocumentSize(
  value: unknown,
  context: z.RefinementCtx,
  label: string,
): void {
  const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
  if (bytes > STUDIO_CREATION_DOCUMENT_MAX_BYTES) {
    context.addIssue({
      code: "custom",
      message: `${label} 문서는 2 MiB 이하로 저장할 수 있어요.`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* 생성 후보 결정                                                      */
/* ------------------------------------------------------------------ */

export const STUDIO_CANDIDATE_DECISIONS = [
  "adopt",
  "hold",
  "regenerate",
] as const;
export type StudioCandidateDecision =
  (typeof STUDIO_CANDIDATE_DECISIONS)[number];

/**
 * 후보 비교 한 묶음의 결정. groupId는 생성 작업이나 컷처럼 후보들이
 * 속한 묶음의 식별자이고, decisions는 후보 id에서 결정으로 가는 표다.
 * 웹 모델의 결정 맵과 같은 모양이며, 채택(adopt)은 묶음마다 하나만 둔다.
 */
export interface StudioCandidateDecisionGroup {
  readonly groupId: string;
  readonly decisions: Readonly<Record<string, StudioCandidateDecision>>;
}

export interface StudioCandidateDecisionDocument {
  readonly version: typeof STUDIO_CREATION_DOCUMENT_VERSION;
  readonly groups: readonly StudioCandidateDecisionGroup[];
}

export const STUDIO_CANDIDATE_MAX_GROUPS = 500;
export const STUDIO_CANDIDATE_MAX_DECISIONS_PER_GROUP = 200;

const candidateDecisionGroupSchema = z
  .object({
    groupId: id,
    decisions: z.record(id, z.enum(STUDIO_CANDIDATE_DECISIONS)),
  })
  .strict()
  .superRefine((group, context) => {
    const entries = Object.entries(group.decisions);
    if (entries.length > STUDIO_CANDIDATE_MAX_DECISIONS_PER_GROUP) {
      context.addIssue({
        code: "custom",
        message: "후보 묶음 하나의 결정은 200건까지 저장할 수 있어요.",
        path: ["decisions"],
      });
    }
    const adopted = entries.filter(([, decision]) => decision === "adopt");
    if (adopted.length > 1) {
      context.addIssue({
        code: "custom",
        message: "후보 묶음마다 채택안은 하나만 남길 수 있어요.",
        path: ["decisions"],
      });
    }
  });

export const StudioCandidateDecisionDocumentSchema: z.ZodType<StudioCandidateDecisionDocument> =
  z
    .object({
      version: z.literal(STUDIO_CREATION_DOCUMENT_VERSION),
      groups: z.array(candidateDecisionGroupSchema).max(STUDIO_CANDIDATE_MAX_GROUPS),
    })
    .strict()
    .superRefine((document, context) => {
      refineDocumentSize(document, context, "후보 결정");
      const groupIds = new Set<string>();
      for (const group of document.groups) {
        if (groupIds.has(group.groupId)) {
          context.addIssue({
            code: "custom",
            message: "후보 묶음 식별자가 중복됐어요.",
            path: ["groups"],
          });
          return;
        }
        groupIds.add(group.groupId);
      }
    });

export function emptyStudioCandidateDecisionDocument(): StudioCandidateDecisionDocument {
  return { version: STUDIO_CREATION_DOCUMENT_VERSION, groups: [] };
}

/* ------------------------------------------------------------------ */
/* 캐릭터 정체성 앵커 바이블                                           */
/* ------------------------------------------------------------------ */

export interface IdentityPaletteColor {
  readonly part: string;
  /** `#RRGGBB` 또는 `oklch(...)` 문자열. */
  readonly code: string;
}

export interface IdentityFixedTraits {
  readonly hairStyle: string;
  readonly hairColor: string;
  readonly eyes: string;
  readonly marks: readonly string[];
  readonly outfitCore: string;
  readonly palette: readonly IdentityPaletteColor[];
  readonly build: string;
  readonly extra: readonly string[];
  readonly prohibitions: readonly string[];
}

export interface CharacterIdentityAnchor {
  readonly characterId: string;
  readonly name: string;
  /** 컷 설명에서 이 캐릭터를 부르는 짧은 호출명. 예: `@seoa` */
  readonly handle: string;
  readonly fixed: IdentityFixedTraits;
  readonly outfitVersions: readonly string[];
}

export interface CharacterIdentityAnchorBibleDocument {
  readonly version: typeof STUDIO_CREATION_DOCUMENT_VERSION;
  readonly anchors: readonly CharacterIdentityAnchor[];
}

export const IDENTITY_ANCHOR_MAX_ANCHORS = 500;

const traitText = z.string().max(500);
const traitList = z.array(z.string().trim().min(1).max(200)).max(32);
const paletteCode = z
  .string()
  .trim()
  .max(80)
  .refine(
    (value) =>
      /^#[0-9a-fA-F]{6}$/.test(value) || /^oklch\([^()]+\)$/i.test(value),
    "색상 코드는 #RRGGBB 또는 oklch(...) 형식이어야 해요.",
  );

const identityAnchorSchema = z
  .object({
    characterId: id,
    name: z.string().trim().min(1).max(120),
    handle: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^@[a-z0-9][a-z0-9_-]*$/, "호출명은 @로 시작하는 영문·숫자 이름이어야 해요."),
    fixed: z
      .object({
        hairStyle: traitText,
        hairColor: traitText,
        eyes: traitText,
        marks: traitList,
        outfitCore: traitText,
        palette: z
          .array(
            z
              .object({
                part: z.string().trim().min(1).max(60),
                code: paletteCode,
              })
              .strict(),
          )
          .max(32),
        build: traitText,
        extra: traitList,
        prohibitions: traitList,
      })
      .strict(),
    outfitVersions: z.array(z.string().trim().min(1).max(120)).max(32),
  })
  .strict()
  .superRefine((anchor, context) => {
    const parts = new Set<string>();
    for (const color of anchor.fixed.palette) {
      if (parts.has(color.part)) {
        context.addIssue({
          code: "custom",
          message: "색 팔레트 부위가 중복됐어요.",
          path: ["fixed", "palette"],
        });
        return;
      }
      parts.add(color.part);
    }
  });

export const CharacterIdentityAnchorBibleDocumentSchema: z.ZodType<CharacterIdentityAnchorBibleDocument> =
  z
    .object({
      version: z.literal(STUDIO_CREATION_DOCUMENT_VERSION),
      anchors: z.array(identityAnchorSchema).max(IDENTITY_ANCHOR_MAX_ANCHORS),
    })
    .strict()
    .superRefine((document, context) => {
      refineDocumentSize(document, context, "정체성 앵커 바이블");
      const characterIds = new Set<string>();
      const handles = new Set<string>();
      for (const anchor of document.anchors) {
        if (characterIds.has(anchor.characterId)) {
          context.addIssue({
            code: "custom",
            message: "정체성 앵커 캐릭터 식별자가 중복됐어요.",
            path: ["anchors"],
          });
          return;
        }
        characterIds.add(anchor.characterId);
        if (handles.has(anchor.handle)) {
          context.addIssue({
            code: "custom",
            message: "정체성 앵커 호출명이 중복됐어요.",
            path: ["anchors"],
          });
          return;
        }
        handles.add(anchor.handle);
      }
    });

export function emptyCharacterIdentityAnchorBibleDocument(): CharacterIdentityAnchorBibleDocument {
  return { version: STUDIO_CREATION_DOCUMENT_VERSION, anchors: [] };
}
