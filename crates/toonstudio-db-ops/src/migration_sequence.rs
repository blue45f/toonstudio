//! 운영 migration 정본의 0179 단일 예약 번호 검증.
//! scripts/lib/production-migration-sequence.mjs와 동일한 #4985 공개 이력을 검증한다.

const RESERVED_0179_ANCHORS: [(&str, &str); 4] = [
    (
        "0178_creator_asset_contract_transition_integrity",
        "f0f2ab776711ea4342920bfd164088951035ea9ad68fb8421f72b1425fe2342e",
    ),
    (
        "0180_cuts_clip_reaction",
        "d3ad80b4955a66b6fc7b494674cf653c7b9bcb2122269213b006cbad7d0f6e7d",
    ),
    (
        "0181_studio_story_conti_document",
        "729611d08fe9cd9de9f65c3e50802508e5badbace00a8aa62af5a34901dc40e4",
    ),
    (
        "0182_user_age_confirmation",
        "bd6c611810e3c57b6766e2fa4c7f4402dc6444c701198864cd47369167199bc1",
    ),
];

pub(crate) fn valid_expected_migration_sequence(entries: &[(&str, &str)]) -> bool {
    let mut expected = 1;
    for (index, (id, _)) in entries.iter().enumerate() {
        if expected == 179 {
            if index == 0 || entries.get(index - 1..index + 3) != Some(&RESERVED_0179_ANCHORS[..]) {
                return false;
            }
            expected += 1;
        }
        if id.get(..4).and_then(|prefix| prefix.parse::<usize>().ok()) != Some(expected) {
            return false;
        }
        expected += 1;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_reserved_history_only() {
        let ids: Vec<_> = (1..=177).map(|i| format!("{i:04}_fixture")).collect();
        let mut entries: Vec<_> = ids.iter().map(|id| (id.as_str(), "fixture")).collect();
        entries.extend(RESERVED_0179_ANCHORS);
        assert!(valid_expected_migration_sequence(&entries));
        assert!(valid_expected_migration_sequence(&entries[..178]));
        let mut appended = entries.clone();
        appended.push(("0183_future", "fixture"));
        assert!(valid_expected_migration_sequence(&appended));
        for index in [1, 176, 177, 178, 179, 180] {
            let mut removed = entries.clone();
            removed.remove(index);
            assert!(!valid_expected_migration_sequence(&removed));
        }
        for index in 177..181 {
            let mut tampered = entries.clone();
            tampered[index].1 = "different";
            assert!(!valid_expected_migration_sequence(&tampered));
        }
        let mut inserted = entries.clone();
        inserted.insert(178, ("0179_not_a_migration", "fixture"));
        assert!(!valid_expected_migration_sequence(&inserted));
        let mut reversed = entries.clone();
        reversed.swap(179, 180);
        assert!(!valid_expected_migration_sequence(&reversed));
        let mut duplicate = entries.clone();
        duplicate.insert(179, entries[178]);
        assert!(!valid_expected_migration_sequence(&duplicate));
        let mut gap = entries;
        gap.push(("0184_gap", "fixture"));
        assert!(!valid_expected_migration_sequence(&gap));
    }
}
