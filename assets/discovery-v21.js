/* Pure V2.1 exploration helpers; all date windows are calendar-based. */
import { anniversary, score, meaningful, normalize } from "./core.js";
export function weekMemories(rows, date, limit = 6) {
  const today = new Date(date + "T12:00:00Z"),
    monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  const dates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10);
    }),
    seen = new Set(),
    matches = [];
  for (const d of dates)
    for (const back of [1, 2, 3]) {
      const target = anniversary(d, back);
      if (target)
        for (const r of rows)
          if (
            r.date === target &&
            r.date.slice(5) !== date.slice(5) &&
            !seen.has(r.id)
          ) {
            seen.add(r.id);
            matches.push({ ...r, yearsBack: back });
          }
    }
  const strong = matches.filter(meaningful),
    pool = strong.length >= 3 ? strong : matches;
  return pool.sort((a, b) => score(b) - score(a)).slice(0, limit);
}
export function revisitThreads(rows, reference, limit = 6) {
  const cutoff = new Date(reference + "T12:00:00Z");
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 6);
  return rows
    .filter((r) => r.date < cutoff.toISOString().slice(0, 10) && meaningful(r))
    .sort(
      (a, b) =>
        score(b) +
        Math.min(90, b.conversation_span_days || 0) -
        (score(a) + Math.min(90, a.conversation_span_days || 0)),
    )
    .slice(0, limit);
}
export function categoryRows(rows, { q = "", year = "", sort = "newest" }) {
  const terms = normalize(q).split(/\s+/).filter(Boolean);
  const filtered = rows.filter(
    (r) =>
      (!year || r.year === +year) &&
      terms.every((t) =>
        normalize(
          [r.title, r.secondary_category, ...r.tags, ...r.keywords].join(" "),
        ).includes(t),
      ),
  );
  filtered.sort((a, b) =>
    sort === "messages"
      ? b.message_count - a.message_count
      : sort === "words"
        ? b.word_count - a.word_count
        : sort === "oldest"
          ? Date.parse(a.create_date) - Date.parse(b.create_date)
          : Date.parse(b.create_date) - Date.parse(a.create_date),
  );
  return filtered;
}
