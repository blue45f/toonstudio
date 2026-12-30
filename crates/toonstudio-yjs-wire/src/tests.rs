#![forbid(unsafe_code)]
//! `yjs@13.6.33` + `lib0@0.2.119` 실제 와이어 픽스처 교차 검증 및 fail-closed 단위 테스트.

use std::collections::BTreeMap;

use super::*;

fn decode_test_hex_nibble(b: u8) -> u8 {
    match b {
        b'0'..=b'9' => b - b'0',
        b'a'..=b'f' => b - b'a' + 10,
        b'A'..=b'F' => b - b'A' + 10,
        _ => panic!("invalid test hex byte: {b}"),
    }
}

fn hex(input: &str) -> Vec<u8> {
    assert!(input.len().is_multiple_of(2), "odd test hex length");
    input
        .as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| (decode_test_hex_nibble(pair[0]) << 4) | decode_test_hex_nibble(pair[1]))
        .collect()
}

// Real yjs@13.6.33 wire fixtures generated via Node against repo node_modules/yjs.
const UA1_HEX: &str =
    "01030a00040104626f64790568656c6c6f2101046d657461016b01a80a0501770162010a010501";
const SVA1_HEX: &str = "010a07";
const UB1_HEX: &str = "01021400840a0405f09f9880212801046d65746101620178010a010501";
const UA2_HEX: &str = "01010a07840a040620776f726c64010a0201020501";
const UC_HEX: &str = concat!(
    "010f1e00080103617272087d2a7d477d407c3fc000007b400921fb54442d1878797e831e070300ff7f",
    "881e08017605017a7d01016175027d027706ed959ceab8800262697a002000000000000101757f0162",
    "740201020601047269636804626f6c640474727565841e0a026869861e0c04626f6c64046e756c6c",
    "851e0d0c7b22696d67223a227031227d070103786d6c030364697607001e0f0604001e10026f6b",
    "461e1101690474727565861e120169046e756c6c28001e0f0269640177027831270105686f6f6b73",
    "01680506637573746f6d290104646f637303737562097375622d646f632d31760302676379",
    "086175746f4c6f616478046d6574617601016d7d0100"
);
const SVC_HEX: &str = "011e18";
const GC_PRE_HEX: &str = "01012800040101670661626364656600";
const GC_POST_HEX: &str = "01032800040101670161812800038428030265660128010103";
const UG1_HEX: &str = "010132000401017402616200";
const UG3_HEX: &str = "0101320584320402666700";
const UG_GAP_HEX: &str = "01033200040101740261620a0384320402666700";
const SV_GAP_HEX: &str = "013202";
const US_HEX: &str = "01013c00040101730661f09f98806200";
const US_DIFF_2_HEX: &str = "01013c02843c0104efbfbd6200";
const MERGED_ALL_SV_HEX: &str = "031e1814040a0d";

#[test]
fn roundtrips_real_yjs_13_6_33_fixtures_byte_for_byte() {
    for (name, raw_hex) in [
        ("empty", "0000"),
        ("UA1", UA1_HEX),
        ("UB1", UB1_HEX),
        ("UA2", UA2_HEX),
        ("UC", UC_HEX),
        ("GC_PRE", GC_PRE_HEX),
        ("GC_POST", GC_POST_HEX),
        ("UG1", UG1_HEX),
        ("UG3", UG3_HEX),
        ("UG_GAP", UG_GAP_HEX),
        ("US", US_HEX),
        ("US_DIFF_2", US_DIFF_2_HEX),
    ] {
        let bytes = hex(raw_hex);
        let parsed = decode_update_strict(&bytes).unwrap_or_else(|e| panic!("{name}: {e}"));
        let reencoded = encode_update(&parsed).unwrap_or_else(|e| panic!("{name} enc: {e}"));
        assert_eq!(reencoded, bytes, "byte-for-byte mismatch on fixture {name}");
    }
    assert_eq!(encode_state_vector_from_update(&hex(UC_HEX)).unwrap(), hex(SVC_HEX));
    assert_eq!(encode_state_vector_from_update(&hex(UA1_HEX)).unwrap(), hex(SVA1_HEX));
    assert_eq!(encode_state_vector_from_update(&hex(UG_GAP_HEX)).unwrap(), hex(SV_GAP_HEX));
}

