/* Pure calendar/search/data helpers. V1 data and counting rules stay authoritative. */
export const normalize = (s) =>
  String(s ?? "")
    .toLocaleLowerCase("en-US")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "");
export const tokens = (s) =>
  normalize(s).match(/[\p{L}\p{N}]+(?:[+#][+#]?)?/gu) || [];
export const total = (rows, key) => rows.reduce((n, r) => n + (r[key] || 0), 0);
export const shortCategory = (s) => (s || "Miscellaneous").split(" / ")[0];
export function berlinToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(now)
    .reduce((o, p) => {
      o[p.type] = p.value;
      return o;
    }, {});
}
export function todayISO() {
  const p = berlinToday();
  return `${p.year}-${p.month}-${p.day}`;
}
export function anniversary(date, yearsBack) {
  const [y, m, d] = date.split("-").map(Number),
    target = y - yearsBack,
    t = new Date(Date.UTC(target, m - 1, d));
  return t.getUTCFullYear() === target &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
    ? `${target}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;
}
export function score(r) {
  return (
    r.user_message_count * 3 +
    r.message_count +
    r.word_count / 250 +
    (r.category !== "Miscellaneous" ? 10 : 0) +
    (r.title.length > 8 ? 10 : 0)
  );
}
export function meaningful(r) {
  return (
    r.user_message_count >= 2 &&
    r.message_count >= 6 &&
    r.word_count >= 150 &&
    !/^(new chat|test|untitled|merhaba|hello|selam)$/i.test(r.title.trim())
  );
}
export function monthsAgo(date, n) {
  const [y, m, d] = date.split("-").map(Number),
    first = new Date(Date.UTC(y, m - 1 - n, 1)),
    last = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
export function memories(rows, date) {
  return [1, 2, 3].map((back) => {
    const target = anniversary(date, back);
    const exact = target
      ? rows
          .filter((r) => r.date === target)
          .sort((a, b) => score(b) - score(a))
      : [];
    let nearby = [];
    if (target && !exact.length) {
      const time = Date.parse(target);
      nearby = rows
        .filter(
          (r) =>
            r.date !== target &&
            Math.abs(Date.parse(r.date) - time) <= 3 * 864e5,
        )
        .sort((a, b) => score(b) - score(a));
    }
    return { back, target, exact, nearby };
  });
}
export function topicStats(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.category)) groups.set(r.category, []);
    groups.get(r.category).push(r);
  }
  return [...groups]
    .map(([category, rs]) => {
      const dates = rs.map((r) => r.date).sort(),
        months = new Set(dates.map((d) => d.slice(0, 7)));
      return {
        category,
        rows: rs,
        count: rs.length,
        messages: total(rs, "message_count"),
        words: total(rs, "word_count"),
        months: months.size,
        first: dates[0],
        latest: dates.at(-1),
        years: [...new Set(rs.map((r) => r.year))].sort(),
      };
    })
    .sort(
      (a, b) =>
        b.count +
        b.messages / 50 +
        b.words / 15000 +
        b.months * 3 -
        (a.count + a.messages / 50 + a.words / 15000 + a.months * 3),
    );
}
export function eras(rows) {
  // Monthly blocks, minimum three months. Merge adjacent blocks sharing a dominant topic.
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort(),
    blocks = [];
  for (let i = 0; i < months.length; i += 3) {
    let dates = months.slice(i, i + 3);
    if (dates.length < 3 && blocks.length) {
      blocks.at(-1).months.push(...dates);
      continue;
    }
    blocks.push({ months: dates });
  }
  const fill = (b) => {
    b.rows = rows.filter((r) => b.months.includes(r.date.slice(0, 7)));
    b.top = topicStats(b.rows)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2);
    return b;
  };
  blocks.forEach(fill);
  const merged = [];
  for (const b of blocks) {
    const last = merged.at(-1);
    if (last && last.top[0]?.category === b.top[0]?.category) {
      last.months.push(...b.months);
      fill(last);
    } else merged.push(b);
  }
  return merged.map((b) => ({
    ...b,
    name: b.top.map((t) => shortCategory(t.category)).join(" & ") + " Era",
    first: b.rows.map((r) => r.date).sort()[0],
    latest: b.rows
      .map((r) => r.date)
      .sort()
      .at(-1),
  }));
}
