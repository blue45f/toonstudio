//! GLB envelope parser pilot. JSON, digest, model/resource budgets and renderer
//! admission remain the TypeScript validator's responsibility.

#![no_std]
#![forbid(unsafe_code)]

extern crate alloc;

pub mod bvh;
pub mod mesh_integrity;

pub use bvh::{ray_triangle_moller_trumbore, BvhStats, MeshBvh, Ray, RayHit};
pub use mesh_integrity::{
    compute_aabb, compute_smooth_vertex_normals, decode_u16_indices_le, decode_u32_indices_le,
    decode_vec3_f32_le, inspect_mesh_integrity, repair_mesh_and_ground, Aabb, MeshIntegrityReport,
    MeshRepairOptions, RepairedMesh, Vec3, DEFAULT_MIN_TRIANGLE_AREA_SQ,
};

use core::ops::Range;

const HEADER_BYTES: usize = 12;
const CHUNK_HEADER_BYTES: usize = 8;
const GLB_MAGIC: u32 = 0x4654_6c67;
const GLB_VERSION: u32 = 2;
const JSON_CHUNK: u32 = 0x4e4f_534a;
const BIN_CHUNK: u32 = 0x004e_4942;
pub const MAX_JSON_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub struct GlbEnvelope {
    pub json: Range<usize>,
    pub bin: Option<Range<usize>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnvelopeError {
    TruncatedHeader,
    InvalidMagic,
    UnsupportedVersion,
    DeclaredLengthMismatch,
    InvalidChunkAlignment,
    InvalidChunkBounds,
    MissingJsonChunk,
    DuplicateJsonChunk,
    DuplicateBinChunk,
    JsonChunkTooLarge,
    UnsupportedChunkType,
}

impl EnvelopeError {
    pub const fn code(self) -> &'static str {
        match self {
            Self::TruncatedHeader => "truncated-header",
            Self::InvalidMagic => "invalid-magic",
            Self::UnsupportedVersion => "unsupported-version",
            Self::DeclaredLengthMismatch => "declared-length-mismatch",
            Self::InvalidChunkAlignment => "invalid-chunk-alignment",
            Self::InvalidChunkBounds => "invalid-chunk-bounds",
            Self::MissingJsonChunk => "missing-json-chunk",
            Self::DuplicateJsonChunk => "duplicate-json-chunk",
            Self::DuplicateBinChunk => "duplicate-bin-chunk",
            Self::JsonChunkTooLarge => "json-chunk-too-large",
            Self::UnsupportedChunkType => "unsupported-chunk-type",
        }
    }
}

fn read_word(bytes: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let word = bytes.get(offset..end)?.try_into().ok()?;
    Some(u32::from_le_bytes(word))
}