#[test]
fn preserves_parent_sub_bit_when_origin_present_and_clears_on_nonzero_slice() {
    let ua1 = hex(UA1_HEX);
    let parsed = decode_update_strict(&ua1).expect("UA1");
    let third = match &parsed.clients[0].structs[2] {
        YjsStruct::Item(item) => item,
        other => panic!("expected Item, got {other:?}"),
    };
    assert!(third.origin.is_some());
    assert!(third.parent_sub.is_none());
    assert!(third.has_parent_sub_bit);
    // Offset 0 slice keeps BIT_PARENT_SUB (0xa8).
    let diff_zero = diff_update(&ua1, &encode_state_vector_map(&[(10, 6)].into_iter().collect())).unwrap();
    let d0_parsed = decode_update_strict(&diff_zero).unwrap();
    let d0_item = match &d0_parsed.clients[0].structs[0] {
        YjsStruct::Item(item) => item,
        other => panic!("expected Item, got {other:?}"),
    };
    assert!(d0_item.has_parent_sub_bit);
    assert_eq!(diff_zero[4], 0xa8);

    // Offset > 0 slice clears has_parent_sub_bit (0x84 instead of 0xa4).
    let synthetic = YjsUpdate {
        clients: vec![ClientStructBlock {
            client: 7,
            structs: vec![YjsStruct::Item(YjsItem {
                id: YjsId { client: 7, clock: 0 },
                origin: None,
                right_origin: None,
                parent: Some(ItemParent::YKey("m".into())),
                parent_sub: Some("k".into()),
                has_parent_sub_bit: true,
                content: ItemContent::String("ab".into()),
            })],
        }],
        delete_set: DeleteSet::default(),
    };
    let wire = encode_update(&synthetic).unwrap();
    let sv_one = encode_state_vector_map(&[(7, 1)].into_iter().collect());
    let sliced = diff_update(&wire, &sv_one).unwrap();
    let sliced_parsed = decode_update_strict(&sliced).unwrap();
    let s_item = match &sliced_parsed.clients[0].structs[0] {
        YjsStruct::Item(item) => item,
        other => panic!("expected Item, got {other:?}"),
    };
    assert!(!s_item.has_parent_sub_bit);
    assert_eq!(sliced[4], 0x84);
}

#[test]
fn utf16_surrogate_split_matches_yjs_and_merge_prefers_item_over_gc_and_preserves_skip() {
    let us = hex(US_HEX);
    let sv_2 = encode_state_vector_map(&[(60, 2)].into_iter().collect());
    let sliced = diff_update(&us, &sv_2).unwrap();
    assert_eq!(sliced, hex(US_DIFF_2_HEX));

    // Item preferred over GC regardless of input order.
    let gc_pre = hex(GC_PRE_HEX);
    let gc_post = hex(GC_POST_HEX);
    for pair in [[gc_post.as_slice(), gc_pre.as_slice()], [gc_pre.as_slice(), gc_post.as_slice()]] {
        let merged = merge_updates(&pair).unwrap();
        let parsed = decode_update_strict(&merged).unwrap();
        assert_eq!(parsed.clients.len(), 1);
        assert_eq!(parsed.clients[0].client, 40);
        assert_eq!(parsed.clients[0].structs.len(), 1);
        match &parsed.clients[0].structs[0] {
            YjsStruct::Item(item) => {
                assert_eq!(item.content, ItemContent::String("abcdef".into()));
            }
            other => panic!("expected lossless Item over GC, got {other:?}"),
        }
    }

    // Gap preservation produces Skip and SV stops at first Skip.
    let ug_merged = merge_updates(&[&hex(UG1_HEX), &hex(UG3_HEX)]).unwrap();
    assert_eq!(ug_merged, hex(UG_GAP_HEX));
    assert_eq!(encode_state_vector_from_update(&ug_merged).unwrap(), hex(SV_GAP_HEX));

    // Full merge + diff matches yjs@13.6.33 state vector and deleteSet client rules.
    let ua1 = hex(UA1_HEX);
    let ub1 = hex(UB1_HEX);
    let ua2 = hex(UA2_HEX);
    let uc = hex(UC_HEX);
    let merged_all = merge_updates(&[&ua1, &ub1, &ua2, &uc]).unwrap();
    assert_eq!(encode_state_vector_from_update(&merged_all).unwrap(), hex(MERGED_ALL_SV_HEX));
    let diff = diff_update(&merged_all, &hex(SVA1_HEX)).unwrap();
    let dec_diff = decode_update_strict(&diff).unwrap();
    let ds_clients: Vec<u64> = dec_diff.delete_set.clients.iter().map(|(c, _)| *c).collect();
    assert!(ds_clients.contains(&10));
    assert!(!ds_clients.contains(&20));
    assert!(!ds_clients.contains(&30));
    assert!(dec_diff.clients.iter().any(|b| b.client == 30));
    assert!(dec_diff.clients.iter().any(|b| b.client == 20));
}

