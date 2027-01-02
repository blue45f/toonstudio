    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    fn pair(raw: &[u8]) -> (BufReader<TcpStream>, TcpStream) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local addr");
        let mut client = TcpStream::connect(addr).expect("connect");
        let (server, _) = listener.accept().expect("accept");
        client.write_all(raw).expect("write request");
        client.flush().expect("flush");
        (BufReader::with_capacity(16 * 1024, server), client)
    }

    fn read_once(raw: &[u8]) -> ReadOutcome {
        let (mut reader, client) = pair(raw);
        let stop = AtomicBool::new(false);
        let mut scratch = Vec::new();
        let mut cur_timeout = None;
        let out = read_http_request(&mut reader, &stop, &mut scratch, &mut cur_timeout);
        drop(client);
        out
    }

    #[test]
    fn rejects_invalid_and_ambiguous_transfer_encoding_headers() {
        for bad_te in [
            "notchunked",
            "gzip",
            "chunked, identity",
            "gzip, chunked",
            "chunked, chunked",
            "",
        ] {
            let req = format!(
                "POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: {bad_te}\r\n\r\n0\r\n\r\n"
            );
            assert!(
                matches!(read_once(req.as_bytes()), ReadOutcome::BadRequest),
                "expected BadRequest for Transfer-Encoding: {bad_te}"
            );
        }
        let multi_header = b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\nTransfer-Encoding: identity\r\n\r\n0\r\n\r\n";
        assert!(matches!(read_once(multi_header), ReadOutcome::BadRequest));

        let valid = b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: Chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n";
        match read_once(valid) {
            ReadOutcome::Ready { req, keep_alive } => {
                assert_eq!(&req.body[..], b"hello");
                assert!(keep_alive);
            }
            _ => panic!("expected Ready for valid chunked request"),
        }
    }

    #[test]
    fn connection_close_persists_even_when_keep_alive_follows() {
        let req = b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nConnection: keep-alive\r\n\r\n";
        match read_once(req) {
            ReadOutcome::Ready { keep_alive, .. } => assert!(!keep_alive),
            _ => panic!("expected Ready"),
        }
    }

    #[test]
    fn read_timeout_cache_updates_only_on_success() {
        let (reader, _client) = pair(b"");
        let stream = reader.get_ref();
        let mut current = None;
        set_read_timeout_if_changed(stream, &mut current, Duration::ZERO);
        assert_eq!(current, None);
        let ok_dur = Duration::from_secs(5);
        set_read_timeout_if_changed(stream, &mut current, ok_dur);
        assert_eq!(current, Some(ok_dur));
        set_read_timeout_if_changed(stream, &mut current, Duration::ZERO);
        assert_eq!(current, Some(ok_dur));
    }

    #[test]
    fn read_request_line_accepts_only_http_1_0_and_1_1() {
        for bad in ["HTTP/1.9", "HTTP/1.2", "HTTP/1.10", "HTTP/2.0"] {
            let raw = format!("GET /api/health {bad}\r\nHost: localhost\r\n\r\n");
            assert!(
                matches!(read_once(raw.as_bytes()), ReadOutcome::BadRequest),
                "expected BadRequest for {bad}"
            );
        }
        match read_once(b"GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n") {
            ReadOutcome::Ready { keep_alive, .. } => assert!(!keep_alive),
            _ => panic!("expected Ready for HTTP/1.0"),
        }
        match read_once(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\n\r\n") {
            ReadOutcome::Ready { keep_alive, .. } => assert!(keep_alive),
            _ => panic!("expected Ready for HTTP/1.1"),
        }
    }

    #[test]
    fn chunked_body_reads_incrementally_without_eager_full_allocation() {
        let mut raw = Vec::new();
        raw.extend_from_slice(
            b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n",
        );
        // Claims a 2 MiB chunk (> 1 MiB prealloc cap) then sends only 16 bytes and closes.
        let claimed = 2 * 1024 * 1024usize;
        raw.extend_from_slice(format!("{claimed:x}\r\n0123456789abcdef").as_bytes());
        let (mut reader, client) = pair(&raw);
        drop(client);
        let mut scratch = Vec::new();
        let mut cur_timeout = None;
        let stop = AtomicBool::new(false);
        let out = read_http_request(&mut reader, &stop, &mut scratch, &mut cur_timeout);
        assert!(matches!(out, ReadOutcome::BadRequest));

        // Direct read_body_chunked check verifies incremental read handles truncated big chunk cleanly.
        let (mut r2, c2) = pair(format!("{claimed:x}\r\nshort").as_bytes());
        drop(c2);
        let err = read_body_chunked(
            &mut r2,
            claimed + 1024,
            &mut scratch,
            &mut BodyReadBudget::new(Instant::now(), BODY_TOTAL_READ_TIMEOUT, claimed + 1024),
            &mut cur_timeout,
        )
        .unwrap_err();
        assert!(!err);
    }

    #[test]
    fn slow_header_and_body_abort_promptly_at_cumulative_deadline() {
        let stop = AtomicBool::new(false);
        let mut scratch = Vec::new();
        let mut cur_timeout = None;
        let short = Duration::from_millis(90);

        let (mut r_hdr, mut c_hdr) = pair(b"GET /api/health HTTP/1.1\r\nHost: loc");
        let drip_hdr = std::thread::spawn(move || {
            for _ in 0..8 {
                std::thread::sleep(Duration::from_millis(30));
                if c_hdr.write_all(b"a").is_err() { break; }
            }
        });
        let t_hdr = Instant::now();
        let out_hdr = read_http_request_with_deadlines(&mut r_hdr, &stop, &mut scratch, &mut cur_timeout, false, short, short);
        assert!(matches!(out_hdr, ReadOutcome::BadRequest));
        assert!(t_hdr.elapsed() < Duration::from_millis(500));
        let _ = drip_hdr.join();

        let (mut r_body, mut c_body) = pair(b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nContent-Length: 10\r\n\r\nab");
        let drip_body = std::thread::spawn(move || {
            for _ in 0..8 {
                std::thread::sleep(Duration::from_millis(30));
                if c_body.write_all(b"x").is_err() { break; }
            }
        });
        let t_body = Instant::now();
        cur_timeout = None;
        let out_body = read_http_request_with_deadlines(&mut r_body, &stop, &mut scratch, &mut cur_timeout, false, Duration::from_secs(2), short);
        assert!(matches!(out_body, ReadOutcome::BadRequest));
        assert!(t_body.elapsed() < Duration::from_millis(500));
        let _ = drip_body.join();

        let (mut r_chk, mut c_chk) = pair(b"POST /api/health HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nab");
        let drip_chk = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(160));
            let _ = c_chk.write_all(b"cde\r\n0\r\n\r\n");
        });
        let t_chk = Instant::now();
        cur_timeout = None;
        let out_chk = read_http_request_with_deadlines(&mut r_chk, &stop, &mut scratch, &mut cur_timeout, false, Duration::from_secs(2), short);
        assert!(matches!(out_chk, ReadOutcome::BadRequest));
        assert!(t_chk.elapsed() < Duration::from_millis(500));
        let _ = drip_chk.join();
    }

    #[test]
    fn body_budget_credits_only_in_time_payload_with_absolute_cap() {
        const MIB: usize = 1024 * 1024;
        let start = Instant::now();
        let mut large = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, 64 * MIB + 65_536);
        assert_eq!(large.deadline() - start, Duration::from_secs(60));
        // 8 Mbit/s = 1,000,000 bytes/s; each actual 64 KiB read earns progress.
        for i in 1..=(64 * MIB / BODY_READ_CHUNK_BYTES) {
            let nanos = (i * BODY_READ_CHUNK_BYTES) as u64 * 1_000;
            large.credit_at(BODY_READ_CHUNK_BYTES, start + Duration::from_nanos(nanos)).unwrap();
        }
        assert_eq!(large.received_bytes, 64 * MIB);
        assert_eq!(large.deadline() - start, Duration::from_secs(108));
        assert!(large.check_at(start + Duration::from_secs(108)).is_err());

        let mut small = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, 16 * MIB);
        small.credit_at(16 * MIB, start + Duration::from_secs(59)).unwrap();
        assert_eq!(small.deadline() - start, Duration::from_secs(60));
        assert!(small.credit_at(1, start + Duration::from_secs(59)).is_err());

        let mut trickle = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, 64 * MIB);
        trickle.credit_at(1, start + Duration::from_secs(29)).unwrap();
        trickle.credit_at(1, start + Duration::from_secs(58)).unwrap();
        assert!(trickle.credit_at(0, start + Duration::from_secs(60)).is_err());
        assert!(trickle.credit_at(32 * MIB, start + Duration::from_secs(61)).is_err());
        assert_eq!(trickle.received_bytes, 2);
        let mut stalled = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, 64 * MIB);
        assert!(stalled.check_at(start + Duration::from_secs(60)).is_err());
        assert!(stalled.credit_at(17 * MIB, start + Duration::from_secs(60)).is_err());
        assert_eq!(stalled.received_bytes, 0);

        let mut capped = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, 128 * MIB);
        capped.credit_at(128 * MIB, start + Duration::from_secs(1)).unwrap();
        assert_eq!(capped.deadline() - start, BODY_MAX_TOTAL_READ_TIMEOUT);
        assert!(capped.check_at(start + BODY_MAX_TOTAL_READ_TIMEOUT).is_err());
    }

    #[test]
    fn fixed_and_chunked_single_large_payload_credit_each_read_without_framing() {
        const MIB: usize = 1024 * 1024;
        let len = 17 * MIB;
        for chunked in [false, true] {
            let prefix = if chunked { format!("{len:x}\r\n") } else { String::new() };
            let (mut reader, mut client) = pair(prefix.as_bytes());
            let start = Instant::now();
            let mut budget = BodyReadBudget::new(start, BODY_TOTAL_READ_TIMEOUT, len);
            let writer = std::thread::spawn(move || {
                let block = [0xA5u8; 16 * 1024];
                for _ in 0..len / block.len() { client.write_all(&block).unwrap(); }
                if chunked { client.write_all(b"\r\n0\r\nX-Trace: ignored\r\n\r\n").unwrap(); }
            });
            let mut current = None;
            let mut scratch = Vec::new();
            let bytes = if chunked {
                read_body_chunked(&mut reader, len, &mut scratch, &mut budget, &mut current).unwrap()
            } else {
                read_body_exact(&mut reader, len, &mut budget, &mut current).unwrap()
            };
            writer.join().unwrap();
            assert_eq!(bytes.len(), len);
            assert!(bytes.iter().all(|b| *b == 0xA5));
            assert_eq!(budget.received_bytes, len);
            assert_eq!(budget.deadline() - start, Duration::from_secs(61));
        }
    }

    #[test]
    fn large_route_rejects_declared_and_chunked_over_limit_before_credit() {
        let path = "/api/creator/works/w/bg3d-bundles/b/revisions/r/artifacts/color";
        let max = 64 * 1024 * 1024 + 65_536usize;
        let claimed = max + 1;
        for framing in [format!("Content-Length: {claimed}\r\n\r\n"),
                        format!("Transfer-Encoding: chunked\r\n\r\n{claimed:x}\r\n")] {
            let raw = format!("PUT {path} HTTP/1.1\r\nHost: localhost\r\n{framing}");
            assert!(matches!(read_once(raw.as_bytes()), ReadOutcome::PayloadTooLarge { limit, .. } if limit == max));
        }
    }

    #[test]
    fn read_exact_into_reads_directly_handles_interrupted_and_restores_len_on_eof() {
        struct FlakyReader<'a> {
            data: &'a [u8],
            pos: usize,
            interrupt_next: bool,
            max_step: usize,
        }
        impl Read for FlakyReader<'_> {
            fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
                if self.interrupt_next {
                    self.interrupt_next = false;
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::Interrupted,
                        "interrupted",
                    ));
                }
                if self.pos >= self.data.len() {
                    return Ok(0);
                }
                let take = out.len().min(self.max_step).min(self.data.len() - self.pos);
                out[..take].copy_from_slice(&self.data[self.pos..self.pos + take]);
                self.pos += take;
                Ok(take)
            }
        }

        let payload: Vec<u8> = (0..(BODY_READ_CHUNK_BYTES + 1234))
            .map(|i| (i % 251) as u8)
            .collect();
        let mut reader = FlakyReader {
            data: &payload,
            pos: 0,
            interrupt_next: true,
            max_step: 4093,
        };
        let mut buf = BytesMut::from(&b"hdr:"[..]);
        read_exact_into(&mut reader, payload.len(), &mut buf).expect("exact read");
        assert_eq!(&buf[..4], b"hdr:");
        assert_eq!(&buf[4..], payload.as_slice());

        let mut eof_reader = FlakyReader {
            data: b"abc",
            pos: 0,
            interrupt_next: false,
            max_step: 8,
        };
        let mut partial = BytesMut::from(&b"keep:"[..]);
        assert!(read_exact_into(&mut eof_reader, 10, &mut partial).is_err());
        assert_eq!(&partial[..], b"keep:");
    }
