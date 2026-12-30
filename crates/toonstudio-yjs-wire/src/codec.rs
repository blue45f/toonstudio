#![forbid(unsafe_code)]
//! `lib0` 바이너리 리더/라이터와 Yjs v1 업데이트·State Vector 엄격 코덱.

use std::collections::{BTreeMap, BTreeSet};

use super::any_codec::{read_any, validate_json_str, write_any};
use super::{
    ClientStructBlock, DeleteRange, DeleteSet, ItemContent, ItemParent, YjsId, YjsItem, YjsStruct,
    YjsTypeRef, YjsUpdate, YjsV1Error, CONTENT_REF_ANY, CONTENT_REF_BINARY, CONTENT_REF_DELETED,
    CONTENT_REF_DOC, CONTENT_REF_EMBED, CONTENT_REF_FORMAT, CONTENT_REF_JSON, CONTENT_REF_STRING,
    CONTENT_REF_TYPE, INFO_BITS5_MASK, INFO_BIT_ORIGIN, INFO_BIT_PARENT_SUB, INFO_BIT_RIGHT_ORIGIN,
    STRUCT_REF_GC, STRUCT_REF_SKIP, TYPE_REF_ARRAY, TYPE_REF_MAP, TYPE_REF_TEXT,
    TYPE_REF_XML_ELEMENT, TYPE_REF_XML_FRAGMENT, TYPE_REF_XML_HOOK, TYPE_REF_XML_TEXT,
};

pub(crate) struct Lib0Decoder<'a> {
    input: &'a [u8],
    pos: usize,
}

impl<'a> Lib0Decoder<'a> {
    pub(crate) fn new(input: &'a [u8]) -> Self {
        Self { input, pos: 0 }
    }

    pub(crate) fn remaining(&self) -> usize {
        self.input.len().saturating_sub(self.pos)
    }

    pub(crate) fn read_u8(&mut self) -> Result<u8, YjsV1Error> {
        let byte = *self.input.get(self.pos).ok_or(YjsV1Error::Truncated)?;
        self.pos += 1;
        Ok(byte)
    }

    pub(crate) fn read_exact_array<const N: usize>(&mut self) -> Result<[u8; N], YjsV1Error> {
        let end = self.pos.checked_add(N).ok_or(YjsV1Error::Truncated)?;
        let slice = self.input.get(self.pos..end).ok_or(YjsV1Error::Truncated)?;
        self.pos = end;
        slice.try_into().map_err(|_| YjsV1Error::Truncated)
    }

    pub(crate) fn read_var_uint(&mut self) -> Result<u64, YjsV1Error> {
        let mut out = 0u128;
        let mut shift = 0u32;
        loop {
            let byte = self.read_u8()?;
            if shift >= 64 {
                return Err(YjsV1Error::Overflow);
            }
            out = out
                .checked_add(u128::from(byte & 0x7f) << shift)
                .ok_or(YjsV1Error::Overflow)?;
            if out > u128::from(u64::MAX) {
                return Err(YjsV1Error::Overflow);
            }
            if (byte & 0x80) == 0 {
                return Ok(out as u64);
            }
            shift += 7;
        }
    }

    pub(crate) fn read_var_bytes(&mut self) -> Result<&'a [u8], YjsV1Error> {
        let len = usize::try_from(self.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
        let end = self.pos.checked_add(len).ok_or(YjsV1Error::Truncated)?;
        let slice = self.input.get(self.pos..end).ok_or(YjsV1Error::Truncated)?;
        self.pos = end;
        Ok(slice)
    }

    pub(crate) fn read_var_string(&mut self) -> Result<String, YjsV1Error> {
        let bytes = self.read_var_bytes()?;
        std::str::from_utf8(bytes)
            .map(str::to_owned)
            .map_err(|_| YjsV1Error::InvalidUtf8)
    }

    fn read_id(&mut self) -> Result<YjsId, YjsV1Error> {
        Ok(YjsId {
            client: self.read_var_uint()?,
            clock: self.read_var_uint()?,
        })
    }

    fn ensure_eof(&self) -> Result<(), YjsV1Error> {
        let rem = self.remaining();
        if rem > 0 {
            return Err(YjsV1Error::TrailingBytes(rem));
        }
        Ok(())
    }
}

pub(crate) struct Lib0Encoder {
    buf: Vec<u8>,
}