#[test]
fn lib0_any_and_all_type_refs_roundtrip_without_loss() {
    let values = vec![
        Lib0Any::Undefined,
        Lib0Any::Null,
        Lib0Any::Int { negative: true, magnitude: 0 }, // -0
        Lib0Any::Int { negative: false, magnitude: 0 },
        Lib0Any::Int { negative: true, magnitude: MAX_LIB0_SAFE_INT },
        Lib0Any::Float32((-0.0f32).to_bits()),
        Lib0Any::Float32(0x7fc0_1234), // NaN with custom payload
        Lib0Any::Float64((-0.0f64).to_bits()),
        Lib0Any::Float64(0x7ff8_0000_0000_00ab),
        Lib0Any::BigInt64(i64::MIN),
        Lib0Any::BigInt64(i64::MAX),
        Lib0Any::Bool(true),
        Lib0Any::Bool(false),
        Lib0Any::String("웹툰😀".into()),
        Lib0Any::Bytes(vec![0, 1, 255]),
        Lib0Any::Object(vec![
            ("z".into(), Lib0Any::Int { negative: false, magnitude: 1 }),
            ("a".into(), Lib0Any::Array(vec![Lib0Any::Undefined, Lib0Any::Null])),
        ]),
    ];
    let update = YjsUpdate {
        clients: vec![ClientStructBlock {
            client: 99,
            structs: vec![
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: 0 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("any".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Any(values.clone()),
                }),
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: values.len() as u64 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("json".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Json(vec!["undefined".into(), "{\"k\":1}".into()]),
                }),
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: values.len() as u64 + 2 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("t".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Type(YjsTypeRef::Array),
                }),
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: values.len() as u64 + 3 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("t".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Type(YjsTypeRef::Map),
                }),
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: values.len() as u64 + 4 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("t".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Type(YjsTypeRef::Text),
                }),
                YjsStruct::Item(YjsItem {
                    id: YjsId { client: 99, clock: values.len() as u64 + 5 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("t".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::Type(YjsTypeRef::XmlText),
                }),
            ],
        }],
        delete_set: DeleteSet::default(),
    };
    let wire = encode_update(&update).unwrap();
    let decoded = decode_update_strict(&wire).unwrap();
    assert_eq!(decoded, update);
    assert_eq!(encode_update(&decoded).unwrap(), wire);

    // State vector descending canonical order.
    let sv: BTreeMap<u64, u64> = [(3, 9), (100, 1), (42, 5)].into_iter().collect();
    let sv_wire = encode_state_vector_map(&sv);
    assert_eq!(sv_wire, vec![3, 100, 1, 42, 5, 3, 9]);
    assert_eq!(decode_state_vector_strict(&sv_wire).unwrap(), sv);
}

