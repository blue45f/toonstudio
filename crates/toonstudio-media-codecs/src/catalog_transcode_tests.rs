    use super::*;
    use crate::cover_png_codec::adler32;
    use crate::gzip_deflate::deflate_fixed_huffman;
    use crate::gzip_inflate::crc32_ieee;

    fn png_chunk(ctype: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(12 + data.len());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(ctype);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
        out
    }

    fn zlib_compress(raw: &[u8]) -> Vec<u8> {
        let deflated = deflate_fixed_huffman(raw);
        let mut z = Vec::with_capacity(6 + deflated.len());
        z.extend_from_slice(&[0x78, 0x01]);
        z.extend_from_slice(&deflated);
        z.extend_from_slice(&adler32(raw).to_be_bytes());
        z
    }

    fn make_png(w: u32, h: u32, depth: u8, ctype: u8, interlace: u8, extra: &[Vec<u8>], raw: &[u8]) -> Vec<u8> {
        let mut ihdr = [0u8; 13];
        ihdr[0..4].copy_from_slice(&w.to_be_bytes());
        ihdr[4..8].copy_from_slice(&h.to_be_bytes());
        (ihdr[8], ihdr[9], ihdr[12]) = (depth, ctype, interlace);
        let mut out = PNG_SIGNATURE.to_vec();
        out.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
        for c in extra { out.extend_from_slice(c); }
        out.extend_from_slice(&png_chunk(b"IDAT", &zlib_compress(raw)));
        out.extend_from_slice(&png_chunk(b"IEND", &[]));
        out
    }

    #[test]
    fn decodes_palette_trns_adam7_and_rejects_png_bombs_and_lied_mime() {
        // Indexed color_type=3 + PLTE + tRNS alpha preserved -> clean PNG output
        let plte = png_chunk(b"PLTE", &[255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
        let trns = png_chunk(b"tRNS", &[255, 100]);
        let mut raw = Vec::new();
        for y in 0..32u8 {
            raw.push(0); // None filter
            for x in 0..64u8 { raw.push((x + y) & 3); }
        }
        let indexed = make_png(64, 32, 8, 3, 0, &[plte, trns], &raw);
        let out = transcode_cover_to_width(&indexed, "image/png", 32).expect("palette trns");
        assert_eq!(out.content_type, "image/png");
        assert_eq!((out.width, out.height), (32, 16));
        let (dec, has_alpha) = decode_guarded_png(&out.body).expect("re-decode");
        assert!(has_alpha);
        assert!(dec.data.as_chunks::<4>().0.iter().any(|px| px[3] < 255));

        // Adam7 interlaced 8-bit grayscale (17x13)
        let mut adam7_raw = Vec::new();
        for (x0, y0, dx, dy) in ADAM7_PASSES {
            if 17 > x0 && 13 > y0 {
                let (pw, ph) = ((17 - x0).div_ceil(dx), (13 - y0).div_ceil(dy));
                for _ in 0..ph {
                    adam7_raw.push(0);
                    adam7_raw.extend(std::iter::repeat_n(180u8, pw as usize));
                }
            }
        }
        let interlaced = make_png(17, 13, 8, 0, 1, &[], &adam7_raw);
        let (i_img, i_alpha) = decode_guarded_png(&interlaced).expect("adam7");
        assert!(!i_alpha);
        assert_eq!((i_img.width, i_img.height), (17, 13));
        assert_eq!(&i_img.data[0..4], &[180, 180, 180, 255]);

        // 16MP / 64MiB PNG header bounds
        let header_only = |w: u32, h: u32, depth: u8, ctype: u8| {
            let mut b = PNG_SIGNATURE.to_vec();
            let mut ihdr = [0u8; 13];
            ihdr[0..4].copy_from_slice(&w.to_be_bytes());
            ihdr[4..8].copy_from_slice(&h.to_be_bytes());
            (ihdr[8], ihdr[9]) = (depth, ctype);
            b.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
            b
        };
        assert!(read_png_header(&header_only(65_535, 244, 8, 6)).is_some());
        assert!(read_png_header(&header_only(4_001, 4_000, 8, 0)).is_none());
        assert!(read_png_header(&header_only(65_535, 245, 8, 0)).is_none());
        assert!(read_png_header(&header_only(2_047, 4_096, 16, 6)).is_some());
        assert!(read_png_header(&header_only(2_048, 4_096, 16, 6)).is_none());

        // IDAT bomb (1x1 header claiming 2 raw bytes, actually inflates 16 KiB) rejected
        let bomb = make_png(1, 1, 8, 0, 0, &[], &vec![0u8; 16_384]);
        assert!(decode_guarded_png(&bomb).is_none());

        // Lied Content-Type: TIFF with fake IHDR rejected; WebP/AVIF/GIF return None
        let mut fake_tiff = vec![b'I', b'I', 42, 0, 32, 0, 0, 0];
        fake_tiff.extend_from_slice(&png_chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
        assert!(transcode_cover_to_width(&fake_tiff, "image/png", 160).is_none());
        let webp = b"RIFF\x00\x00\x00\x00WEBP";
        assert!(transcode_cover_to_width(webp, "image/webp", 160).is_none());
        assert!(optimize_cover_bytes(webp, "image/avif", None).is_none());
        assert!(optimize_cover_bytes(webp, "image/gif", None).is_none());
    }

    #[test]
    fn jpeg_encode_roundtrip_preserves_colors_and_never_upscales() {
        let mut data = Vec::with_capacity(64 * 48 * 4);
        for y in 0..48u32 {
            for x in 0..64u32 {
                data.extend_from_slice(&[((x * 4) as u8), ((y * 5) as u8), 120, 255]);
            }
        }
        let img = RgbaImage { width: 64, height: 48, data };
        let jpg_q100 = encode_jpeg_rgba(&img, 100).expect("q100");
        let jpg_q82 = encode_jpeg_rgba(&img, COVER_JPEG_QUALITY).expect("q82");
        assert!(jpg_q82.len() < jpg_q100.len());

        // Never upscale when target_width >= width
        assert!(transcode_cover_to_width(&jpg_q82, "image/jpeg", 64).is_none());
        assert!(transcode_cover_to_width(&jpg_q82, "image/jpeg", 320).is_none());

        // optimize_cover_bytes shrinks q100 -> q82 at same size and ignores upscaling target_width
        let opt = optimize_cover_bytes(&jpg_q100, "image/jpeg", Some(320)).expect("shrink q100");
        assert_eq!((opt.width, opt.height), (64, 48));
        assert!(opt.body.len() < jpg_q100.len());

        // JPEG sent with lied Content-Type: image/png is still decoded by magic bytes
        let resized = transcode_cover_to_width(&jpg_q82, "image/png", 32).expect("magic sniff");
        assert_eq!(resized.content_type, "image/jpeg");
        assert_eq!((resized.width, resized.height), (32, 24));

        // Pixel fidelity check on encode -> decode roundtrip
        let dec = decode_jpeg(&jpg_q82).expect("decode q82");
        assert_eq!((dec.width, dec.height), (64, 48));
        let mean_abs_err: f64 = img
            .data
            .as_chunks::<4>()
            .0
            .iter()
            .zip(dec.data.as_chunks::<4>().0.iter())
            .map(|(a, b)| {
                f64::from(a[0].abs_diff(b[0]))
                    + f64::from(a[1].abs_diff(b[1]))
                    + f64::from(a[2].abs_diff(b[2]))
            })
            .sum::<f64>()
            / (64.0 * 48.0 * 3.0);
        assert!(mean_abs_err < 5.0, "unexpected JPEG roundtrip error: {mean_abs_err}");
    }
