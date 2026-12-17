import { beforeEach, describe, expect, it, vi } from "vitest"
const store = new Map<string, { key: string; data: unknown; savedAt: number }>()
vi.mock("./offlineDb", () => ({
  saveCache: vi.fn(async (key: string, data: unknown) => { const savedAt = Date.now(); store.set(key, { key, data, savedAt }); return savedAt }),
  loadCache: vi.fn(async (key: string) => store.get(key) ?? null),
  clearCache: vi.fn(async (key: string) => { store.delete(key) }),
}))
const insertMock = vi.fn()
const getSessionMock = vi.fn()
vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: () => getSessionMock() }, from: () => ({ insert: (p: unknown) => insertMock(p) }) },
}))
import { enqueueOutbox, flushOutbox, getOutbox, isPrimaryKeyDuplicate, type OutboxMessageItem } from "./outbox"
import { clearSections } from "./userCache"
import { reportNetworkSuccess } from "./useOnline"
function makeMsg(id: string, userId = "u1"): OutboxMessageItem {
  return { id, type: "new_message", senderId: userId, recipientId: "teacher-1", parentId: null, subject: "test", body: "hello", createdAt: new Date().toISOString(), status: "pending" }
}
describe("outbox.ts", () => {
  beforeEach(() => {
    store.clear(); insertMock.mockReset(); getSessionMock.mockReset(); reportNetworkSuccess()
    vi.stubGlobal("navigator", { onLine: true })
    vi.stubGlobal("window", { dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } })
  })
  it("(أ) 23505 على المفتاح الأساسي = نجاح، وعلى قيد فريد آخر = فشل دائم", async () => {
    expect(isPrimaryKeyDuplicate({ code: "23505", message: "violates unique constraint messages_pkey" })).toBe(true)
    expect(isPrimaryKeyDuplicate({ code: "23505", details: "Key (id)=(abc) already exists." })).toBe(true)
    expect(isPrimaryKeyDuplicate({ code: "23505", message: "violates unique constraint other_unique_idx" })).toBe(false)
    await enqueueOutbox("u1", makeMsg("m-pk")); await enqueueOutbox("u1", makeMsg("m-other"))
    insertMock.mockResolvedValueOnce({ error: { code: "23505", message: "violates unique constraint messages_pkey" } })
      .mockResolvedValueOnce({ error: { code: "23505", message: "violates unique constraint other_unique_idx" } })
    expect(await flushOutbox("u1")).toBe(1)
    const rem = await getOutbox("u1")
    expect(rem).toHaveLength(1); expect(rem[0].id).toBe("m-other"); expect(rem[0].status).toBe("failed")
  })
  it("(ب) خطأ الشبكة يوقف التفريغ ويُبقي العناصر معلّقة", async () => {
    await enqueueOutbox("u1", makeMsg("m1")); await enqueueOutbox("u1", makeMsg("m2"))
    insertMock.mockResolvedValueOnce({ error: { message: "TypeError: Failed to fetch" } })
    expect(await flushOutbox("u1")).toBe(0); expect(insertMock).toHaveBeenCalledTimes(1)
    const rem = await getOutbox("u1"); expect(rem).toHaveLength(2); expect(rem.every((x) => x.status === "pending")).toBe(true)
  })
  it("(ج) الخطأ الدائم يعلّم العنصر فشل ولا يعيد المحاولة تلقائيًا", async () => {
    await enqueueOutbox("u1", makeMsg("m-rls"))
    insertMock.mockResolvedValueOnce({ error: { code: "42501", message: "new row violates row-level security policy" } })
    expect(await flushOutbox("u1")).toBe(0)
    const rem1 = await getOutbox("u1"); expect(rem1[0].status).toBe("failed")
    expect(await flushOutbox("u1")).toBe(0); expect(insertMock).toHaveBeenCalledTimes(1)
  })
  it("(د) تفريغان متزامنان لا يرسلان العنصر مرتين", async () => {
    await enqueueOutbox("u1", makeMsg("m-once"))
    insertMock.mockImplementation(() => new Promise((r) => setTimeout(() => r({ error: null }), 25)))
    const [r1, r2] = await Promise.all([flushOutbox("u1"), flushOutbox("u1")])
    expect(r1 + r2).toBe(1); expect(insertMock).toHaveBeenCalledTimes(1); expect(await getOutbox("u1")).toHaveLength(0)
  })
  it("(هـ) مفاتيح مستخدمين مختلفين منفصلة ويمسحها الخروج", async () => {
    await enqueueOutbox("u1", makeMsg("m-u1", "u1")); await enqueueOutbox("u2", makeMsg("m-u2", "u2"))
    expect((await getOutbox("u1")).map((x) => x.id)).toEqual(["m-u1"])
    expect((await getOutbox("u2")).map((x) => x.id)).toEqual(["m-u2"])
    clearSections("u1")
    expect(await getOutbox("u1")).toHaveLength(0)
    expect((await getOutbox("u2")).map((x) => x.id)).toEqual(["m-u2"])
  })
})