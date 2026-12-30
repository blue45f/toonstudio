#![forbid(unsafe_code)]
//! `pg17_crdt_root_schema` 및 저장소/가드 테스트용 유효 Studio CRDT 픽스처 빌더.

use serde_json::json;

use crate::realtime::yjs_protocol_v1::{
    encode_update, ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, Lib0Any,
    YjsId, YjsItem, YjsStruct, YjsTypeRef, YjsUpdate,
};

use super::primitives::js_encode_uri_component;

pub(crate) const OP_UUID_1: &str = "550e8400-e29b-41d4-a716-446655440000";
pub(crate) const MASK_UUID_1: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
pub(crate) const HASH_A: &str =
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
pub(crate) const HASH_B: &str =
    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

pub(crate) struct DocBuilder {
    client: u64,
    clock: u64,
    structs: Vec<YjsStruct>,
    deletes: Vec<(u64, Vec<DeleteRange>)>,
}

impl DocBuilder {
    pub(crate) fn new(client: u64) -> Self {
        Self {
            client,
            clock: 0,
            structs: Vec::new(),
            deletes: Vec::new(),
        }
    }

    pub(crate) fn root_map(&mut self, root: &str, key: &str, val: Lib0Any) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += 1;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::YKey(root.to_owned())),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content: ItemContent::Any(vec![val]),
        }));
        id
    }

    pub(crate) fn root_map_type(&mut self, root: &str, key: &str, ty: YjsTypeRef) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += 1;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::YKey(root.to_owned())),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content: ItemContent::Type(ty),
        }));
        id
    }

    pub(crate) fn root_array_push_type(
        &mut self,
        root: &str,
        prev: Option<YjsId>,
        ty: YjsTypeRef,
    ) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += 1;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: prev,
            right_origin: None,
            parent: if prev.is_none() {
                Some(ItemParent::YKey(root.to_owned()))
            } else {
                None
            },
            parent_sub: None,
            has_parent_sub_bit: false,
            content: ItemContent::Type(ty),
        }));
        id
    }

    pub(crate) fn root_array_push_any(&mut self, root: &str, items: Vec<Lib0Any>) -> YjsId {
        let len = items.len() as u64;
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += len;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::YKey(root.to_owned())),
            parent_sub: None,
            has_parent_sub_bit: false,
            content: ItemContent::Any(items),
        }));
        id
    }

    pub(crate) fn nested_map(&mut self, parent: YjsId, key: &str, val: Lib0Any) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += 1;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::Id(parent)),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content: ItemContent::Any(vec![val]),
        }));
        id
    }

    pub(crate) fn nested_map_type(&mut self, parent: YjsId, key: &str, ty: YjsTypeRef) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += 1;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::Id(parent)),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content: ItemContent::Type(ty),
        }));
        id
    }

    pub(crate) fn nested_array_nums(&mut self, parent: YjsId, nums: &[f64]) -> YjsId {
        let items: Vec<Lib0Any> = nums.iter().map(|&n| f64_any(n)).collect();
        let len = items.len() as u64;
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.clock += len;
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::Id(parent)),
            parent_sub: None,
            has_parent_sub_bit: false,
            content: ItemContent::Any(items),
        }));
        id
    }

    pub(crate) fn add_page(&mut self, page_id: &str) -> String {
        let root = format!("studio-page:{}", js_encode_uri_component(page_id));
        self.root_map("studio-pages", page_id, Lib0Any::Bool(true));
        self.root_map(&root, "id", s_any(page_id));
        self.root_map(&root, "payloadVersion", i_any(1));
        self.root_map(&root, "deleted", Lib0Any::Bool(false));
        self.root_map(&root, "prop:bg", s_any("#ffffff"));
        self.root_map(&root, "prop:bgGrad", Lib0Any::Null);
        self.root_map(&root, "prop:canvasH", i_any(1_600));
        root
    }

    pub(crate) fn add_scene_header(
        &mut self,
        id: &str,
        page_id: &str,
        layer_id: &str,
        scene_type: &str,
    ) -> String {
        let root = format!("scene-element:{}", js_encode_uri_component(id));
        self.root_map("scene-elements", id, Lib0Any::Bool(true));
        self.root_map(&root, "id", s_any(id));
        self.root_map(&root, "pageId", s_any(page_id));
        self.root_map(&root, "layerId", s_any(layer_id));
        self.root_map(&root, "payloadVersion", i_any(1));
        self.root_map(&root, "type", s_any(scene_type));
        self.root_map(&root, "deleted", Lib0Any::Bool(false));
        root
    }

    pub(crate) fn add_layer_group(&mut self, page_id: &str, group_id: &str, name: &str) -> String {
        let key = format!(
            "{}:{}{}:{}",
            page_id.encode_utf16().count(),
            page_id,
            group_id.encode_utf16().count(),
            group_id
        );
        let root = format!("layer-group:{}", js_encode_uri_component(&key));
        self.root_map("layer-groups", &key, Lib0Any::Bool(true));
        self.root_map(&root, "id", s_any(group_id));
        self.root_map(&root, "pageId", s_any(page_id));
        self.root_map(&root, "payloadVersion", i_any(1));
        self.root_map(&root, "deleted", Lib0Any::Bool(false));
        self.root_map(&root, "prop:name", s_any(name));
        root
    }

    pub(crate) fn add_basic_stroke(
        &mut self,
        id: &str,
        page_id: &str,
        layer_id: &str,
        payload_version: i64,
    ) -> YjsId {
        self.add_stroke_with_point_count(id, page_id, layer_id, payload_version, 2)
    }

    pub(crate) fn add_stroke_with_point_count(
        &mut self,
        id: &str,
        page_id: &str,
        layer_id: &str,
        payload_version: i64,
        point_count: usize,
    ) -> YjsId {
        let map_id = self.root_map_type("strokes", id, YjsTypeRef::Map);
        self.nested_map(map_id, "id", s_any(id));
        self.nested_map(map_id, "pageId", s_any(page_id));
        self.nested_map(map_id, "layerId", s_any(layer_id));
        self.nested_map(map_id, "status", s_any("finalized"));
        self.nested_map(map_id, "deleted", Lib0Any::Bool(false));
        self.nested_map(map_id, "payloadVersion", i_any(payload_version));
        self.nested_map(map_id, "type", s_any("draw"));
        self.nested_map(map_id, "kind", s_any("freehand"));
        self.nested_map(map_id, "mode", s_any("pen"));
        self.nested_map(map_id, "stroke", s_any("#123456"));
        self.nested_map(map_id, "strokeWidth", i_any(8));
        let mut pts = Vec::with_capacity(point_count * 2);
        let mut pressures = Vec::with_capacity(point_count);
        let mut tilt_xs = Vec::with_capacity(point_count);
        let mut tilt_ys = Vec::with_capacity(point_count);
        let mut twists = Vec::with_capacity(point_count);
        let mut speeds = Vec::with_capacity(point_count);
        let mut tangentials = Vec::with_capacity(point_count);
        for i in 0..point_count {
            let f = i as f64;
            pts.push(1.0 + f);
            pts.push(2.0 + f);
            pressures.push(0.5);
            tilt_xs.push(10.0);
            tilt_ys.push(-5.0);
            twists.push(30.0);
            speeds.push(1.0);
            tangentials.push(0.1);
        }
        for (key, vals) in [
            ("points", pts.as_slice()),
            ("pressures", pressures.as_slice()),
            ("tiltXs", tilt_xs.as_slice()),
            ("tiltYs", tilt_ys.as_slice()),
            ("twists", twists.as_slice()),
            ("speeds", speeds.as_slice()),
            ("tangentialPressures", tangentials.as_slice()),
        ] {
            let arr_id = self.nested_map_type(map_id, key, YjsTypeRef::Array);
            self.nested_array_nums(arr_id, vals);
        }
        map_id
    }

    pub(crate) fn into_block(self) -> ClientStructBlock {
        ClientStructBlock {
            client: self.client,
            structs: self.structs,
        }
    }

    pub(crate) fn build(self) -> YjsUpdate {
        YjsUpdate {
            clients: if self.structs.is_empty() {
                vec![]
            } else {
                vec![ClientStructBlock {
                    client: self.client,
                    structs: self.structs,
                }]
            },
            delete_set: DeleteSet {
                clients: self.deletes,
            },
        }
    }

    pub(crate) fn encode(self) -> Vec<u8> {
        encode_update(&self.build()).expect("encode update")
    }
}

