import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React from "react";
const dom = new JSDOM();
global.window = dom.window;
global.document = window.document;
const { render, fireEvent } = await import("@testing-library/react");
await build({
  entryPoints: ["src/components/Matches.tsx"],
  bundle: true,
  packages: "external",
  format: "esm",
  outfile: ".matches.mjs",
});
const { default: Matches } = await import("./.matches.mjs");
const b = { offers: [] },
  r = { skills: [], picks: [], others: [] };
test("empty evidence", () => {
  const v = render(React.createElement(Matches, { b, r }));
  v.getByText(/No sufficiently/);
  v.unmount();
});
test("partial results and offer action", () => {
  const p = {
    id: "1",
    name: "Mira",
    evidence: { text: "Reviewed reports" },
    reasons: [],
    growth: [],
    gaps: [],
    skills: [],
    plan: {},
    balance: 2,
    net: 8,
  };
  let recipient;
  const v = render(
    React.createElement(Matches, {
      b,
      r: { ...r, picks: [p] },
      offer: (d) => (recipient = d),
    }),
  );
  fireEvent.click(v.getByText("Offer story"));
  assert.equal(recipient, p);
  v.unmount();
});