impl Lib0Encoder {
    pub(crate) fn new() -> Self {
        Self { buf: Vec::new() }
    }

    pub(crate) fn with_capacity(cap: usize) -> Self {
        Self {
            buf: Vec::with_capacity(cap),
        }
    }

    pub(crate) fn write_u8(&mut self, byte: u8) {
        self.buf.push(byte);
    }

    pub(crate) fn write_bytes(&mut self, bytes: &[u8]) {
        self.buf.extend_from_slice(bytes);
    }

    pub(crate) fn write_var_uint(&mut self, mut value: u64) {
        while value > 0x7f {
            self.buf.push(0x80 | ((value & 0x7f) as u8));
            value >>= 7;
        }
        self.buf.push((value & 0x7f) as u8);
    }

    pub(crate) fn write_var_bytes(&mut self, bytes: &[u8]) {
        self.write_var_uint(bytes.len() as u64);
        self.buf.extend_from_slice(bytes);
    }

    pub(crate) fn write_var_string(&mut self, s: &str) {
        self.write_var_bytes(s.as_bytes());
    }

    fn write_id(&mut self, id: YjsId) {
        self.write_var_uint(id.client);
        self.write_var_uint(id.clock);
    }

    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.buf
    }
}

pub fn empty_update() -> Vec<u8> {
    vec![0, 0]
}

pub fn validate_update(bytes: &[u8]) -> Result<(), YjsV1Error> {
    decode_update_strict(bytes).map(|_| ())
}

pub fn decode_state_vector_strict(bytes: &[u8]) -> Result<BTreeMap<u64, u64>, YjsV1Error> {
    if bytes.is_empty() {
        return Err(YjsV1Error::EmptyInput);
    }
    let mut dec = Lib0Decoder::new(bytes);
    let count = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
    if count > dec.remaining() / 2 {
        return Err(YjsV1Error::Truncated);
    }
    let mut map = BTreeMap::new();
    for _ in 0..count {
        let client = dec.read_var_uint()?;
        let clock = dec.read_var_uint()?;
        if map.insert(client, clock).is_some() {
            return Err(YjsV1Error::DuplicateStateVectorClient(client));
        }
    }
    dec.ensure_eof()?;
    Ok(map)
}

/// `yjs@13.6.33`과 동일하게 클라이언트 ID 내림차순으로 State Vector를 직렬화한다.
pub fn encode_state_vector_map(sv: &BTreeMap<u64, u64>) -> Vec<u8> {
    let mut enc = Lib0Encoder::with_capacity(1 + sv.len() * 4);
    enc.write_var_uint(sv.len() as u64);
    for (&client, &clock) in sv.iter().rev() {
        enc.write_var_uint(client);
        enc.write_var_uint(clock);
    }
    enc.into_bytes()
}

pub fn decode_update_strict(bytes: &[u8]) -> Result<YjsUpdate, YjsV1Error> {
    if bytes.is_empty() {
        return Err(YjsV1Error::EmptyInput);
    }
    let mut dec = Lib0Decoder::new(bytes);
    let num_clients = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
    if num_clients > dec.remaining() / 3 {
        return Err(YjsV1Error::Truncated);
    }
    let mut seen_clients = BTreeSet::new();
    let mut clients = Vec::with_capacity(num_clients.min(256));
    for _ in 0..num_clients {
        let num_structs = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
        if num_structs == 0 {
            return Err(YjsV1Error::ZeroCountBlock);
        }
        if num_structs > dec.remaining() / 2 {
            return Err(YjsV1Error::Truncated);
        }
        let client = dec.read_var_uint()?;
        if !seen_clients.insert(client) {
            return Err(YjsV1Error::DuplicateClient(client));
        }
        let mut clock = dec.read_var_uint()?;
        let mut structs = Vec::with_capacity(num_structs.min(1024));
        for _ in 0..num_structs {
            let info = dec.read_u8()?;
            let ref_num = info & INFO_BITS5_MASK;
            let st = match ref_num {
                STRUCT_REF_GC => {
                    if info != STRUCT_REF_GC {
                        return Err(YjsV1Error::InvalidStructInfo(info));
                    }
                    let len = dec.read_var_uint()?;
                    if len == 0 {
                        return Err(YjsV1Error::ZeroLengthStruct);
                    }
                    let next_clock = clock.checked_add(len).ok_or(YjsV1Error::Overflow)?;
                    let gc = YjsStruct::Gc {
                        id: YjsId { client, clock },
                        len,
                    };
                    clock = next_clock;
                    gc
                }
                STRUCT_REF_SKIP => {
                    if info != STRUCT_REF_SKIP {
                        return Err(YjsV1Error::InvalidStructInfo(info));
                    }
                    let len = dec.read_var_uint()?;
                    if len == 0 {
                        return Err(YjsV1Error::ZeroLengthStruct);
                    }
                    let next_clock = clock.checked_add(len).ok_or(YjsV1Error::Overflow)?;
                    let skip = YjsStruct::Skip {
                        id: YjsId { client, clock },
                        len,
                    };
                    clock = next_clock;
                    skip
                }
                1..=9 => {
                    let item = read_item(&mut dec, YjsId { client, clock }, info)?;
                    let next_clock = clock.checked_add(item.len()).ok_or(YjsV1Error::Overflow)?;
                    clock = next_clock;
                    YjsStruct::Item(item)
                }
                other => return Err(YjsV1Error::UnknownContentRef(other)),
            };
            structs.push(st);
        }
        clients.push(ClientStructBlock { client, structs });
    }
    let delete_set = read_delete_set(&mut dec)?;
    dec.ensure_eof()?;
    Ok(YjsUpdate {
        clients,
        delete_set,
    })
}

