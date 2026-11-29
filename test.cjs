const { test } = require("node:test");
const assert = require("node:assert/strict");
const { search } = require("./archive.js");

test("matches title and text without regard to case", () => {
  assert.equal(search("LIBRARY")[0].title, "Plan a library display");
  assert.equal(search("  large sample  ")[0].title, "Draft a workshop checklist");
});

test("handles empty and unknown queries", () => {
  assert.equal(search("").length, 2);
  assert.equal(search("unrelated").length, 0);
});

test("browser entry point renders results and reacts to input", () => {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const input = { value: "", addEventListener(event, callback) { this[event] = callback; } };
  const results = { replaceChildren(...items) { this.items = items; } };
  const count = {};
  const nodes = { "#query": input, "#results": results, "#count": count };
  const document = {
    querySelector(selector) { return nodes[selector]; },
    createElement(tag) {
      return { tag, items: [], append(node) { this.items.push(node); } };
    },
  };
  runInNewContext(readFileSync(require.resolve("./archive.js"), "utf8"), { document });
  assert.equal(count.textContent, "2 conversations");
  input.value = "paper-folding";
  input.input();
  assert.equal(count.textContent, "1 conversation");
  assert.equal(results.items[0].items[0].textContent, "Draft a workshop checklist");
  input.value = "<img src=x>";
  input.input();
  assert.equal(count.textContent, "0 conversations");
});
