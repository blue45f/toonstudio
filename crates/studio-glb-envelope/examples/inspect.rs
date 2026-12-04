//! Test-only native bridge to compare the unshipped Rust pilot with Web validation.
use std::io::{self, Read};
use studio_glb_envelope::inspect_glb_envelope;

fn main() -> io::Result<()> {
    let max_json_bytes: usize = std::env::args()
        .nth(1)
        .expect("JSON ceiling")
        .parse()
        .expect("positive integer");
    let mut bytes = Vec::new();
    io::stdin().take(8 * 1024 * 1024).read_to_end(&mut bytes)?;
    match inspect_glb_envelope(&bytes, max_json_bytes) {
        Ok(envelope) => {
            let bin = envelope.bin.map_or_else(
                || "-".into(),
                |range| format!("{}:{}", range.start, range.end),
            );
            println!("ok {}:{} {bin}", envelope.json.start, envelope.json.end);
        }
        Err(error) => println!("{}", error.code()),
    }
    Ok(())
}
