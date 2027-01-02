/**
 * 계정 삭제 시 오브젝트 스토리지 출처 인벤토리.
 *
 * 객체 동일성은 (providerId, purpose, objectPath)다. 내용 주소 객체는
 * purpose+digest가 같으면 objectPath도 같으므로, 참조 재검사는 제공자를
 * 가리지 않고 purpose+digest로 센다. 복제본처럼 제공자만 다른 사본을
 * 지우는 작업도 활성 참조가 남아 있으면 미뤄진다(보수적 보존).
 *
 * retirementMode:
 * - await_reference_removal: 작품과 함께 익명화 보관·팀 공동 소유·구매자
 *   소장이 가능한 출처. 본인 참조를 임의로 끊지 않고, 작품 삭제 등
 *   후속 단계로 참조가 0건이 된 뒤에만 원격 삭제한다.
 * - retire_own_reference: 본인 음성처럼 작성자 개인 데이터인 출처.
 *   워커가 본인 행을 소프트 삭제한 뒤 다른 출처 참조가 없을 때 지운다.
 * - attachment_cleanup: 전용 R2 첨부. 행을 deleting으로 전이하고 결합을
 *   풀어 기존 claimCleanup/finishCleanup 루프가 원격 삭제하게 한다.
 * - blocked: 1단계에서 등록하지 않는 출처. blockedReason에 사유를 남긴다.
 *
 * source purpose는 어느 출처에서도 삭제하지 않는다. 등록 시
 * blocked(awaiting_source_erasure_policy) 행으로 명시하고, 워커도
 * source 작업을 클레임하지 않으며 원격 호출을 하지 않는다. 원본 파기는
 * SOURCE_DELETE_FORBIDDEN 이중 금지를 우회하는 특권 경로가 아니라,
 * 별도 정책 결정과 전용 경로가 생긴 뒤에 다룬다.
 */

export type AccountObjectSourceKind =
  | "work_asset_reference"
  | "publication_media"
  | "storage_replica"
  | "review_voice_note"
  | "recording_booth_asset"
  | "episode_voice_commentary"
  | "background_bundle_artifact"
  | "community_attachment"
  | "marketplace_review_attachment"
  | "marketplace_artifact"
  | "rights_evidence"
  | "admin_change_capture"
  | "studio_blob"
  | "virtual_space_furniture"
  | "generation_3d_artifact"
  | "story_conti_image";

export type AccountObjectRetirementMode =
  | "await_reference_removal"
  | "retire_own_reference"
  | "attachment_cleanup"
  | "blocked";

export interface AccountObjectSource {
  readonly kind: AccountObjectSourceKind;
  readonly table: string;
  /** 소유자 판정 규칙(문서화용). */
  readonly ownerRule: string;
  /** 객체 식별자 추출 규칙(문서화용). */
  readonly identityRule: string;
  /** 같은 객체를 다른 사용자·작품이 참조할 수 있는가. */
  readonly shared: boolean;
  readonly deletablePurposes: readonly string[];
  readonly retirementMode: AccountObjectRetirementMode;
  /** 등록·참조 검사에 필요한 테이블. 없으면 그 출처를 건너뛴다. */
  readonly requiredTables: readonly string[];
  /**
   * 탈퇴 트랜잭션 안에서 큐에 스냅샷 등록하는 INSERT. $1은 userId.
   * blocked 출처는 등록 SQL이 없다.
   */
  readonly registerSql?: string;
  /**
   * 활성 참조 수 조각. $1 providerId, $2 purpose, $3 digest,
   * $4 objectPath, $5 sourceKind, $6 sourceId.
   * await_reference_removal 출처는 본인 참조도 세어, 참조 행이 남아
   * 있는 동안 원격 삭제가 일어나지 않게 한다.
   */
  readonly referenceCountSql?: string;
  readonly blockedReason?: string;
}