#[test]
fn rejects_malformed_truncated_overflow_duplicate_and_deep_inputs_fail_closed() {
    assert_eq!(validate_update(&[]), Err(YjsV1Error::EmptyInput));
    assert_eq!(decode_state_vector_strict(&[]), Err(YjsV1Error::EmptyInput));
    assert_eq!(validate_update(&[0]), Err(YjsV1Error::Truncated));
    assert_eq!(validate_update(&[0, 0, 1]), Err(YjsV1Error::TrailingBytes(1)));
    assert_eq!(decode_state_vector_strict(&[0, 99]), Err(YjsV1Error::TrailingBytes(1)));
    // Duplicate SV client
    assert_eq!(
        decode_state_vector_strict(&[2, 5, 1, 5, 2]),
        Err(YjsV1Error::DuplicateStateVectorClient(5))
    );
    // VarUint overflow (> u64::MAX)
    assert_eq!(
        validate_update(&[0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x02]),
        Err(YjsV1Error::Overflow)
    );
    // Zero-count struct block & zero-length GC/Skip/String
    assert_eq!(validate_update(&[1, 0, 1, 0, 0]), Err(YjsV1Error::ZeroCountBlock));
    assert_eq!(validate_update(&[1, 1, 1, 0, 0, 0, 0]), Err(YjsV1Error::ZeroLengthStruct));
    assert_eq!(validate_update(&[1, 1, 1, 0, 10, 0, 0]), Err(YjsV1Error::ZeroLengthStruct));
    assert_eq!(validate_update(&[1, 1, 1, 0, 4, 1, 1, b'x', 0, 0]), Err(YjsV1Error::ZeroLengthStruct));
    // Invalid struct flags, unknown content ref, unknown type ref, invalid parent info, unknown any tag
    assert_eq!(validate_update(&[1, 1, 1, 0, 0x80, 1, 0]), Err(YjsV1Error::InvalidStructInfo(0x80)));
    assert_eq!(validate_update(&[1, 1, 1, 0, 0x2a, 1, 0]), Err(YjsV1Error::InvalidStructInfo(0x2a)));
    assert_eq!(validate_update(&[1, 1, 1, 0, 11, 1, 1, b'x', 0]), Err(YjsV1Error::UnknownContentRef(11)));
    assert_eq!(validate_update(&[1, 1, 1, 0, 7, 1, 1, b'x', 7, 0]), Err(YjsV1Error::UnknownTypeRef(7)));
    assert_eq!(validate_update(&[1, 1, 1, 0, 1, 2, 1, 0]), Err(YjsV1Error::InvalidParentInfo(2)));
    assert_eq!(validate_update(&[1, 1, 1, 0, 8, 1, 1, b'x', 1, 115, 0]), Err(YjsV1Error::InvalidAnyTag(115)));
    // Invalid UTF-8 string
    assert_eq!(validate_update(&[1, 1, 1, 0, 4, 1, 1, b'x', 1, 0xff, 0]), Err(YjsV1Error::InvalidUtf8));
    // Invalid JSON in ContentEmbed
    assert_eq!(validate_update(&[1, 1, 1, 0, 5, 1, 1, b'x', 1, b'{', 0]), Err(YjsV1Error::InvalidJson));
    // Duplicate client in struct blocks
    assert_eq!(
        validate_update(&[2, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 0]),
        Err(YjsV1Error::DuplicateClient(1))
    );
    // Nesting depth 64 allowed, 65 rejected for Lib0Any arrays
    let make_nested_any = |depth: usize| {
        let mut raw = vec![1, 1, 1, 0, 8, 1, 1, b'x', 1];
        for _ in 0..depth {
            raw.push(117); // array
            raw.push(1);
        }
        raw.push(126); // null
        raw.push(0); // empty DS
        raw
    };
    assert!(validate_update(&make_nested_any(MAX_ANY_NESTING_DEPTH)).is_ok());
    assert_eq!(
        validate_update(&make_nested_any(MAX_ANY_NESTING_DEPTH + 1)),
        Err(YjsV1Error::NestingTooDeep)
    );
    // Nesting depth 65 rejected for ContentEmbed JSON
    let deep_json = format!("{}{}", "[".repeat(MAX_ANY_NESTING_DEPTH + 1), "]".repeat(MAX_ANY_NESTING_DEPTH + 1));
    let mut raw_json = vec![1, 1, 1, 0, 5, 1, 1, b'x', deep_json.len() as u8 | 0x80, (deep_json.len() >> 7) as u8];
    raw_json.extend_from_slice(deep_json.as_bytes());
    raw_json.push(0);
    assert_eq!(validate_update(&raw_json), Err(YjsV1Error::NestingTooDeep));
}

