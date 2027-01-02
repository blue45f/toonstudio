import { beforeEach, describe, expect, it, vi } from "vitest";
import type { commerceOrders } from "../../platform/database/schema/commerce.schema";
import { CommerceService } from "./commerce.service";
import { cancelSupporterTossPayment } from "../supporter-payment/supporter-toss.provider";

type Row = typeof commerceOrders.$inferSelect;
const fake = vi.hoisted(() => ({
  row: null as Row | null, inTransaction:false, failWrite:false, consumed:false,
  wait:Promise.resolve(), lockReads:0, writes:0, inOwnTransaction:()=>false,
}));
vi.mock("../../platform/database", async () => {
  const schema = await import("../../platform/database/schema/commerce.schema");
  const {AsyncLocalStorage}=await import("node:async_hooks");
  const context=new AsyncLocalStorage<boolean>();
  fake.inOwnTransaction=()=>context.getStore()===true;
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({
      for: async (mode: string) => {
        if (mode !== "update" || !fake.inTransaction) throw Error("missing locked transaction");
        fake.lockReads += 1; return fake.row ? [{ ...fake.row }] : [];
      },
    }) }) }) }),
    update: () => ({ set: (values: Partial<Row>) => ({ where: () => ({
      returning: async () => {
        if (!fake.inTransaction) throw Error("write outside transaction");
        if (fake.failWrite || !fake.row) return [];
        fake.writes += 1; fake.row = { ...fake.row, ...values }; return [{ ...fake.row }];
      },
    }) }) }),
  };
  return { ...schema, db: { ...tx, transaction: async (work: (client: typeof tx) => Promise<unknown>) => {
    const previous = fake.wait; let release: () => void = () => undefined;
    fake.wait = new Promise<void>((resolve) => { release=resolve; });
    await previous; fake.inTransaction=true;
    const snapshot = fake.row && {...fake.row};
    try { return await context.run(true,()=>work(tx)); } catch (error) { fake.row=snapshot; throw error; }
    finally { fake.inTransaction=false; release(); }
  } } };
});
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn() }));
vi.mock("./commerce-config", () => ({ getCommerceConfig: vi.fn(), setCommerceConfig: vi.fn() }));
vi.mock("../admin/admin-types", () => ({ logAuditAction: vi.fn() }));
vi.mock("../supporter-payment/supporter-toss.provider", () => ({
  cancelSupporterTossPayment: vi.fn(), confirmSupporterTossPayment: vi.fn(), querySupporterTossPayment: vi.fn(),
}));
vi.mock("./commerce-market-policy", () => ({ resolveMarketplaceAccessDecision: vi.fn(), resolveMarketplaceCommerceProduct: vi.fn() }));
vi.mock("./commerce-runtime", () => ({ resolveCommerceProviderRuntime: vi.fn(() => ({tossConfig:{serverReady:true}})) }));
const row: Row = {
  id:"row",orderId:"order",userId:"buyer",productType:"market-resource",productId:"seller/p",resourceId:"release",productName:"fixture",
  amount:100,balanceAmount:100,currency:"KRW",provider:"toss",providerMode:"test",providerStatus:"DONE",paymentKey:"synthetic-key",
  method:"",receiptUrl:"",termsVersion:"test",createIdempotencyKey:"create",confirmIdempotencyKey:"confirm",cancelIdempotencyKey:null,
  cancelReason:"",approvedAt:new Date(100),canceledAt:null,webhookVerifiedAt:null,createdAt:new Date(0),updatedAt:new Date(0),
};
function fixture() {
  const service = new CommerceService();
  Object.defineProperty(service, "requireOwnedOrder", {value:async()=>row});
  const consumed = vi.fn(async () => fake.consumed);
  Object.defineProperty(service,"hasConsumedOrderAfterPurchase",{value: consumed});
  Object.defineProperty(service,"applyVerifiedPayment",{value: async(snapshot:Row)=>snapshot});
  const call = Reflect.get(service, "executeOrderCancel") as (snapshot:Row,reason:string,buyerRequest?:boolean)=>Promise<Row>;
  return {service,consumed,execute:(snapshot:Row,reason:string,buyerRequest=false)=>call.call(service,snapshot,reason,buyerRequest)};
}
beforeEach(()=>{
  fake.row={...row}; fake.inTransaction=false; fake.failWrite=false; fake.consumed=false;
  fake.wait=Promise.resolve(); fake.lockReads=0; fake.writes=0;
  vi.mocked(cancelSupporterTossPayment).mockReset();
  vi.mocked(cancelSupporterTossPayment).mockImplementation(async(input)=>{
    expect(fake.inOwnTransaction()).toBe(false);
    expect(input.idempotencyKey).toBe(fake.row?.cancelIdempotencyKey);
    expect(input.reason).toBe(fake.row?.cancelReason);
    return {paymentKey:row.paymentKey!,orderId:row.orderId,status:"CANCELED",currency:"KRW",totalAmount:100,balanceAmount:0};
  });
});
describe("commerce cancellation durable intent (synthetic provider and row lock)",()=>{
  it("same-row concurrent requests forward one persisted key and first reason",async()=>{
    const {execute}=fixture();
    await Promise.all([execute(row,"first reason"),execute(row,"second reason")]);
    expect(fake.lockReads).toBe(2); expect(fake.writes).toBe(1);
    expect(fake.row?.cancelReason).toBe("first reason");
    const calls=vi.mocked(cancelSupporterTossPayment).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls.map(([input])=>[input.idempotencyKey,input.reason])).toEqual([
      [fake.row?.cancelIdempotencyKey,"first reason"],[fake.row?.cancelIdempotencyKey,"first reason"],
    ]);
  });
  it("provider failure keeps exact original intent for retry and no post-network overwrite", async()=>{
    const {execute}=fixture();
    vi.mocked(cancelSupporterTossPayment).mockRejectedValueOnce(Error("synthetic timeout"));
    await expect(execute(row,"first")).rejects.toThrow("synthetic timeout");
    const saved = fake.row?.cancelIdempotencyKey;
    await execute(row,"different retry");
    expect(fake.writes).toBe(1); expect(fake.row?.cancelIdempotencyKey).toBe(saved);
    expect(fake.row?.cancelReason).toBe("first");
  });
  it.each([
    ["missing",null], ["unbound",{...row,paymentKey:null}], ["changed-key",{...row,paymentKey:"different"}],
    ["pending",{...row,providerStatus:"READY"}],["zero-balance",{...row,balanceAmount:0}],["legacy",{...row,cancelIdempotencyKey:"legacy-key",cancelReason:""}],
  ] as const)("rejects %s row without provider call",async(_label,current)=>{
    fake.row=current as Row|null; const {execute}=fixture();
    await expect(execute(row,"reason")).rejects.toThrow();
    expect(cancelSupporterTossPayment).not.toHaveBeenCalled();
  });
  it("missing persisted intent update never calls provider",async()=>{
    fake.failWrite=true;
    await expect(fixture().execute(row,"reason")).rejects.toThrow();
    expect(cancelSupporterTossPayment).not.toHaveBeenCalled();
  });
  it("fresh canceled status returns without provider; buyer cannot cancel partial",async()=>{
    const {execute}=fixture();
    fake.row={...row,providerStatus:"CANCELED",balanceAmount:0};
    expect((await execute(row,"reason")).providerStatus).toBe("CANCELED");
    fake.row={...row,providerStatus:"PARTIAL_CANCELED",balanceAmount:30};
    await expect(execute(row,"reason",true)).rejects.toThrow();
    expect(cancelSupporterTossPayment).not.toHaveBeenCalled();
  });
  it("admin partial refund keeps the original persisted key and reason", async () => {
    fake.row = {...row,providerStatus:"PARTIAL_CANCELED",balanceAmount:30,cancelIdempotencyKey:"prior-key",cancelReason:"prior reason"};
    await fixture().execute(row,"new admin reason");
    expect(cancelSupporterTossPayment).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey:"prior-key",reason:"prior reason",
    }));
    expect(fake.writes).toBe(0);
  });
  it("buyer consumed status is rechecked under current order lock before intent/provider",async()=>{
    const {service,consumed}=fixture();
    consumed.mockImplementationOnce(async()=>false).mockImplementationOnce(async()=>{
      expect(fake.inOwnTransaction()).toBe(true); return true;
    });
    await expect(service.cancelBuyerOrder(row.userId,row.orderId,{reason:"reason"})).rejects.toMatchObject({
      response:{code:"commerce_order_already_consumed"},
    });
    expect(consumed).toHaveBeenCalledTimes(2);
    expect(fake.writes).toBe(0);expect(cancelSupporterTossPayment).not.toHaveBeenCalled();
  });
});
