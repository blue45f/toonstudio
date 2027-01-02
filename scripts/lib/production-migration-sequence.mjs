/** 공통 운영 migration 정본 순서·예약 번호 검증 (순수 함수). */
// #4985(d05fe9d...)의 번호 이동으로 0179 사용자 연령 확인 SQL은 바이트 변경 없이
// 0182로 이동했다. 공개된 세 SQL의 ID를 재번호화하거나 가짜 0179를 만들지 않는다.
// 이 이력이 아닌 빈 번호나 순서 변경에는 기존 연속 검사를 그대로 적용한다.
const RESERVED_0179_ANCHORS = Object.freeze([
  Object.freeze([178, "0178_creator_asset_contract_transition_integrity", "f0f2ab776711ea4342920bfd164088951035ea9ad68fb8421f72b1425fe2342e"]),
  Object.freeze([180, "0180_cuts_clip_reaction", "d3ad80b4955a66b6fc7b494674cf653c7b9bcb2122269213b006cbad7d0f6e7d"]),
  Object.freeze([181, "0181_studio_story_conti_document", "729611d08fe9cd9de9f65c3e50802508e5badbace00a8aa62af5a34901dc40e4"]),
  Object.freeze([182, "0182_user_age_confirmation", "bd6c611810e3c57b6766e2fa4c7f4402dc6444c701198864cd47369167199bc1"]),
]);

export function matchesReserved0179History(manifest, index) {
  return RESERVED_0179_ANCHORS.every(([sequence, id, digest], offset) => {
    const anchor = manifest[index - 1 + offset];
    return anchor?.sequence === sequence && anchor.id === id && anchor.checksum === digest;
  });
}

export function validateMigrationSequenceContinuity(manifest) {
  let expectedSequence = 1;
  manifest.forEach((migration, index) => {
    if (expectedSequence === 179) {
      if (!matchesReserved0179History(manifest, index)) {
        throw new Error("Production migration sequence 0179 is reserved only for the exact #4985 published migration history");
      }
      expectedSequence += 1;
    }
    if (migration.sequence !== expectedSequence) {
      throw new Error(
        `Production migration sequence must be continuous from 0001; expected ${String(expectedSequence).padStart(4, "0")} but found ${String(migration.sequence).padStart(4, "0")}`,
      );
    }
    expectedSequence += 1;
  });
  return manifest;
}
