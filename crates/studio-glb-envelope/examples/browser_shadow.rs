//! Bounded test-only browser ABI; never linked into ToonStudio's asset admission.
#![deny(unsafe_code)]

// Only the export attributes require an exception to the lint; the ABI never
// accepts pointers or uses unsafe blocks, raw memory, or JS imports.
#[cfg(any(target_arch = "wasm32", target_arch = "wasm64"))]
#[allow(unsafe_code)]
mod exports {
    use std::sync::Mutex;
    use studio_glb_envelope::{inspect_glb_envelope, EnvelopeError};

    const CAPACITY: usize = 16 * 1024;
    const PROTOCOL_ERROR: i32 = -1;
    const NO_RANGE: i32 = -1;

    struct Transfer {
        buffer: [u8; CAPACITY],
        expected: usize,
        written: usize,
        result: [i32; 4],
        receiving: bool,
    }

    static INPUT: Mutex<Transfer> = Mutex::new(Transfer {
        buffer: [0; CAPACITY],
        expected: 0,
        written: 0,
        result: [NO_RANGE; 4],
        receiving: false,
    });

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_pointer_width_bits() -> u32 {
        usize::BITS
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_abi_version() -> i32 {
        1
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_capacity() -> i32 {
        CAPACITY as i32
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_begin(length: u32) -> i32 {
        let Ok(mut input) = INPUT.lock() else {
            return PROTOCOL_ERROR;
        };
        input.receiving = false;
        input.result = [NO_RANGE; 4];
        input.written = 0;
        let length = length as usize;
        if length > CAPACITY {
            return PROTOCOL_ERROR;
        }
        input.expected = length;
        input.receiving = true;
        0
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_push(word: u32) -> i32 {
        let Ok(mut input) = INPUT.lock() else {
            return PROTOCOL_ERROR;
        };
        if !input.receiving || input.written >= input.expected {
            input.receiving = false;
            input.result = [NO_RANGE; 4];
            return PROTOCOL_ERROR;
        }
        let start = input.written;
        let end = (start + 4).min(input.expected);
        input.buffer[start..end].copy_from_slice(&word.to_le_bytes()[..end - start]);
        input.written = end;
        0
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_finish(max_json_bytes: u32) -> i32 {
        let Ok(mut input) = INPUT.lock() else {
            return PROTOCOL_ERROR;
        };
        input.result = [NO_RANGE; 4];
        if !input.receiving || input.written != input.expected || max_json_bytes == 0 {
            input.receiving = false;
            return PROTOCOL_ERROR;
        }
        input.receiving = false;
        let envelope =
            match inspect_glb_envelope(&input.buffer[..input.expected], max_json_bytes as usize) {
                Ok(value) => value,
                Err(error) => {
                    return match error {
                        EnvelopeError::TruncatedHeader => 1,
                        EnvelopeError::InvalidMagic => 2,
                        EnvelopeError::UnsupportedVersion => 3,
                        EnvelopeError::DeclaredLengthMismatch => 4,
                        EnvelopeError::InvalidChunkAlignment => 5,
                        EnvelopeError::InvalidChunkBounds => 6,
                        EnvelopeError::MissingJsonChunk => 7,
                        EnvelopeError::DuplicateJsonChunk => 8,
                        EnvelopeError::DuplicateBinChunk => 9,
                        EnvelopeError::JsonChunkTooLarge => 10,
                        EnvelopeError::UnsupportedChunkType => 11,
                    }
                }
            };
        input.result[..2].copy_from_slice(&[envelope.json.start as i32, envelope.json.end as i32]);
        if let Some(bin) = envelope.bin {
            input.result[2..].copy_from_slice(&[bin.start as i32, bin.end as i32]);
        }
        0
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn studio_glb_shadow_range(index: u32) -> i32 {
        INPUT
            .lock()
            .ok()
            .and_then(|input| input.result.get(index as usize).copied())
            .unwrap_or(NO_RANGE)
    }
}