pub(crate) fn s_any(s: &str) -> Lib0Any {
    Lib0Any::String(s.to_owned())
}

pub(crate) fn i_any(n: i64) -> Lib0Any {
    Lib0Any::Int {
        negative: n < 0,
        magnitude: n.unsigned_abs(),
    }
}

pub(crate) fn f64_any(n: f64) -> Lib0Any {
    Lib0Any::Float64(n.to_bits())
}

pub(crate) fn json_to_any(val: &serde_json::Value) -> Lib0Any {
    match val {
        serde_json::Value::Null => Lib0Any::Null,
        serde_json::Value::Bool(b) => Lib0Any::Bool(*b),
        serde_json::Value::Number(n) => {
            if let Some(u) = n.as_u64() {
                Lib0Any::Int {
                    negative: false,
                    magnitude: u,
                }
            } else if let Some(i) = n.as_i64() {
                Lib0Any::Int {
                    negative: i < 0,
                    magnitude: i.unsigned_abs(),
                }
            } else {
                Lib0Any::Float64(n.as_f64().unwrap_or(0.0).to_bits())
            }
        }
        serde_json::Value::String(s) => Lib0Any::String(s.clone()),
        serde_json::Value::Array(items) => Lib0Any::Array(items.iter().map(json_to_any).collect()),
        serde_json::Value::Object(map) => Lib0Any::Object(
            map.iter()
                .map(|(k, v)| (k.clone(), json_to_any(v)))
                .collect(),
        ),
    }
}

