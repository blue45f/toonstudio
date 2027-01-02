    use super::*;

    #[test]
    fn md5_matches_rfc1321_vectors() {
        assert_eq!(hex_encode(&md5(b"")), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(hex_encode(&md5(b"abc")), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            hex_encode(&md5(b"message digest")),
            "f96b697d7cb7938d525a2f31aaf161d0"
        );
    }

    #[test]
    fn sha256_and_hmac_match_rfc_vectors() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // RFC 4231 Test Case 2
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(
            hex_encode(&mac),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // RFC 6070 PBKDF2-HMAC-SHA256 vector
        let rfc_pw = decode_test_hex("70617373776f7264");
        let rfc_salt = decode_test_hex("73616c74");
        let dk = pbkdf2_hmac_sha256(&rfc_pw, &rfc_salt, 2, 32);
        assert_eq!(
            hex_encode(&dk),
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
    }

    #[test]
    fn password_hashing_and_iso8601_roundtrip() {
        assert!(random_bytes(0).unwrap().is_empty());
        let (r1, r2) = (random_bytes(16).unwrap(), random_bytes(16).unwrap());
        assert_eq!((r1.len(), r2.len(), r1 != r2), (16, 16, true));
        let short_pw = hex_encode(&random_bytes(2).unwrap());
        assert!(password_policy_error(&short_pw).is_some());
        let pw = hex_encode(&random_bytes(16).unwrap());
        assert!(password_policy_error(&pw).is_none());
        let hashed = hash_password(&pw).unwrap();
        assert!(verify_password(&pw, Some(&hashed)));
        let mut wrong_bytes = random_bytes(16).unwrap();
        if hex_encode(&wrong_bytes) == pw {
            wrong_bytes[0] ^= 0xff;
        }
        let wrong_pw = hex_encode(&wrong_bytes);
        assert!(!verify_password(&wrong_pw, Some(&hashed)));
        assert!(!verify_password(&pw, None));

        let ts = "2026-12-15T08:27:04.123Z";
        let ms = parse_iso8601_ms(ts).unwrap();
        assert_eq!(format_iso8601_utc(ms as u64), ts);
        assert!(parse_iso8601_ms("2026-12-15T17:27:04+09:00").is_some());
    }

    #[test]
    fn next_month_clamps_month_end_instead_of_skipping_a_month() {
        let cases = [
            ("2026-01-31T09:00:00.000Z", "2026-02-28T09:00:00.000Z"),
            ("2028-01-31T09:00:00.000Z", "2028-02-29T09:00:00.000Z"),
            ("2026-03-31T09:00:00.000Z", "2026-04-30T09:00:00.000Z"),
            ("2026-12-31T09:00:00.000Z", "2027-01-31T09:00:00.000Z"),
            ("2026-01-15T09:00:00.000Z", "2026-02-15T09:00:00.000Z"),
        ];
        for (from, expected) in cases {
            let ms = parse_iso8601_ms(from).unwrap() as u64;
            assert_eq!(format_iso8601_utc(next_month_ms(ms)), expected, "{from}");
        }
    }

    #[test]
    fn base64url_decode_rejects_non_canonical_padding_and_roundtrips() {
        for sample in [&b""[..], b"a", b"ab", b"abc", b"abcd", b"hello world!"] {
            let enc = base64url_encode(sample);
            assert_eq!(base64url_decode(&enc).as_deref(), Some(sample));
        }
        // len % 4 == 1 is always invalid
        assert_eq!(base64url_decode("A"), None);
        // len % 4 == 2 with non-zero trailing 4 bits ('B' => v1=1) must be rejected
        assert_eq!(base64url_decode("AB"), None);
        // len % 4 == 2 with zero trailing 4 bits ('Q' => v1=16) succeeds
        assert_eq!(base64url_decode("AQ").as_deref(), Some(&b"\x01"[..]));
        // len % 4 == 3 with non-zero trailing 2 bits ('B' => v2=1) must be rejected
        assert_eq!(base64url_decode("AAB"), None);
        // len % 4 == 3 with zero trailing 2 bits ('E' => v2=4) succeeds
        assert_eq!(base64url_decode("AAE").as_deref(), Some(&b"\x00\x01"[..]));
        // Padding '=' and standard '+'/'/' must be rejected
        assert_eq!(base64url_decode("AA=="), None);
        assert_eq!(base64url_decode("ab+c"), None);
        assert_eq!(base64url_decode("ab/c"), None);
    }