#[test]
fn merge_updates_drops_disjoint_gc_ranges_covered_by_already_emitted_item() {
    let make_item = |client: u64, clock: u64, text: &str| {
        encode_update(&YjsUpdate {
            clients: vec![ClientStructBlock {
                client,
                structs: vec![YjsStruct::Item(YjsItem {
                    id: YjsId { client, clock },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("doc".into())),
                    parent_sub: None,
                    has_parent_sub_bit: false,
                    content: ItemContent::String(text.into()),
                })],
            }],
            delete_set: DeleteSet::default(),
        })
        .unwrap()
    };
    let make_gc = |client: u64, ranges: &[(u64, u64)]| {
        let mut structs = Vec::new();
        let mut prev_end: Option<u64> = None;
        for &(clock, len) in ranges {
            if let Some(pe) = prev_end {
                if clock > pe {
                    structs.push(YjsStruct::Skip {
                        id: YjsId { client, clock: pe },
                        len: clock - pe,
                    });
                }
            }
            structs.push(YjsStruct::Gc {
                id: YjsId { client, clock },
                len,
            });
            prev_end = Some(clock + len);
        }
        encode_update(&YjsUpdate {
            clients: vec![ClientStructBlock { client, structs }],
            delete_set: DeleteSet::default(),
        })
        .unwrap()
    };

    // Case 1: Item [0, 10) + disjoint GCs [2, 4), [6, 8) -> Item [0, 10) only, SV=10.
    let item = make_item(7, 0, "0123456789");
    let gc_inner = make_gc(7, &[(2, 2), (6, 2)]);
    let merged = merge_updates(&[&item, &gc_inner]).unwrap();
    let parsed = decode_update_strict(&merged).unwrap();
    assert_eq!(parsed.clients.len(), 1);
    assert_eq!(parsed.clients[0].structs.len(), 1);
    assert_eq!(parsed.clients[0].structs[0].id().clock, 0);
    assert_eq!(parsed.clients[0].structs[0].len(), 10);
    assert!(matches!(parsed.clients[0].structs[0], YjsStruct::Item(_)));
    let sv = decode_state_vector_strict(&encode_state_vector_from_update(&merged).unwrap()).unwrap();
    assert_eq!(sv.get(&7), Some(&10));

    // Clocks 10..12 must remain open for subsequent edits instead of being shadowed by GC [10, 12).
    let tail = make_item(7, 10, "ab");
    let with_tail = merge_updates(&[&merged, &tail]).unwrap();
    let tail_sv = decode_state_vector_strict(&encode_state_vector_from_update(&with_tail).unwrap()).unwrap();
    assert_eq!(tail_sv.get(&7), Some(&12));

    // Case 2: Item [0, 10) + GCs [2, 4), [6, 14) -> Item [0, 10) + GC [10, 14), SV=14.
    let gc_overhang = make_gc(7, &[(2, 2), (6, 8)]);
    let merged_overhang = merge_updates(&[&item, &gc_overhang]).unwrap();
    let parsed_overhang = decode_update_strict(&merged_overhang).unwrap();
    assert_eq!(parsed_overhang.clients[0].structs.len(), 2);
    assert!(matches!(parsed_overhang.clients[0].structs[0], YjsStruct::Item(_)));
    assert_eq!(
        parsed_overhang.clients[0].structs[1],
        YjsStruct::Gc {
            id: YjsId { client: 7, clock: 10 },
            len: 4
        }
    );
    let overhang_sv =
        decode_state_vector_strict(&encode_state_vector_from_update(&merged_overhang).unwrap()).unwrap();
    assert_eq!(overhang_sv.get(&7), Some(&14));

    // Case 3: Item [0, 10), Item [14, 20), GCs [2, 4), [6, 16) -> Item [0, 10), GC [10, 14), Item [14, 20).
    let second_item = make_item(7, 14, "abcdef");
    let gc_bridge = make_gc(7, &[(2, 2), (6, 10)]);
    let bridged = merge_updates(&[&item, &second_item, &gc_bridge]).unwrap();
    let parsed_bridged = decode_update_strict(&bridged).unwrap();
    assert_eq!(parsed_bridged.clients[0].structs.len(), 3);
    assert!(matches!(parsed_bridged.clients[0].structs[0], YjsStruct::Item(_)));
    assert_eq!(
        parsed_bridged.clients[0].structs[1],
        YjsStruct::Gc {
            id: YjsId { client: 7, clock: 10 },
            len: 4
        }
    );
    assert!(matches!(parsed_bridged.clients[0].structs[2], YjsStruct::Item(_)));
    let bridged_sv =
        decode_state_vector_strict(&encode_state_vector_from_update(&bridged).unwrap()).unwrap();
    assert_eq!(bridged_sv.get(&7), Some(&20));
}