const QUEUE_COLUMNS = `(
  id, "userId", "sourceKind", "sourceId", "providerId", purpose,
  "objectPath", digest, "byteLength", "contentType", state,
  "nextAttemptAt", "lastErrorCode"
)`;

function queueInsert(selectBody: string): string {
  return `INSERT INTO public.account_object_deletion_job ${QUEUE_COLUMNS}
${selectBody}
ON CONFLICT ("providerId", purpose, "objectPath", "sourceKind", "sourceId")
DO NOTHING`;
}

/**
 * 등록 행 공통 꼬리. purpose 식이 source면 blocked로 명시 등록하고,
 * 그 외에는 서명 URL 최대 수명(24시간) 유예를 둔다.
 */
function stateTail(purposeExpr: string): string {
  return `CASE WHEN ${purposeExpr} = 'source' THEN 'blocked' ELSE 'pending' END,
       CASE WHEN ${purposeExpr} = 'source' THEN NULL
            ELSE clock_timestamp() + interval '24 hours' END,
       CASE WHEN ${purposeExpr} = 'source'
            THEN 'awaiting_source_erasure_policy' ELSE NULL END`;
}

function jsonbObjectSource(input: {
  readonly kind: AccountObjectSourceKind;
  readonly table: string;
  readonly ownerRule: string;
}): AccountObjectSource {
  const table = input.table;
  return {
    kind: input.kind,
    table,
    ownerRule: input.ownerRule,
    identityRule: `"objectReference" jsonb의 providerId/purpose/objectPath/digest`,
    shared: true,
    deletablePurposes: ["derived", "export"],
    retirementMode: "retire_own_reference",
    requiredTables: [table],
    registerSql: queueInsert(`SELECT
       md5(src."providerId" || '|' || src.purpose || '|' || src."objectPath"
           || '|${input.kind}|' || src.id),
       $1, '${input.kind}', src.id, src."providerId", src.purpose,
       src."objectPath", src.digest, src."byteLength", src."contentType",
       ${stateTail("src.purpose")}
     FROM (
       SELECT row.id,
              row."objectReference"->>'providerId' AS "providerId",
              row."objectReference"->>'purpose' AS purpose,
              row."objectReference"->>'objectPath' AS "objectPath",
              row."objectReference"->>'digest' AS digest,
              (row."objectReference"->>'byteLength')::bigint AS "byteLength",
              row."objectReference"->>'contentType' AS "contentType"
         FROM public.${table} row
        WHERE row."authorUserId" = $1
          AND row."deletedAt" IS NULL
          AND row."objectReference"->>'providerId'
              IN ('supabase', 'cloudflare-r2', 'backblaze-b2')
          AND row."objectReference"->>'purpose'
              IN ('source', 'derived', 'export')
          AND row."objectReference"->>'digest' ~ '^sha256:[a-f0-9]{64}$'
          AND row."objectReference"->>'objectPath'
              ~ '^sha256/[a-f0-9]{2}/[a-f0-9]{64}$'
          AND row."objectReference"->>'byteLength' ~ '^[0-9]+$'
          AND (row."objectReference"->>'byteLength')::bigint >= 1
          AND row."objectReference"->>'contentType'
              ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
     ) src`),
    referenceCountSql: `(SELECT count(*) FROM public.${table} row
       WHERE row."deletedAt" IS NULL
         AND row."objectReference"->>'purpose' = $2
         AND row."objectReference"->>'digest' = $3
         AND NOT ($5 = '${input.kind}' AND row.id = $6))`,
  };
}

