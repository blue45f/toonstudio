import type { Studio3DObjectInstance } from "./multi-object-layout";
import { studioRoomTabletopPose, type StudioRoomTabletopLink } from "./studio-room-object-spacing";

type PresetContact = {
  readonly tableId: string;
  readonly tablePosition: Studio3DObjectInstance["position"];
  readonly propPosition: Studio3DObjectInstance["position"];
};

function inPlace(item: Studio3DObjectInstance, original: Studio3DObjectInstance["position"]) {
  return original.every((value, axis) => item.position[axis] === value);
}

/** 세트의 접촉 높이를 기억하고, 연결한 상판은 소품의 상대 위치와 방향도 함께 관리한다. */
export class StudioRoomTabletopContacts {
  private readonly contacts = new Map<string, PresetContact | StudioRoomTabletopLink>();

  constructor(private readonly items: Map<string, Studio3DObjectInstance>) {}

  clear() {
    this.contacts.clear();
  }

  remember(table: Studio3DObjectInstance, prop: Studio3DObjectInstance) {
    this.contacts.set(prop.id, { tableId: table.id, tablePosition: table.position, propPosition: prop.position });
  }

  supportFor(id: string) {
    const contact = this.contacts.get(id);
    if (!contact) return;
    const table = this.items.get(contact.tableId), prop = this.items.get(id);
    if (!table || !prop) return;
    if ("offset" in contact) return { table, prop, yaw: contact.yaw };
    if (inPlace(table, contact.tablePosition) && inPlace(prop, contact.propPosition)) {
      return { table, prop, yaw: prop.rotation[1] - table.rotation[1] };
    }
  }

  attach(id: string, link: StudioRoomTabletopLink) {
    this.linkTabletop(link.tableId);
    this.contacts.set(id, link);
  }

  linkTabletop(tableId: string) {
    // 이미 떼어 놓은 물건은 좌표를 되돌려도 다시 붙이지 않는다.
    for (const [propId, contact] of this.contacts) {
      if (contact.tableId !== tableId || "offset" in contact) continue;
      const support = this.supportFor(propId);
      if (!support) {
        this.contacts.delete(propId);
        continue;
      }
      // 먼저 돌려 둔 받침을 기준으로 현재 위치를 역회전한다. 연결 순간의 원본 자세는 그대로 둔다.
      const { table, prop, yaw } = support;
      const x = prop.position[0] - table.position[0], z = prop.position[2] - table.position[2];
      const c = Math.cos(table.rotation[1]), s = Math.sin(table.rotation[1]);
      this.contacts.set(propId, {
        tableId: table.id, yaw, offset: [x * c - z * s, prop.position[1] - table.position[1], x * s + z * c],
      });
    }
  }

  hasLinkedProps(tableId: string) {
    for (const contact of this.contacts.values()) {
      if (contact.tableId === tableId && "offset" in contact) return true;
    }
    return false;
  }

  release(tableId: string) {
    for (const [id, contact] of this.contacts) {
      if (contact.tableId === tableId) this.contacts.delete(id);
    }
  }

  remove(id: string) {
    this.contacts.delete(id);
    this.release(id);
  }

  move(updated: Studio3DObjectInstance) {
    // 소품이 조절 범위를 벗어나면 받침만 움직이거나 일부만 따라가지 않도록 모두 보류한다.
    const following: Studio3DObjectInstance[] = [];
    for (const [id, contact] of this.contacts) {
      if (contact.tableId !== updated.id || !("offset" in contact)) continue;
      const prop = this.items.get(id);
      const pose = studioRoomTabletopPose(updated, contact);
      if (!prop || !pose) return null;
      following.push({ ...prop, ...pose });
    }
    const own = this.contacts.get(updated.id);
    if (own && "offset" in own) {
      const support = this.supportFor(updated.id);
      // 제자리에서 돌린 소품은 받침과의 각도만 바꾸고, 직접 옮긴 소품은 분리한다.
      if (support && inPlace(updated, support.prop.position) && updated.rotation[1] !== support.prop.rotation[1]) {
        this.contacts.set(updated.id, { ...own, yaw: updated.rotation[1] - support.table.rotation[1] });
      } else {
        this.contacts.delete(updated.id);
      }
    }
    this.items.set(updated.id, updated);
    for (const prop of following) this.items.set(prop.id, prop);
    return updated;
  }
}
