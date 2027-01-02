    use super::*;

    fn minimal_gray_jpeg(width: u16, height: u16, orient: Option<u16>) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8];
        if let Some(o) = orient {
            let mut exif = vec![0u8; 32];
            exif[0..4].copy_from_slice(b"Exif");
            exif[6..8].copy_from_slice(b"II");
            exif[8..10].copy_from_slice(&42u16.to_le_bytes());
            exif[10..14].copy_from_slice(&8u32.to_le_bytes());
            exif[14..16].copy_from_slice(&1u16.to_le_bytes());
            exif[16..18].copy_from_slice(&0x0112u16.to_le_bytes());
            exif[18..20].copy_from_slice(&3u16.to_le_bytes());
            exif[20..24].copy_from_slice(&1u32.to_le_bytes());
            exif[24..26].copy_from_slice(&o.to_le_bytes());
            out.extend_from_slice(&[0xff, 0xe1]);
            out.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
            out.extend_from_slice(&exif);
        }
        out.extend_from_slice(&[0xff, 0xdb, 0x00, 0x43, 0x00]);
        out.extend_from_slice(&[1u8; 64]);
        out.extend_from_slice(&[0xff, 0xc0, 0x00, 0x0b, 0x08]);
        out.extend_from_slice(&height.to_be_bytes());
        out.extend_from_slice(&width.to_be_bytes());
        out.extend_from_slice(&[0x01, 0x01, 0x11, 0x00]);
        out.extend_from_slice(&[0xff, 0xc4, 0x00, 0x14, 0x00, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x00]);
        out.extend_from_slice(&[0xff, 0xc4, 0x00, 0x14, 0x10, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x00]);
        out.extend_from_slice(&[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
        let blocks = usize::from(width).div_ceil(8) * usize::from(height).div_ceil(8);
        out.resize(out.len() + (blocks * 2).div_ceil(8), 0x00);
        out.extend_from_slice(&[0xff, 0xd9]);
        out
    }

    #[test]
    fn decodes_baseline_jpeg_and_applies_exif_rotation() {
        let img = decode_jpeg_oriented(&minimal_gray_jpeg(8, 4, Some(6))).expect("decode jpeg");
        assert_eq!((img.width, img.height), (4, 8));
        assert_eq!(&img.data[0..4], &[128, 128, 128, 255]);
    }

    #[test]
    fn rejects_excess_sos_scans_in_baseline_jpeg() {
        let mut bytes = minimal_gray_jpeg(8, 8, None);
        // Remove trailing EOI, append a second SOS + entropy byte, then restore EOI.
        bytes.truncate(bytes.len() - 2);
        bytes.extend_from_slice(&[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]);
        assert_eq!(inspect_strict_jpeg(&bytes).unwrap_err(), "too many jpeg scans");
        assert_eq!(decode_jpeg_oriented(&bytes).unwrap_err(), "too many jpeg scans");
    }