function attachmentSource(input: {
  readonly kind: AccountObjectSourceKind;
  readonly table: string;
  readonly ownerRule: string;
}): AccountObjectSource {
  const table = input.table;
  return {
    kind: input.kind,
    table,
    ownerRule: input.ownerRule,
    identityRule: "전용 R2 행의 providerId/objectPath/digest(첨부 id 포함 경로)",
    shared: false,
    deletablePurposes: ["attachment"],
    retirementMode: "attachment_cleanup",
    requiredTables: [table],
    registerSql: queueInsert(`SELECT
       md5(row."providerId" || '|attachment|' || row."objectPath"
           || '|${input.kind}|' || row.id),
       $1, '${input.kind}', row.id, row."providerId", 'attachment',
       row."objectPath", row.digest,
       COALESCE(row."byteLength", 1),
       COALESCE(row."contentType", 'application/octet-stream'),
       'pending', clock_timestamp() + interval '24 hours', NULL
     FROM public.${table} row
    WHERE row."ownerId" = $1
      AND row.state IN ('reserved', 'uploading', 'ready')
      AND row."providerId" IS NOT NULL
      AND row."objectPath" IS NOT NULL
      AND row.digest IS NOT NULL`),
    referenceCountSql: `(SELECT count(*) FROM public.${table} row
       WHERE row.state <> 'deleted'
         AND row."providerId" = $1 AND $2 = 'attachment'
         AND row."objectPath" = $4
         AND NOT ($5 = '${input.kind}' AND row.id = $6))`,
  };
}

