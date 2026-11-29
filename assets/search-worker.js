"use strict";
let indexPromise,
  terms,
  postings,
  excluded,
  metadata = [];
const cache = new Map();
const normalize = (s) =>
  s
    .toLocaleLowerCase("en-US")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "");
async function load() {
  if (!indexPromise)
    indexPromise = Promise.all(
      ["search-index.json", "user-search-exclusions.json"].map((f) =>
        fetch("../data/" + f).then((r) => {
          if (!r.ok) throw Error("Search index unavailable");
          return r.json();
        }),
      ),
    ).then(([s, e]) => {
      postings = s.terms;
      terms = Object.keys(postings);
      excluded = e;
    });
  return indexPromise;
}
onmessage = async ({ data }) => {
  if (data.metadata) {
    metadata = data.metadata.map(normalize);
    return;
  }
  const { id, q, scope = "global" } = data;
  try {
    await load();
    const normalized = normalize(q),
      key = scope + ":" + normalized;
    if (cache.has(key)) {
      postMessage({ id, indices: cache.get(key) });
      return;
    }
    let result = null;
    for (const word of [
      ...new Set(normalized.match(/[\p{L}\p{N}]+(?:[+#][+#]?)?/gu) || []),
    ]) {
      const ids = new Set();
      for (const term of terms)
        if (term.includes(word)) {
          const omit =
            scope === "content" ? new Set(excluded[term] || []) : null;
          for (const i of postings[term]) if (!omit?.has(i)) ids.add(i);
        }
      if (scope === "global")
        metadata.forEach((s, i) => {
          if (s.includes(word)) ids.add(i);
        });
      result =
        result === null ? ids : new Set([...result].filter((i) => ids.has(i)));
      if (!result.size) break;
    }
    const indices = result === null ? null : [...result];
    if (cache.size > 60) cache.delete(cache.keys().next().value);
    cache.set(key, indices);
    postMessage({ id, indices });
  } catch (e) {
    indexPromise = null;
    postMessage({ id, error: e.message });
  }
};
