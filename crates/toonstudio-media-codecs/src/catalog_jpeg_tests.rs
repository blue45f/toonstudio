use super::*;
use crate::catalog_transcode::transcode_cover_to_width;

fn push_seg(out: &mut Vec<u8>, marker: u8, payload: &[u8]) {
    out.extend_from_slice(&[0xff, marker]);
    out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(payload);
}

fn minimal_sof_dht_jpeg(counts: &[u8; 16], symbols: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0xff, 0xd8];
    push_seg(&mut bytes, 0xc0, &[8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
    push_dht(&mut bytes, 0x00, counts, symbols);
    bytes.extend_from_slice(&[0xff, 0xd9]);
    bytes
}

#[test]
fn rejects_oversubscribed_dht_without_panicking() {
    let syms: Vec<u8> = (0u8..=255).collect();
    let cases: [([u8; 16], usize); 4] = [
        ([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3),
        ([0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 5),
        ([1, 0, 0, 0, 0, 0, 0, 129, 0, 0, 0, 0, 0, 0, 0, 0], 130),
        ([0, 0, 0, 0, 0, 0, 1, 255, 0, 0, 0, 0, 0, 0, 0, 0], 256),
    ];
    for (counts, n) in cases {
        let bad = minimal_sof_dht_jpeg(&counts, &syms[..n]);
        assert_eq!(decode_jpeg(&bad).unwrap_err(), "oversubscribed jpeg huffman table");
        assert!(transcode_cover_to_width(&bad, "image/jpeg", 1).is_none());
    }
    let c8_exact = [1, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0];
    assert!(HuffmanTable::build(&c8_exact, &syms[..129]).is_ok());
}

fn build_gray_jpeg(sof_marker: u8, scans: &[(u8, u8, u8, &[u8])]) -> Vec<u8> {
    let mut out = vec![0xff, 0xd8];
    let mut dqt = [80u8; 65];
    dqt[0] = 0x00;
    push_seg(&mut out, 0xdb, &dqt);
    push_seg(&mut out, sof_marker, &[8, 0, 8, 0, 8, 1, 1, 0x11, 0]);
    let dc_bits = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    let ac_bits = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    push_dht(&mut out, 0x00, &dc_bits, &[0, 1]);
    push_dht(&mut out, 0x10, &ac_bits, &[0x00]);
    for &(ss, se, ahal, entropy) in scans {
        push_seg(&mut out, 0xda, &[1, 1, 0x00, ss, se, ahal]);
        out.extend_from_slice(entropy);
    }
    out.extend_from_slice(&[0xff, 0xd9]);
    out
}

#[test]
fn enforces_scan_count_cap_for_progressive_and_baseline() {
    let mut scans: Vec<(u8, u8, u8, &[u8])> = vec![
        (0, 0, 0x01, &[0xc0]), (0, 0, 0x10, &[0x80]),
        (1, 1, 0x01, &[0x00]), (1, 1, 0x10, &[0x00]),
    ];
    for k in 2u8..=61 { scans.push((k, k, 0x00, &[0x00])); }
    assert_eq!(scans.len(), MAX_JPEG_PROGRESSIVE_SCANS);
    let img = decode_jpeg(&build_gray_jpeg(0xc2, &scans)).expect("64 scans allowed");
    assert_eq!((img.width, img.height), (8, 8));
    assert_eq!(&img.data[0..4], &[158, 158, 158, 255]);

    scans.push((62, 63, 0x00, &[0x00]));
    assert_eq!(decode_jpeg(&build_gray_jpeg(0xc2, &scans)).unwrap_err(), "too many jpeg scans");

    assert!(decode_jpeg(&build_gray_jpeg(0xc0, &[(0, 63, 0x00, &[0x00])])).is_ok());
    let base_over = build_gray_jpeg(0xc0, &[(0, 63, 0x00, &[0x00]), (0, 63, 0x00, &[0x00])]);
    assert_eq!(decode_jpeg(&base_over).unwrap_err(), "too many jpeg scans");
}