export const ACCOUNT_OBJECT_SOURCES: readonly AccountObjectSource[] = [
  {
    kind: "work_asset_reference",
    table: "creator_work_asset_storage_reference",
    ownerRule: "creator_work.userId = 본인인 작품의 참조만 등록한다. 타인 작품에 본인이 만든 참조는 팀 공동 소유로 보아 등록하지 않는다.",
    identityRule: "creator_asset_storage_object 원장의 providerId/purpose/objectPath/digest",
    shared: true,
    deletablePurposes: ["derived", "export"],
    retirementMode: "await_reference_removal",
    requiredTables: [
      "creator_work_asset_storage_reference",
      "creator_asset_storage_object",
      "creator_work",
    ],
    registerSql: queueInsert(`SELECT
       md5(obj."providerId" || '|' || obj.purpose || '|' || obj."objectPath"
           || '|work_asset_reference|' || ref."workId" || ':' || obj.purpose
           || ':' || ref."referenceId"),
       $1, 'work_asset_reference',
       ref."workId" || ':' || obj.purpose || ':' || ref."referenceId",
       obj."providerId", obj.purpose, obj."objectPath", obj.digest,
       obj."byteLength", obj."contentType",
       ${stateTail("obj.purpose")}
     FROM public.creator_work_asset_storage_reference ref
     JOIN public.creator_work work ON work.id = ref."workId"
     JOIN public.creator_asset_storage_object obj
       ON obj.purpose = ref.purpose AND obj.digest = ref."objectDigest"
    WHERE work."userId" = $1 AND ref.state = 'active'`),
    referenceCountSql: `(SELECT count(*)
       FROM public.creator_work_asset_storage_reference ref
      WHERE ref.purpose = $2 AND ref."objectDigest" = $3
        AND ref.state IN ('active', 'deleting'))`,
  },
  {
    kind: "publication_media",
    table: "creator_work_publication_media",
    ownerRule: "creator_work.userId = 본인인 작품의 발행 미디어만 등록한다.",
    identityRule: "creator_asset_storage_object 원장의 providerId/purpose(export)/objectPath/digest",
    shared: true,
    deletablePurposes: ["export"],
    retirementMode: "await_reference_removal",
    requiredTables: [
      "creator_work_publication_media",
      "creator_asset_storage_object",
      "creator_work",
    ],
    registerSql: queueInsert(`SELECT
       md5(obj."providerId" || '|' || obj.purpose || '|' || obj."objectPath"
           || '|publication_media|' || media."workId" || ':' || media.slot
           || ':' || media."objectDigest"),
       $1, 'publication_media',
       media."workId" || ':' || media.slot || ':' || media."objectDigest",
       obj."providerId", obj.purpose, obj."objectPath", obj.digest,
       obj."byteLength", obj."contentType",
       ${stateTail("obj.purpose")}
     FROM public.creator_work_publication_media media
     JOIN public.creator_work work ON work.id = media."workId"
     JOIN public.creator_asset_storage_object obj
       ON obj.purpose = media.purpose AND obj.digest = media."objectDigest"
    WHERE work."userId" = $1`),
    referenceCountSql: `(SELECT count(*)
       FROM public.creator_work_publication_media media
      WHERE media.purpose = $2 AND media."objectDigest" = $3)`,
  },
  {
    kind: "storage_replica",
    table: "creator_asset_storage_replica",
    ownerRule: "본인 작품 참조·발행 미디어가 가리키는 객체의 복제본만, 제공자별 행으로 등록한다.",
    identityRule: "복제본 행의 providerId/purpose/objectPath/objectDigest",
    shared: true,
    deletablePurposes: ["derived", "export"],
    retirementMode: "await_reference_removal",
    requiredTables: [
      "creator_asset_storage_replica",
      "creator_asset_storage_object",
      "creator_work_asset_storage_reference",
      "creator_work_publication_media",
      "creator_work",
    ],
    registerSql: queueInsert(`SELECT DISTINCT
       md5(replica."providerId" || '|' || replica.purpose || '|'
           || replica."objectPath" || '|storage_replica|' || replica.purpose
           || ':' || replica."objectDigest" || ':' || replica."providerId"),
       $1, 'storage_replica',
       replica.purpose || ':' || replica."objectDigest" || ':'
         || replica."providerId",
       replica."providerId", replica.purpose, replica."objectPath",
       replica."objectDigest", replica."byteLength", replica."contentType",
       ${stateTail("replica.purpose")}
     FROM public.creator_asset_storage_replica replica
     JOIN public.creator_asset_storage_object obj
       ON obj.purpose = replica.purpose AND obj.digest = replica."objectDigest"
    WHERE replica.state = 'active'
      AND replica."providerId" <> obj."providerId"
      AND (
        EXISTS (
          SELECT 1 FROM public.creator_work_asset_storage_reference ref
          JOIN public.creator_work work ON work.id = ref."workId"
          WHERE work."userId" = $1 AND ref.purpose = replica.purpose
            AND ref."objectDigest" = replica."objectDigest"
        )
        OR EXISTS (
          SELECT 1 FROM public.creator_work_publication_media media
          JOIN public.creator_work work ON work.id = media."workId"
          WHERE work."userId" = $1 AND media.purpose = replica.purpose
            AND media."objectDigest" = replica."objectDigest"
        )
      )`),
    // 복제본 행 자체는 콘텐츠 참조가 아니다. 참조 검사는 다른 출처가 맡는다.
  },
  jsonbObjectSource({
    kind: "review_voice_note",
    table: "studio_review_voice_note",
    ownerRule: "authorUserId = 본인인 음성 노트만 등록한다.",
  }),
  jsonbObjectSource({
    kind: "recording_booth_asset",
    table: "studio_recording_booth_asset",
    ownerRule: "authorUserId = 본인인 녹음 에셋만 등록한다.",
  }),
  jsonbObjectSource({
    kind: "episode_voice_commentary",
    table: "production_episode_voice_commentary",
    ownerRule: "authorUserId = 본인인 음성 해설만 등록한다.",
  }),
  {
    kind: "background_bundle_artifact",
    table: "studio_bg3d_bundle_artifact",
    ownerRule: "creator_work.userId = 본인인 작품의 번들 아티팩트만 등록한다.",
    identityRule: "objectReference jsonb(providerId가 없으면 unknown으로 기록)",
    shared: true,
    deletablePurposes: [],
    retirementMode: "await_reference_removal",
    requiredTables: ["studio_bg3d_bundle_artifact", "creator_work"],
    registerSql: queueInsert(`SELECT
       md5(src."providerId" || '|' || src.purpose || '|' || src."objectPath"
           || '|background_bundle_artifact|' || src."sourceId"),
       $1, 'background_bundle_artifact', src."sourceId", src."providerId",
       src.purpose, src."objectPath", src.digest, src."byteLength",
       src."contentType",
       ${stateTail("src.purpose")}
     FROM (
       SELECT artifact."workId" || ':' || artifact."bundleId" || ':'
                || artifact."renderRevisionId" || ':' || artifact.role
                AS "sourceId",
              COALESCE(artifact."objectReference"->>'providerId', 'unknown')
                AS "providerId",
              artifact."objectReference"->>'purpose' AS purpose,
              artifact."objectReference"->>'objectPath' AS "objectPath",
              artifact."objectReference"->>'digest' AS digest,
              (artifact."objectReference"->>'byteLength')::bigint
                AS "byteLength",
              artifact."objectReference"->>'contentType' AS "contentType"
         FROM public.studio_bg3d_bundle_artifact artifact
         JOIN public.creator_work work ON work.id = artifact."workId"
        WHERE work."userId" = $1
          AND artifact."objectReference"->>'purpose'
              IN ('source', 'derived', 'export')
          AND artifact."objectReference"->>'digest'
              ~ '^sha256:[a-f0-9]{64}$'
          AND artifact."objectReference"->>'objectPath'
              ~ '^sha256/[a-f0-9]{2}/[a-f0-9]{64}$'
          AND artifact."objectReference"->>'byteLength' ~ '^[0-9]+$'
          AND artifact."objectReference"->>'contentType'
              ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
     ) src`),
    referenceCountSql: `(SELECT count(*)
       FROM public.studio_bg3d_bundle_artifact artifact
      WHERE artifact."objectReference"->>'purpose' = $2
        AND artifact."objectReference"->>'digest' = $3)`,
  },
  attachmentSource({
    kind: "community_attachment",
    table: "community_post_attachment",
    ownerRule: "ownerId = 본인인 첨부만 등록한다.",
  }),
  attachmentSource({
    kind: "marketplace_review_attachment",
    table: "creator_marketplace_review_attachment",
    ownerRule: "ownerId = 본인인 마켓 후기 이미지만 등록한다.",
  }),
  {
    kind: "marketplace_artifact",
    table: "creator_asset_artifact",
    ownerRule: "판매자·구매자 소장이 섞인 마켓 아티팩트는 등록하지 않는다. 참조 검사에만 포함해 구매자 소장본을 보존한다.",
    identityRule: "purpose/objectDigest로 원장 객체를 가리킨다",
    shared: true,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["creator_asset_artifact"],
    referenceCountSql: `(SELECT count(*)
       FROM public.creator_asset_artifact artifact
      WHERE artifact.purpose = $2 AND artifact."objectDigest" = $3)`,
    blockedReason: "awaiting_marketplace_entitlement_policy",
  },
  {
    kind: "rights_evidence",
    table: "creator_asset_rights_evidence",
    ownerRule: "권리 증빙은 source 전용이라 등록하지 않는다. 참조 검사에만 포함한다.",
    identityRule: "objectPurpose(source)/objectDigest",
    shared: true,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["creator_asset_rights_evidence"],
    referenceCountSql: `(SELECT count(*)
       FROM public.creator_asset_rights_evidence evidence
      WHERE evidence."objectPurpose" = $2
        AND evidence."objectDigest" = $3)`,
    blockedReason: "awaiting_source_erasure_policy",
  },
  {
    kind: "admin_change_capture",
    table: "admin_production_change_capture",
    ownerRule: "운영 캡처는 계정 삭제 대상이 아니다. 참조 검사에만 포함한다.",
    identityRule: "object_reference jsonb의 purpose(derived)/digest",
    shared: true,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["admin_production_change_capture"],
    referenceCountSql: `(SELECT count(*)
       FROM public.admin_production_change_capture capture
      WHERE capture.object_reference->>'purpose' = $2
        AND capture.object_reference->>'digest' = $3)`,
    blockedReason: "not_account_owned",
  },
  {
    kind: "studio_blob",
    table: "studio_blob",
    ownerRule: "리비전 그래프를 거쳐 작품 소유자를 판정해야 하고 objectKey가 임의 문자열 또는 JSON 참조라 등록하지 않는다. 미리보기 고정 참조는 참조 검사에 포함한다.",
    identityRule: "hash와 objectKey. JSON 참조인 경우에만 located reference로 해석 가능",
    shared: true,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["studio_blob", "studio_revision_blob"],
    referenceCountSql: `(SELECT count(*)
       FROM public.studio_revision_blob pinned
       JOIN public.studio_blob blob ON blob.hash = pinned."blobHash"
      WHERE $2 = 'derived' AND $3 ~ '^sha256:[a-f0-9]{64}$'
        AND blob.hash = substring($3 from 8))`,
    blockedReason: "awaiting_blob_locator_classification",
  },
  {
    kind: "virtual_space_furniture",
    table: "studio_virtual_space_custom_furniture",
    ownerRule: "userId = 본인이지만 providerId/purpose가 행에 없어 삭제 경로를 확정할 수 없어 등록하지 않는다. 참조 검사에는 objectPath/digest로 포함한다.",
    identityRule: "objectPath/digest(제공자·purpose 미기록)",
    shared: false,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["studio_virtual_space_custom_furniture"],
    referenceCountSql: `(SELECT count(*)
       FROM public.studio_virtual_space_custom_furniture furniture
      WHERE furniture."objectPath" = $4
        AND furniture.digest IN ($3, substring($3 from 8)))`,
    blockedReason: "awaiting_furniture_locator_classification",
  },
  {
    kind: "generation_3d_artifact",
    table: "studio_3d_generation_artifacts",
    ownerRule: "작업 소유자는 user_id로 판정되지만 바이트가 DB(artifact_bytes)에 있고 object_key는 정본 포트 관리 객체가 아니라 등록하지 않는다.",
    identityRule: "object_key와 content_hash_sha256",
    shared: false,
    deletablePurposes: [],
    retirementMode: "blocked",
    requiredTables: ["studio_3d_generation_artifacts"],
    blockedReason: "awaiting_3d_artifact_erasure_path",
  },
  {
    kind: "story_conti_image",
    table: "studio_story_conti_image",
    ownerRule: "owner_id = 본인인 콘티 이미지 참조 행만 등록한다. 행은 계정 삭제 시 cascade로 사라지고, 같은 digest를 다른 이름공간이 참조하면 그 참조가 남는 동안 객체를 보존한다. provider_id가 없는 행은 제공자를 확정할 수 없어 등록하지 않는다.",
    identityRule: "행의 provider_id와 digest로 만든 derived 목적 내용 주소 객체",
    shared: true,
    deletablePurposes: ["derived"],
    retirementMode: "await_reference_removal",
    requiredTables: ["studio_story_conti_image"],
    registerSql: queueInsert(`SELECT
       md5(row.provider_id || '|derived|sha256/'
           || substring(row.digest from 8 for 2) || '/'
           || substring(row.digest from 8)
           || '|story_conti_image|' || row.owner_id || ':'
           || row.project_id || ':' || row.digest),
       $1, 'story_conti_image',
       row.owner_id || ':' || row.project_id || ':' || row.digest,
       row.provider_id, 'derived',
       'sha256/' || substring(row.digest from 8 for 2) || '/'
         || substring(row.digest from 8),
       row.digest, row.byte_length, row.content_type,
       ${stateTail("'derived'")}
     FROM public.studio_story_conti_image row
    WHERE row.owner_id = $1 AND row.provider_id IS NOT NULL`),
    referenceCountSql: `(SELECT count(*)
       FROM public.studio_story_conti_image img
      WHERE $2 = 'derived' AND img.digest = $3)`,
  },
];

export function accountObjectSource(
  kind: string,
): AccountObjectSource | undefined {
  return ACCOUNT_OBJECT_SOURCES.find((source) => source.kind === kind);
}