fn read_item(dec: &mut Lib0Decoder<'_>, id: YjsId, info: u8) -> Result<YjsItem, YjsV1Error> {
    let has_origin = (info & INFO_BIT_ORIGIN) != 0;
    let has_right_origin = (info & INFO_BIT_RIGHT_ORIGIN) != 0;
    let has_parent_sub_bit = (info & INFO_BIT_PARENT_SUB) != 0;

    let origin = if has_origin {
        Some(dec.read_id()?)
    } else {
        None
    };
    let right_origin = if has_right_origin {
        Some(dec.read_id()?)
    } else {
        None
    };
    let (parent, parent_sub) = if !has_origin && !has_right_origin {
        let parent_info = dec.read_var_uint()?;
        let parent = match parent_info {
            1 => ItemParent::YKey(dec.read_var_string()?),
            0 => ItemParent::Id(dec.read_id()?),
            other => return Err(YjsV1Error::InvalidParentInfo(other)),
        };
        let parent_sub = if has_parent_sub_bit {
            Some(dec.read_var_string()?)
        } else {
            None
        };
        (Some(parent), parent_sub)
    } else {
        (None, None)
    };
    let content = read_item_content(dec, info & INFO_BITS5_MASK)?;
    Ok(YjsItem {
        id,
        origin,
        right_origin,
        parent,
        parent_sub,
        has_parent_sub_bit,
        content,
    })
}