/// Returns half-open, payload-only byte ranges. The configured JSON limit must
/// already have passed caller validation and is clamped to the hard ceiling.
pub fn inspect_glb_envelope(
    bytes: &[u8],
    max_json_bytes: usize,
) -> Result<GlbEnvelope, EnvelopeError> {
    use EnvelopeError::*;

    if bytes.len() < HEADER_BYTES + CHUNK_HEADER_BYTES {
        return Err(TruncatedHeader);
    }
    if read_word(bytes, 0) != Some(GLB_MAGIC) {
        return Err(InvalidMagic);
    }
    if read_word(bytes, 4) != Some(GLB_VERSION) {
        return Err(UnsupportedVersion);
    }
    if read_word(bytes, 8).and_then(|length| usize::try_from(length).ok()) != Some(bytes.len()) {
        return Err(DeclaredLengthMismatch);
    }

    let mut offset = HEADER_BYTES;
    let mut json = None;
    let mut bin = None;
    while offset < bytes.len() {
        if !offset.is_multiple_of(4) {
            return Err(InvalidChunkAlignment);
        }
        let content = offset
            .checked_add(CHUNK_HEADER_BYTES)
            .ok_or(InvalidChunkBounds)?;
        if content > bytes.len() {
            return Err(InvalidChunkBounds);
        }
        let length = usize::try_from(read_word(bytes, offset).ok_or(InvalidChunkBounds)?)
            .map_err(|_| InvalidChunkBounds)?;
        let kind = read_word(bytes, content - 4).ok_or(InvalidChunkBounds)?;
        if length % 4 != 0 {
            return Err(InvalidChunkAlignment);
        }
        let end = content
            .checked_add(length)
            .filter(|end| *end <= bytes.len())
            .ok_or(InvalidChunkBounds)?;
        if offset == HEADER_BYTES && kind != JSON_CHUNK {
            return Err(MissingJsonChunk);
        }
        match kind {
            JSON_CHUNK if json.is_some() => return Err(DuplicateJsonChunk),
            JSON_CHUNK if length > max_json_bytes.min(MAX_JSON_BYTES) => {
                return Err(JsonChunkTooLarge)
            }
            JSON_CHUNK => json = Some(content..end),
            BIN_CHUNK if bin.is_some() => return Err(DuplicateBinChunk),
            BIN_CHUNK => bin = Some(content..end),
            _ => return Err(UnsupportedChunkType),
        }
        offset = end;
    }
    Ok(GlbEnvelope {
        json: json.ok_or(MissingJsonChunk)?,
        bin,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_payload_only_ranges_and_keeps_empty_bin_present() {
        let bytes = b"glTF\x02\0\0\0\x20\0\0\0\x04\0\0\0JSON{}  \0\0\0\0BIN\0";
        assert_eq!(
            inspect_glb_envelope(bytes, MAX_JSON_BYTES),
            Ok(GlbEnvelope {
                json: 20..24,
                bin: Some(32..32)
            }),
        );
        assert_eq!(
            inspect_glb_envelope(bytes, 3),
            Err(EnvelopeError::JsonChunkTooLarge)
        );
        assert_eq!(
            inspect_glb_envelope(&bytes[..19], 3),
            Err(EnvelopeError::TruncatedHeader)
        );
    }

    fn unit_cube_mesh() -> (alloc::vec::Vec<Vec3>, alloc::vec::Vec<u32>) {
        // Y 범위 [-1.0, +1.0] 단위 큐브 (바운딩 크기 2x2x2, 바깥쪽 CCW 와인딩)
        let positions = alloc::vec![
            [-1.0, -1.0, -1.0], // 0
            [1.0, -1.0, -1.0],  // 1
            [1.0, 1.0, -1.0],   // 2
            [-1.0, 1.0, -1.0],  // 3
            [-1.0, -1.0, 1.0],  // 4
            [1.0, -1.0, 1.0],   // 5
            [1.0, 1.0, 1.0],    // 6
            [-1.0, 1.0, 1.0],   // 7
        ];
        let indices = alloc::vec![
            // back (-Z)
            0, 2, 1, 0, 3, 2, // front (+Z)
            4, 5, 6, 4, 6, 7, // left (-X)
            0, 4, 7, 0, 7, 3, // right (+X)
            1, 2, 6, 1, 6, 5, // bottom (-Y)
            0, 1, 5, 0, 5, 4, // top (+Y)
            3, 7, 6, 3, 6, 2,
        ];
        (positions, indices)
    }

    #[test]
    fn validates_watertight_cube_and_grounds_y_to_zero() {
        let (positions, indices) = unit_cube_mesh();
        let report = inspect_mesh_integrity(&positions, &indices, DEFAULT_MIN_TRIANGLE_AREA_SQ);
        assert!(report.is_watertight_manifold);
        assert_eq!(report.triangle_count, 12);
        assert_eq!(report.non_manifold_edge_count, 0);
        assert_eq!(report.boundary_edge_count, 0);
        assert_eq!(report.loose_vertex_count, 0);
        assert_eq!(report.ground_y_offset, 1.0);

        let repaired = repair_mesh_and_ground(&positions, &indices, MeshRepairOptions::default());
        assert!(repaired.after.is_watertight_manifold);
        assert!((repaired.after.bounds.min[1] - 0.0).abs() < 1e-6);
        assert!((repaired.after.bounds.max[1] - 2.0).abs() < 1e-6);
        assert_eq!(repaired.normals.len(), 8);
        for n in &repaired.normals {
            let len_sq = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
            assert!(
                (len_sq - 1.0).abs() < 1e-4,
                "법선 단위 길이 검증 실패: {n:?}"
            );
        }
    }

    #[test]
    fn detects_and_repairs_degenerate_loose_and_non_manifold_geometry() {
        let positions = alloc::vec![
            [0.0, 2.5, 0.0],
            [1.0, 2.5, 0.0],
            [0.0, 3.5, 0.0],
            [1.0, 3.5, 0.0],
            [9.0, 9.0, 9.0], // loose vertex
            [0.0, 2.5, 1.0],
        ];
        // edge (0,1)에 삼각형 3개가 붙는 비다양체 + 동일 정점 퇴화 삼각형 + 범위 초과 인덱스
        let indices = alloc::vec![
            0, 1, 2, // valid 0
            1, 0, 3, // valid 1
            0, 1, 5, // valid 2 -> edge (0,1) count=3 (non-manifold!)
            0, 0, 1, // degenerate
            0, 1, 99, // out of range
        ];
        let report = inspect_mesh_integrity(&positions, &indices, DEFAULT_MIN_TRIANGLE_AREA_SQ);
        assert!(!report.is_watertight_manifold);
        assert_eq!(report.degenerate_triangle_count, 1);
        assert_eq!(report.out_of_range_index_count, 1);
        assert_eq!(report.non_manifold_edge_count, 1);
        assert_eq!(report.loose_vertex_count, 1);

        let repaired = repair_mesh_and_ground(&positions, &indices, MeshRepairOptions::default());
        assert_eq!(repaired.before.valid_triangle_count, 3);
        assert_eq!(repaired.after.degenerate_triangle_count, 0);
        assert_eq!(repaired.after.out_of_range_index_count, 0);
        assert_eq!(repaired.after.loose_vertex_count, 0);
        assert_eq!(repaired.positions.len(), 5);
        assert!((repaired.after.bounds.min[1] - 0.0).abs() < 1e-6);
    }

    #[test]
    fn decodes_le_glb_bin_slices_safely() {
        let mut raw = alloc::vec::Vec::new();
        for f in [1.0f32, 2.0, -3.5, 0.0, 0.5, 4.0] {
            raw.extend_from_slice(&f.to_le_bytes());
        }
        let verts = decode_vec3_f32_le(&raw, 2).expect("정점 디코딩");
        assert_eq!(verts, alloc::vec![[1.0, 2.0, -3.5], [0.0, 0.5, 4.0]]);
        assert!(decode_vec3_f32_le(&raw, 3).is_none());

        let idx_raw = [0u16, 1, 2]
            .iter()
            .flat_map(|v| v.to_le_bytes())
            .collect::<alloc::vec::Vec<_>>();
        assert_eq!(
            decode_u16_indices_le(&idx_raw, 3),
            Some(alloc::vec![0, 1, 2])
        );
        assert_eq!(
            decode_u32_indices_le(&raw[..12], 3).map(|v| v.len()),
            Some(3)
        );
    }

    #[test]
    fn bvh_raycast_matches_brute_force_and_prunes_misses() {
        let (positions, indices) = unit_cube_mesh();
        let bvh = MeshBvh::build(&positions, &indices);
        let stats = bvh.stats();
        assert_eq!(stats.triangle_count, 12);
        assert!(stats.node_count >= 3);
        assert!(stats.leaf_count >= 2);

        let ray = Ray::new([0.1, 0.2, 5.0], [0.0, 0.0, -1.0]);
        let hit = bvh
            .raycast_closest(&positions, &indices, ray, 100.0)
            .expect("전면 교차");
        assert!((hit.distance - 4.0).abs() < 1e-5);
        assert!((hit.position[2] - 1.0).abs() < 1e-5);
        assert!((hit.normal[2] - 1.0).abs() < 1e-5);
        assert!(bvh.raycast_any(&positions, &indices, ray, 10.0));
        assert!(!bvh.raycast_any(&positions, &indices, ray, 3.5));

        let miss = Ray::new([5.0, 5.0, 5.0], [0.0, 0.0, -1.0]);
        assert!(bvh
            .raycast_closest(&positions, &indices, miss, 100.0)
            .is_none());

        // 무작위 그리드 레이 25개로 전수 조사(brute-force)와 BVH 결과 일치 확인
        for gx in -1..=1 {
            for gy in -1..=1 {
                let r = Ray::new([gx as f32 * 0.45, gy as f32 * 0.45, -4.0], [0.0, 0.0, 1.0]);
                let bvh_hit = bvh.raycast_closest(&positions, &indices, r, 50.0);
                let mut brute_best = f32::INFINITY;
                for tri in indices.as_chunks::<3>().0 {
                    if let Some((t, _, _)) = ray_triangle_moller_trumbore(
                        r,
                        positions[tri[0] as usize],
                        positions[tri[1] as usize],
                        positions[tri[2] as usize],
                        50.0,
                    ) {
                        brute_best = brute_best.min(t);
                    }
                }
                assert!((bvh_hit.expect("교차").distance - brute_best).abs() < 1e-5);
            }
        }
    }

    #[test]
    fn bvh_select_nth_matches_brute_force_on_large_grid_with_shared_centroids() {
        let mut positions = alloc::vec::Vec::new();
        let mut indices = alloc::vec::Vec::new();
        let mut base = 0u32;
        for row in 0..16i32 {
            for col in 0..16i32 {
                let x = col as f32 * 0.5;
                let y = row as f32 * 0.5;
                positions.push([x, y, 0.0]);
                positions.push([x + 0.4, y, 0.0]);
                positions.push([x, y + 0.4, 0.0]);
                indices.extend_from_slice(&[base, base + 1, base + 2]);
                base += 3;
            }
        }
        let bvh = MeshBvh::build(&positions, &indices);
        assert_eq!(bvh.stats().triangle_count, 256);
        for row in [0, 7, 15] {
            for col in [0, 5, 15] {
                let r = Ray::new(
                    [col as f32 * 0.5 + 0.1, row as f32 * 0.5 + 0.1, 3.0],
                    [0.0, 0.0, -1.0],
                );
                let bvh_hit = bvh
                    .raycast_closest(&positions, &indices, r, 20.0)
                    .expect("그리드 삼각형 교차");
                let mut brute_best = f32::INFINITY;
                for tri in indices.as_chunks::<3>().0 {
                    if let Some((t, _, _)) = ray_triangle_moller_trumbore(
                        r,
                        positions[tri[0] as usize],
                        positions[tri[1] as usize],
                        positions[tri[2] as usize],
                        20.0,
                    ) {
                        brute_best = brute_best.min(t);
                    }
                }
                assert!((bvh_hit.distance - brute_best).abs() < 1e-5);
            }
        }
    }
}
