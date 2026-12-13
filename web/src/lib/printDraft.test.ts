import { describe, expect, it } from "vitest";
import { parsePrintDraft, printDraftKey, restoreMailIt, type PrintDraft } from "./printDraft";

const ship = { name: "A", addressLine1: "1 Main St", addressLine2: "", city: "Austin", region: "TX", postalCode: "78701" };
const draft: PrintDraft = {
  v: 1,
  savedAt: "2026-12-12T10:00:00.000Z",
  mailIt: ["a", "b"],
  known: ["a", "b", "c"],
  packOn: true,
  qtyText: "20",
  backMessage: "Happy holidays",
  sendDate: "2026-12-14",
  arriveBy: "2026-12-20",
  orientation: "print-6x9-landscape",
  ship,
};

describe("print drafts (Save for later)", () => {
  it("keys per event or greeting", () => {
    expect(printDraftKey("event", "e1")).toBe("rv-print-draft:event:e1");
    expect(printDraftKey("greeting", "g1")).toBe("rv-print-draft:greeting:g1");
  });

  it("reads back what was saved", () => {
    expect(parsePrintDraft(JSON.stringify(draft), "2026-12-12")).toEqual(draft);
  });

  it("moves a past send date to today and drops a past arrive-by", () => {
    const d = parsePrintDraft(JSON.stringify(draft), "2026-12-21");
    expect(d?.sendDate).toBe("2026-12-21");
    expect(d?.arriveBy).toBe("");
  });

  it("ignores missing, broken or foreign values", () => {
    expect(parsePrintDraft(null, "2026-12-12")).toBeNull();
    expect(parsePrintDraft("{not json", "2026-12-12")).toBeNull();
    expect(parsePrintDraft(JSON.stringify({ ...draft, v: 2 }), "2026-12-12")).toBeNull();
    expect(parsePrintDraft(JSON.stringify({ ...draft, mailIt: [1] }), "2026-12-12")).toBeNull();
    expect(parsePrintDraft(JSON.stringify({ ...draft, orientation: "a4" }), "2026-12-12")).toBeNull();
    expect(parsePrintDraft(JSON.stringify({ ...draft, ship: { name: "A" } }), "2026-12-12")).toBeNull();
  });

  it("keeps saved choices, mails people added since, forgets people no longer mailable", () => {
    // a, b were "Mail it"; c was "Don't mail"; d is new; b lost its address.
    expect([...restoreMailIt(draft, ["a", "c", "d"], true)].sort()).toEqual(["a", "d"]);
    expect(restoreMailIt(draft, ["a", "c", "d"], false).size).toBe(0);
  });
});