pub(crate) fn valid_stroke_client_block(client: u64, stroke_id: &str) -> ClientStructBlock {
    let mut b = DocBuilder::new(client);
    b.add_basic_stroke(stroke_id, "p1", "page-root", 1);
    b.into_block()
}

pub(crate) fn valid_page_update(client: u64, page_id: &str) -> Vec<u8> {
    let mut b = DocBuilder::new(client);
    b.add_page(page_id);
    b.encode()
}

pub(crate) fn valid_large_stroke_update(client: u64, stroke_id: &str, point_count: usize) -> Vec<u8> {
    let mut b = DocBuilder::new(client);
    b.add_stroke_with_point_count(stroke_id, "p1", "page-root", 1, point_count);
    b.encode()
}

pub(crate) fn valid_bubble_procedural_svg() -> serde_json::Value {
    json!({
        "version": 1, "generatorVersion": 1, "kind": "bubble",
        "params": {
            "shapeType": "Ellipse", "emotionType": "General", "width": 240, "height": 140,
            "numPoints": 24, "sharpness": 2, "radiusVariance": 0.15, "angleVariance": 0.1,
            "normalSpacing": 6, "innerRatio": 0.78, "normalLength": 18, "lengthVariance": 0.12,
            "taperWidth": 2, "numCurves": 14, "convexity": 0.85, "exponent": 4,
            "hasTail": true, "tailThickness": 30, "tailTipOffset": [-24, 92]
        }
    })
}

/// 10종 authoring/preserved reader capability를 모두 포함하는 스키마 정합 Studio CRDT 문서.
pub(crate) fn valid_all_authoring_caps_update() -> Vec<u8> {
    let mut b = DocBuilder::new(10);
    let page = b.add_page("p1");
    b.root_map(&page, "prop:canvasW", i_any(800));
    b.root_map(
        &page,
        "prop:printFrames",
        json_to_any(&json!([{
            "trim": { "x": 0, "y": 0, "width": 800, "height": 1200 },
            "bleed": 24,
            "inner": null
        }])),
    );
    b.root_map(
        &page,
        "prop:grade",
        json_to_any(&json!({
            "brightness": 1, "contrast": 1, "saturation": 1,
            "hue": 0, "sepia": 0, "grayscale": 0, "vignette": 0
        })),
    );
    let grp = b.add_layer_group("p1", "g1", "선화");
    b.root_map(
        &grp,
        "prop:compositePath",
        json_to_any(&json!([{ "id": "f1", "blendMode": "multiply", "opacity": 1, "clipBelow": false }])),
    );
    let txt = b.add_scene_header("txt-1", "p1", "page-root", "text");
    b.root_map(&txt, "prop:text", s_any("대사"));
    b.root_map(&txt, "prop:x", i_any(10));
    b.root_map(&txt, "prop:y", i_any(20));
    b.root_map(&txt, "prop:width", i_any(200));
    b.root_map(&txt, "prop:fontSize", i_any(16));
    b.root_map(&txt, "prop:fill", s_any("#111111"));
    b.root_map(&txt, "prop:rotation", i_any(0));
    b.root_map(&txt, "prop:wrapInBox", Lib0Any::Bool(true));
    b.root_map(&txt, "prop:paintOrder", s_any("stroke"));
    b.root_map(&txt, "prop:dynamicText", Lib0Any::Bool(true));
    let svg = b.add_scene_header("svg-1", "p1", "page-root", "reference");
    b.root_map(&svg, "prop:elementType", s_any("image"));
    b.root_map(&svg, "prop:x", i_any(0));
    b.root_map(&svg, "prop:y", i_any(0));
    b.root_map(&svg, "prop:width", i_any(240));
    b.root_map(&svg, "prop:height", i_any(140));
    b.root_map(&svg, "prop:rotation", i_any(0));
    b.root_map(&svg, "prop:src", s_any("procedural-svg://svg-1"));
    b.root_map(&svg, "prop:proceduralSvg", json_to_any(&valid_bubble_procedural_svg()));
    let st = b.add_basic_stroke("st-7", "p1", "page-root", 7);
    b.nested_map(st, "fillRule", s_any("evenodd"));
    b.nested_map(st, "extensions", json_to_any(&json!({ "colorizeMaskEnabled": false })));
    b.encode()
}
