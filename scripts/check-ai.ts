// Unit check for the AI reviewer mapping (no network): validation, source mapping, answer-key stripping.
// Usage: node scripts/check-ai.ts
import assert from "node:assert/strict";
import { toAiPages, toDrafts } from "../lib/reviewer/ai.ts";
import { publicBody } from "../lib/reviewer/build.ts";
import { draftItems } from "../lib/reviewer/generate.ts";

const pages = toAiPages(
  [
    { id: "b1", assetId: "a", sourceKind: "PAGE", sourceIndex: 1, text: "Public goods" },
    { id: "b2", assetId: "a", sourceKind: "PAGE", sourceIndex: 1, text: "Non-excludable" },
    { id: "b3", assetId: "a", sourceKind: "PAGE", sourceIndex: 2, text: "Free-rider" },
  ],
  new Map([["a", "L3.pdf"]]),
);
assert.deepEqual(pages.map((p) => [p.ref, p.blockIds]), [["S1", ["b1", "b2"]], ["S2", ["b3"]]], "blocks grouped per page");

const q = (over: object) => ({ type: "MULTIPLE_CHOICE", prompt: "Which is non-rival?", choices: ["Defense", "Food", "Cars", "Shoes"], correctChoice: 0, trueOrFalse: false, acceptedAnswers: [], explanation: "Defense is shared.", sourceRef: "S1", ...over });
const [d] = toDrafts(
  [{
    title: "Public Goods",
    sourceRefs: ["S1", "S9"],
    summary: "Goods nobody can be excluded from.",
    keyPoints: ["Non-excludable", "  "],
    definitions: [{ term: "Public good", definition: "Non-rival and non-excludable", sourceRef: "S1" }],
    formulas: [{ formula: "Σ MBᵢ = MC", meaning: "Samuelson condition" }],
    examples: ["Street lighting"],
    flashcards: [{ front: "Free-rider", back: "Benefits without paying", sourceRef: "S2" }],
    questions: [
      q({}),
      q({ correctChoice: 7 }), // out of range -> dropped
      q({ choices: ["A", "A", "B", "C"] }), // duplicate options -> dropped
      q({ type: "TRUE_FALSE", prompt: "Food is a public good.", choices: [], correctChoice: -1, trueOrFalse: false }),
      q({ type: "SHORT_RECALL", prompt: "Name the problem of non-payers.", choices: [], correctChoice: -1, acceptedAnswers: ["Free-rider problem", "free riding"], sourceRef: "S2" }),
      q({ type: "SHORT_RECALL", prompt: "Empty answers", choices: [], acceptedAnswers: [] }), // dropped
    ],
  }] as never,
  pages,
);
assert.ok(d);
assert.deepEqual(d.sourceBlockIds.sort(), ["b1", "b2", "b3"], "unknown ref S9 ignored; item refs included");
assert.deepEqual(d.body.bullets, ["Non-excludable"]);
assert.deepEqual(d.body.formulas[0], { left: "Σ MBᵢ", right: "MC", meaning: "Samuelson condition" });
const types = d.body.items!.map((i) => i.type);
assert.deepEqual(types, ["FLASHCARD", "MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_RECALL"], "invalid questions dropped");
assert.equal(d.body.items!.find((i) => i.type === "SHORT_RECALL")!.sourceBlockId, "b3");
assert.equal(draftItems(d.body, []).length, 4, "AI items used as-is");
const reshuffled = draftItems(d.body, [], 12345).find((i) => i.type === "MULTIPLE_CHOICE")!;
assert.equal(reshuffled.choices![(reshuffled.answer as { index: number }).index], "Defense", "reshuffle keeps the right answer");
assert.equal("items" in publicBody(d.body), false, "answer keys never sent to the browser");
console.log("ai mapping: OK");