fn read_item_content(dec: &mut Lib0Decoder<'_>, ref_num: u8) -> Result<ItemContent, YjsV1Error> {
    match ref_num {
        CONTENT_REF_DELETED => {
            let len = dec.read_var_uint()?;
            if len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            Ok(ItemContent::Deleted(len))
        }
        CONTENT_REF_JSON => {
            let len = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
            if len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            if len > dec.remaining() {
                return Err(YjsV1Error::Truncated);
            }
            let mut items = Vec::with_capacity(len.min(1024));
            for _ in 0..len {
                let raw = dec.read_var_string()?;
                validate_json_str(&raw, true)?;
                items.push(raw);
            }
            Ok(ItemContent::Json(items))
        }
        CONTENT_REF_BINARY => Ok(ItemContent::Binary(dec.read_var_bytes()?.to_vec())),
        CONTENT_REF_STRING => {
            let s = dec.read_var_string()?;
            if s.is_empty() {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            Ok(ItemContent::String(s))
        }
        CONTENT_REF_EMBED => {
            let raw = dec.read_var_string()?;
            validate_json_str(&raw, false)?;
            Ok(ItemContent::Embed(raw))
        }
        CONTENT_REF_FORMAT => {
            let key = dec.read_var_string()?;
            let value_json = dec.read_var_string()?;
            validate_json_str(&value_json, false)?;
            Ok(ItemContent::Format { key, value_json })
        }
        CONTENT_REF_TYPE => {
            let type_ref = match dec.read_var_uint()? {
                TYPE_REF_ARRAY => YjsTypeRef::Array,
                TYPE_REF_MAP => YjsTypeRef::Map,
                TYPE_REF_TEXT => YjsTypeRef::Text,
                TYPE_REF_XML_ELEMENT => YjsTypeRef::XmlElement(dec.read_var_string()?),
                TYPE_REF_XML_FRAGMENT => YjsTypeRef::XmlFragment,
                TYPE_REF_XML_HOOK => YjsTypeRef::XmlHook(dec.read_var_string()?),
                TYPE_REF_XML_TEXT => YjsTypeRef::XmlText,
                other => return Err(YjsV1Error::UnknownTypeRef(other)),
            };
            Ok(ItemContent::Type(type_ref))
        }
        CONTENT_REF_ANY => {
            let len = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
            if len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            if len > dec.remaining() {
                return Err(YjsV1Error::Truncated);
            }
            let mut items = Vec::with_capacity(len.min(1024));
            for _ in 0..len {
                items.push(read_any(dec, 0)?);
            }
            Ok(ItemContent::Any(items))
        }
        CONTENT_REF_DOC => {
            let guid = dec.read_var_string()?;
            let opts = read_any(dec, 0)?;
            Ok(ItemContent::Doc { guid, opts })
        }
        other => Err(YjsV1Error::UnknownContentRef(other)),
    }
}

fn read_delete_set(dec: &mut Lib0Decoder<'_>) -> Result<DeleteSet, YjsV1Error> {
    let num_clients = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
    if num_clients > dec.remaining() / 2 {
        return Err(YjsV1Error::Truncated);
    }
    let mut seen_clients = BTreeSet::new();
    let mut clients = Vec::with_capacity(num_clients.min(256));
    for _ in 0..num_clients {
        let client = dec.read_var_uint()?;
        if !seen_clients.insert(client) {
            return Err(YjsV1Error::DuplicateClient(client));
        }
        let num_deletes = usize::try_from(dec.read_var_uint()?).map_err(|_| YjsV1Error::Overflow)?;
        if num_deletes == 0 {
            return Err(YjsV1Error::ZeroCountBlock);
        }
        if num_deletes > dec.remaining() / 2 {
            return Err(YjsV1Error::Truncated);
        }
        let mut ranges = Vec::with_capacity(num_deletes.min(1024));
        for _ in 0..num_deletes {
            let clock = dec.read_var_uint()?;
            let len = dec.read_var_uint()?;
            if len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            let _ = clock.checked_add(len).ok_or(YjsV1Error::Overflow)?;
            ranges.push(DeleteRange { clock, len });
        }
        clients.push((client, ranges));
    }
    Ok(DeleteSet { clients })
}

pub fn encode_update(update: &YjsUpdate) -> Result<Vec<u8>, YjsV1Error> {
    let mut enc = Lib0Encoder::new();
    enc.write_var_uint(update.clients.len() as u64);
    for block in &update.clients {
        if block.structs.is_empty() {
            return Err(YjsV1Error::ZeroCountBlock);
        }
        enc.write_var_uint(block.structs.len() as u64);
        enc.write_var_uint(block.client);
        enc.write_var_uint(block.structs[0].id().clock);
        for st in &block.structs {
            write_struct(&mut enc, st)?;
        }
    }
    write_delete_set(&mut enc, &update.delete_set)?;
    Ok(enc.into_bytes())
}

fn write_struct(enc: &mut Lib0Encoder, st: &YjsStruct) -> Result<(), YjsV1Error> {
    match st {
        YjsStruct::Gc { len, .. } => {
            if *len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            enc.write_u8(STRUCT_REF_GC);
            enc.write_var_uint(*len);
            Ok(())
        }
        YjsStruct::Skip { len, .. } => {
            if *len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            enc.write_u8(STRUCT_REF_SKIP);
            enc.write_var_uint(*len);
            Ok(())
        }
        YjsStruct::Item(item) => write_item(enc, item),
    }
}

fn write_item(enc: &mut Lib0Encoder, item: &YjsItem) -> Result<(), YjsV1Error> {
    if item.is_empty() {
        return Err(YjsV1Error::ZeroLengthStruct);
    }
    let has_origin = item.origin.is_some();
    let has_right_origin = item.right_origin.is_some();
    // yjs@13.6.33 Item.write와 동일: origin/rightOrigin 유무와 무관하게 BIT_PARENT_SUB 유지.
    let emit_parent_sub_bit = item.has_parent_sub_bit || item.parent_sub.is_some();
    let info = (item.content.ref_id() & INFO_BITS5_MASK)
        | if has_origin { INFO_BIT_ORIGIN } else { 0 }
        | if has_right_origin {
            INFO_BIT_RIGHT_ORIGIN
        } else {
            0
        }
        | if emit_parent_sub_bit {
            INFO_BIT_PARENT_SUB
        } else {
            0
        };
    enc.write_u8(info);
    if let Some(origin) = item.origin {
        enc.write_id(origin);
    }
    if let Some(right_origin) = item.right_origin {
        enc.write_id(right_origin);
    }
    if !has_origin && !has_right_origin {
        match item.parent.as_ref().ok_or(YjsV1Error::InvalidParentInfo(u64::MAX))? {
            ItemParent::YKey(key) => {
                enc.write_var_uint(1);
                enc.write_var_string(key);
            }
            ItemParent::Id(pid) => {
                enc.write_var_uint(0);
                enc.write_id(*pid);
            }
        }
        if let Some(sub) = &item.parent_sub {
            enc.write_var_string(sub);
        }
    }
    write_item_content(enc, &item.content)
}

fn write_item_content(enc: &mut Lib0Encoder, content: &ItemContent) -> Result<(), YjsV1Error> {
    match content {
        ItemContent::Deleted(len) => enc.write_var_uint(*len),
        ItemContent::Json(items) => {
            enc.write_var_uint(items.len() as u64);
            for raw in items {
                validate_json_str(raw, true)?;
                enc.write_var_string(raw);
            }
        }
        ItemContent::Binary(bytes) => enc.write_var_bytes(bytes),
        ItemContent::String(s) => enc.write_var_string(s),
        ItemContent::Embed(raw) => {
            validate_json_str(raw, false)?;
            enc.write_var_string(raw);
        }
        ItemContent::Format { key, value_json } => {
            validate_json_str(value_json, false)?;
            enc.write_var_string(key);
            enc.write_var_string(value_json);
        }
        ItemContent::Type(ty) => match ty {
            YjsTypeRef::Array => enc.write_var_uint(TYPE_REF_ARRAY),
            YjsTypeRef::Map => enc.write_var_uint(TYPE_REF_MAP),
            YjsTypeRef::Text => enc.write_var_uint(TYPE_REF_TEXT),
            YjsTypeRef::XmlElement(name) => {
                enc.write_var_uint(TYPE_REF_XML_ELEMENT);
                enc.write_var_string(name);
            }
            YjsTypeRef::XmlFragment => enc.write_var_uint(TYPE_REF_XML_FRAGMENT),
            YjsTypeRef::XmlHook(name) => {
                enc.write_var_uint(TYPE_REF_XML_HOOK);
                enc.write_var_string(name);
            }
            YjsTypeRef::XmlText => enc.write_var_uint(TYPE_REF_XML_TEXT),
        },
        ItemContent::Any(items) => {
            enc.write_var_uint(items.len() as u64);
            for v in items {
                write_any(enc, v, 0)?;
            }
        }
        ItemContent::Doc { guid, opts } => {
            enc.write_var_string(guid);
            write_any(enc, opts, 0)?;
        }
    }
    Ok(())
}

fn write_delete_set(enc: &mut Lib0Encoder, ds: &DeleteSet) -> Result<(), YjsV1Error> {
    let mut clients: Vec<&(u64, Vec<DeleteRange>)> =
        ds.clients.iter().filter(|(_, r)| !r.is_empty()).collect();
    clients.sort_by_key(|a| std::cmp::Reverse(a.0));
    enc.write_var_uint(clients.len() as u64);
    for (client, ranges) in clients {
        enc.write_var_uint(*client);
        enc.write_var_uint(ranges.len() as u64);
        for range in ranges {
            if range.len == 0 {
                return Err(YjsV1Error::ZeroLengthStruct);
            }
            let _ = range.clock.checked_add(range.len).ok_or(YjsV1Error::Overflow)?;
            enc.write_var_uint(range.clock);
            enc.write_var_uint(range.len);
        }
    }
    Ok(())
}
