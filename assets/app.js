import { networkSVG } from "./exploration-v21.js";
import { weekMemories, revisitThreads } from "./discovery-v21.js";
import {
  normalize,
  tokens,
  total,
  shortCategory,
  todayISO,
  anniversary,
  score,
  meaningful,
  monthsAgo,
  memories,
  topicStats,
  eras,
} from "./core.js";
const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const fmt = (n) =>
    Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 1 }),
  compact = (n) =>
    n >= 1e6
      ? (n / 1e6).toFixed(2) + "M"
      : n >= 1e3
        ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + "k"
        : fmt(n);
const dateLabel = (
  d,
  opts = { day: "numeric", month: "short", year: "numeric" },
) =>
  d
    ? new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", {
        ...opts,
        timeZone: "UTC",
      })
    : "—";
const monthLabel = (m) =>
  dateLabel(m + "-01", { month: "long", year: "numeric" });
let V21,
  Trends,
  Network = null,
  networkPromise,
  mapFocus = "",
  mapExpanded = 0,
  mapLimit = 10,
  categoryPage = 0,
  categoryRevision = 0;
const categoryFilter = { q: "", year: "", sort: "newest" };
let R,
  A,
  D,
  byid,
  topics,
  eraData,
  years,
  view = "home",
  today = todayISO(),
  memoryDate = today,
  memoryBack = 1,
  memoryPos = 0,
  randomId,
  forgottenId,
  heatYear,
  heatMetric = "conversations",
  timelineYear,
  topicChoice = "",
  compareA = 2023,
  compareB = 2026,
  insightYear = "",
  monthlyMetric = "conversations",
  longMetric = "message_count",
  topicMetric = "share",
  evolutionPeriod = "month",
  worker,
  workerId = 0,
  searchRevision = 0,
  mentionRevision = 0,
  searchFallback;
const pending = new Map(),
  seenRandom = new Set(),
  seenForgotten = new Set();
const filters = {
  q: "",
  scope: "global",
  year: "",
  month: "",
  category: "",
  secondary: "",
  from: "",
  to: "",
  archived: "",
  attachments: "",
  minMessages: "",
  maxMessages: "",
  minWords: "",
  maxWords: "",
};
let page = 0,
  pageSize = 25,
  sort = "create_date",
  direction = -1,
  resultRows = [],
  matchedIndices = null,
  displayMode = "table",
  focusedDay = null;
const option = (value, label, selected) =>
  `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(label)}</option>`;
const selectYears = (selected, all = false) =>
  `${all ? option("", "All years", selected) : ""}${years.map((y) => option(y, y, selected)).join("")}`;
const link = () => "";
const metrics = (r) =>
  `<div class="metrics"><span>${fmt(r.message_count)} messages</span><span>${fmt(r.word_count)} words</span>${r.archived ? "<span>Archived</span>" : ""}${r.attachments ? '<span title="File/media references; some original attachments could not be recovered">⌑ Attachments</span>' : ""}</div>`;
const snippet = (r) =>
  D.snippets[r.id]
    ? `<p class="snippet private-text">“${esc(D.snippets[r.id])}”</p>`
    : '<p class="small muted">This conversation starts with media or has no textual preview.</p>';
function card(r, { reason = "", className = "" } = {}) {
  return `<article class="panel conversation-card ${className}"><div class="card-category">${categoryLink(r.category)} <span class="muted">/ ${dateLabel(r.date)}</span></div><h3 class="private-title"><button class="title-button" data-detail="${r.id}">${esc(r.title)}</button></h3>${reason ? `<p class="match-reason">${esc(reason)}</p>` : ""}${snippet(r)}${metrics(r)}<div class="actions">${link(r)}<button class="text-btn" data-detail="${r.id}">Details</button></div></article>`;
}
function mini(r) {
  return `<div class="mini-memory"><div class="date-mark">${dateLabel(r.date, { month: "short", day: "numeric" })}</div><div style="min-width:0;flex:1"><h3 class="private-title"><button class="title-button" data-detail="${r.id}">${esc(r.title)}</button></h3><div class="small muted">${categoryLink(r.category)}</div>${metrics(r)}</div></div>`;
}
function intro(title, copy) {
  return `<div class="page-intro"><span class="eyebrow green">YOUR LIFE IN CONVERSATIONS</span><h1>${title}</h1><p>${copy}</p></div>`;
}
function section(title, copy = "", action = "") {
  return `<div class="section-head"><div><h2>${title}</h2>${copy ? `<p>${copy}</p>` : ""}</div>${action}</div>`;
}
function notify(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  setTimeout(() => ($("toast").hidden = true), 4000);
}
function randomPick(kind = "random") {
  const cutoff = monthsAgo(today, kind === "random" ? 6 : 10),
    seen = kind === "random" ? seenRandom : seenForgotten;
  let pool = R.filter((r) => r.date < cutoff && meaningful(r));
  if (!pool.length) pool = R.filter(meaningful);
  let available = pool.filter((r) => !seen.has(r.id));
  if (!available.length) {
    seen.clear();
    available = pool;
  }
  if (!available.length) return null;
  // Weighted choice within meaningful old chats, capped so long chats cannot dominate every draw.
  const weights = available.map((r) =>
      Math.min(4, 1 + Math.log1p(score(r)) / 3),
    ),
    sum = weights.reduce((a, b) => a + b, 0);
  let draw = Math.random() * sum,
    i = 0;
  while (i < weights.length - 1 && (draw -= weights[i]) > 0) i++;
  const r = available[i];
  seen.add(r.id);
  return r.id;
}
function renderMemory() {
  const sets = memories(R, memoryDate),
    s = sets.find((x) => x.back === memoryBack),
    list = s.exact.length ? s.exact : s.nearby,
    r = list[memoryPos % Math.max(1, list.length)],
    nearby = !s.exact.length;
  return `<div class="memory-top"><span class="eyebrow green">ON THIS DAY</span><input class="date-input" type="date" id="memory-date" value="${memoryDate}" aria-label="Memory calendar date"></div><div class="memory-calendar"><span>${dateLabel(memoryDate, { day: "numeric" })}</span><h2>${dateLabel(memoryDate, { month: "long" })}</h2></div><div class="memory-year-tabs">${sets.map((x) => `<button data-memory-back="${x.back}" class="${x.back === memoryBack ? "selected-toggle" : ""}">${x.back} year${x.back > 1 ? "s" : ""} ago ${x.exact.length ? `<span class="count-pill">${x.exact.length}</span>` : ""}</button>`).join("")}</div>${!s.target ? '<p class="empty">There was no February 29 in that year. Only exact leap-day anniversaries count.</p>' : nearby ? `<p class="small muted">No conversations exactly ${s.back === 1 ? "one" : s.back} year${s.back > 1 ? "s" : ""} ago today.</p>` : ""}${r ? `${nearby ? `<div class="nearby-label">Nearby memory · ${dateLabel(r.date)} · within 3 days</div>` : `<span class="tag accent">${s.exact.length} conversation${s.exact.length !== 1 ? "s" : ""} on ${dateLabel(s.target)}</span>`}<div class="memory-title private-title"><button class="title-button" data-detail="${r.id}">${esc(r.title)}</button></div><div class="card-category">${categoryLink(r.category)}</div>${snippet(r)}${metrics(r)}<div class="actions">${link(r)}<button class="text-btn" data-detail="${r.id}">Take a closer look</button></div>` : '<p class="empty">No nearby memories either. Try another date or let the archive surprise you.</p>'}<div class="memory-navigation"><button data-action="memory-prev" ${list.length < 2 ? "disabled" : ""} aria-label="Previous memory">← Previous memory</button><button data-action="memory-next" ${list.length < 2 ? "disabled" : ""} aria-label="Next memory">Next memory →</button><span class="count">${list.length ? `${(memoryPos % list.length) + 1} / ${list.length}` : ""}</span></div><div class="actions"><button class="text-btn small" data-day="${s.target || ""}" ${!s.target ? "disabled" : ""}>Show all from this date ↗</button><button class="text-btn small" data-action="memory-surprise">Surprise me ✧</button></div>`;
}
function renderRandom() {
  const r = byid.get(randomId);
  return `<span class="eyebrow amber">RANDOM MEMORY</span><div class="random-mark">✧</div><h3>Show me something<br>I forgot.</h3>${r ? `<div class="memory-date">From ${monthLabel(r.date.slice(0, 7))}</div><div class="memory-title private-title"><button class="title-button" data-detail="${r.id}">${esc(r.title)}</button></div><div class="card-category">${categoryLink(r.category)}</div>${snippet(r)}${metrics(r)}<div class="actions">${link(r)}<button class="quiet small" data-action="random-next">Another memory ↻</button></div><details><summary>Why this memory?</summary><p class="small muted">${fmt(r.user_message_count)} user messages and ${fmt(r.word_count)} words, with a meaningful title. Older conversations receive priority; choices do not repeat until the pool is exhausted.</p></details>` : '<p class="empty">No older conversations fit the memory criteria yet.</p>'}`;
}
function obsessionCard(t) {
  return `<button class="obsession" data-topic="${esc(t.category)}"><span class="eyebrow">${t.months} ACTIVE MONTHS <span style="float:right">↗</span></span><h3>${esc(shortCategory(t.category))}</h3><span class="number">${fmt(t.count)}</span> <span class="small muted">conversations</span><div class="mini-stats"><span>${compact(t.messages)} messages</span><span>${compact(t.words)} words</span></div><div class="small muted" style="margin-top:9px">${dateLabel(t.first)} → ${dateLabel(t.latest)}</div><div class="topic-line"><i style="width:${Math.min(100, (t.months / Math.max(...topics.map((x) => x.months))) * 100)}%"></i></div></button>`;
}
function comparison() {
  const side = (year, cls) => {
    const rs = R.filter((r) => r.year === +year),
      ts = topicStats(rs)
        .sort((a, b) => b.count - a.count)
        .slice(0, 4),
      activity = Object.keys(A.daily_activity).filter((d) =>
        d.startsWith(String(year)),
      ).length;
    return `<div class="compare-side ${cls}"><div class="label">${cls === "now" ? "NOW" : "THEN"}</div><h3>${year}</h3><div class="compare-stats"><span><strong>${fmt(rs.length)}</strong>conversations</span><span><strong>${compact(total(rs, "message_count"))}</strong>messages</span><span><strong>${compact(total(rs, "word_count"))}</strong>words</span></div><div class="small muted">${activity} active days · ${fmt(total(rs, "message_count") / Math.max(1, rs.length))} messages / chat · ${compact(total(rs, "word_count") / Math.max(1, rs.length))} words / chat</div>${ts.map((t) => `<div class="share-row"><button class="text-btn" data-topic="${esc(t.category)}">${esc(shortCategory(t.category))}</button><span>${fmt((t.count / rs.length) * 100)}%</span></div><div class="share-track"><i style="width:${(t.count / rs.length) * 100}%"></i></div>`).join("")}</div>`;
  };
  return `${section("Then vs Now", "See what changed.", `<div class="comparison-head"><select id="compare-a" aria-label="Then year">${selectYears(compareA)}</select><span class="muted small">vs</span><select id="compare-b" aria-label="Now year">${selectYears(compareB)}</select></div>`)}<div class="grid equal">${side(compareA, "then")}${side(compareB, "now")}</div><p class="chart-note">Conversation sizes and topics use creation-year cohorts; active days reflect actual message activity.</p>`;
}
function spark(entries, key = "conversations", attr = "month") {
  const max = Math.max(...entries.map(([, v]) => v[key] || 0), 1);
  return `<div class="spark">${entries.map(([d, v]) => `<button data-${attr}="${d}" style="height:${Math.max(3, ((v[key] || 0) / max) * 100)}%" title="${esc(d)} · ${fmt(v[key])} ${key}" aria-label="${esc(d)}: ${fmt(v[key])} ${key}"></button>`).join("")}</div>`;
}
function home() {
  const age = +today.slice(0, 4) - +A.summary.first_conversation.slice(0, 4),
    revisit = revisitThreads(R, Trends.reference_date, 2),
    forgotten = R.filter((r) => r.date < monthsAgo(today, 10) && meaningful(r))
      .sort((a, b) => score(b) - score(a))
      .slice(3, 5);
  return `<div class="hero editorial-hero"><div><span class="eyebrow green">GPT ARCHIVE</span><h1>Your life in conversations.</h1><p>${age} years of questions, ideas, and paths you took.<br>Where would you like to go back?</p><form id="hero-search" class="hero-search"><span>⌕</span><input id="home-query" autocomplete="off" placeholder="Search your ChatGPT history…" aria-label="Search your ChatGPT history"><button class="primary">Search ↗</button></form><div class="stats-line"><span><strong>${fmt(R.length)}</strong> conversations</span><span><strong>${fmt(A.summary.total_messages)}</strong> messages</span><span><strong>${compact(A.summary.total_words)}</strong> words</span><span><strong>${fmt(A.summary.active_days)}</strong> active days</span></div><div class="period">${dateLabel(A.summary.first_conversation)} — ${dateLabel(A.summary.latest_conversation)}</div></div><div class="memory-trace" aria-hidden="true"><svg viewBox="0 0 300 220"><path d="M40 160 L95 70 L180 105 L250 40 M95 70L205 190L250 40 M40 160L180 105L205 190"/><circle cx="40" cy="160" r="7"/><circle cx="95" cy="70" r="11"/><circle cx="180" cy="105" r="6"/><circle cx="250" cy="40" r="9"/><circle cx="205" cy="190" r="5"/></svg><span>A thousand threads.<br>A few worth following.</span></div></div>
 <section class="panel memory-panel memory-hero" id="memory-panel">${renderMemory()}</section>
 <section class="section editorial-section">${section("This week in your past", "A few memories from the same calendar week, in earlier years.", `<a class="text-btn small" href="#discover">Follow a memory ↗</a>`)}${weeklySection(3)}</section>
 <section class="section panel random-panel random-editorial" id="random-panel">${renderRandom()}</section>
 <section class="section chapter-section">${section("From another chapter of your life", "Topics that have been quiet. Threads worth another look.")}<div class="chapter-layout"><div><span class="eyebrow violet">DORMANT INTERESTS</span>${dormantRows(2)}</div><div><span class="eyebrow sky">THREADS WORTH REVISITING</span>${revisit.map((r) => editorialConversation(r, "Worth another look?")).join("")}</div></div><p class="chart-note">Topic activity is measured against ${dateLabel(Trends.reference_date)}, the archive’s latest recorded date.</p></section>
 <section class="section">${section("Your obsessions", "The threads you kept returning to.", `<a class="text-btn small" href="#topics">See how they connect ↗</a>`)}<div class="topic-ribbon">${topics
   .filter((t) => t.category !== "Miscellaneous")
   .slice(0, 4)
   .map((t) => topicRow(t, "Active across " + t.months + " months"))
   .join("")}</div></section>
 <section class="section panel" id="comparison">${comparison()}</section>
 <section class="section">${section("Forgotten conversations", "A rediscovery, if you’re curious.")}<div class="editorial-list">${forgotten.map((r) => editorialConversation(r)).join("")}</div></section>
 <section class="section">${section("Recent conversations", "The latest pages of your archive.", `<a class="text-btn small" href="#explorer">Complete archive ↗</a>`)}<div class="editorial-list">${[
   ...R,
 ]
   .sort((a, b) => Date.parse(b.create_date) - Date.parse(a.create_date))
   .slice(0, 3)
   .map((r) => editorialConversation(r))
   .join("")}</div></section>`;
}
function mentionPanel() {
  return `<span class="eyebrow sky">THE BEGINNING OF A THREAD</span><h2 style="margin-top:9px">First time you mentioned…</h2><p class="small">Trace a name, an idea, or a phrase back to its first user message.</p><form class="mention-form" id="mention-form"><input id="mention-query" placeholder="Codex, LinkedIn, fictional examples…" aria-label="First mention keyword or phrase" required><button class="primary">Find the first mention ↗</button></form><p class="chart-note">Case-insensitive exact phrase search across all user-message branches. Turkish letters are normalized.</p><div id="mention-result" class="mention-result" aria-live="polite"></div>`;
}
function eraCards() {
  return `<div class="era-scale">${years.map((y) => `<span>${y}</span>`).join("")}</div><div class="era-timeline" aria-label="Your eras timeline">${eraData.map((e, i) => `<button class="era-segment" data-era-detail="${i}"><span class="eyebrow violet">CHAPTER ${String(i + 1).padStart(2, "0")}</span><strong>${esc(e.name)}</strong><small>${dateLabel(e.first)} — ${dateLabel(e.latest)}</small><span>${e.top.map((t) => esc(shortCategory(t.category))).join(" · ")}</span></button>`).join("")}</div>`;
}
function discover() {
  const forgotten = byid.get(forgottenId);
  return `${intro("Follow an old thread.", "Rediscover a moment, trace a beginning, or return to another chapter.")}<section class="panel memory-panel memory-hero" id="memory-panel">${renderMemory()}</section><section class="section">${section("This week in your past", "Calendar memories beyond today.")}${weeklySection(6)}</section><section class="section panel random-panel random-editorial" id="random-panel">${renderRandom()}</section><section class="section panel first-mention-panel">${mentionPanel()}</section><section class="section">${section("Dormant interests", "Significant historical activity, with no conversation in the recent window.")}${dormantRows(6)}</section><section class="section">${section("Threads worth revisiting", "Substantial older conversations. Want another look?")}<div class="editorial-list">${revisitThreads(
    R,
    Trends.reference_date,
    6,
  )
    .map((r) => editorialConversation(r))
    .join(
      "",
    )}</div></section><section class="section">${section("Topics you used to explore", "Once a recurring topic. Here’s its historical high point.")}<div class="topic-ribbon">${
    Trends.topics
      .filter(
        (t) =>
          t.historical_conversations >= 5 &&
          ["Dormant", "Declining"].includes(t.trend),
      )
      .slice(0, 4)
      .map(
        (t) =>
          `<article class="past-topic"><span class="eyebrow violet">${esc(t.trend)}</span>${topicRow(
            topics.find((x) => x.category === t.category),
            "Peak: " + monthLabel(t.peak_month),
          )}<p class="small muted">${t.historical_conversations} historical conversations · last meaningful activity ${dateLabel(t.last_meaningful_date || t.last_date)}</p>${t.representative_conversation_ids[0] ? mini(byid.get(t.representative_conversation_ids[0])) : ""}</article>`,
      )
      .join("") ||
    '<p class="empty">No topics meet this historical-activity threshold.</p>'
  }</div></section><section class="section">${section("Forgotten conversations", "From another time.", `<button class="quiet small" data-action="forgotten-next">Another forgotten conversation ↻</button>`)}<div id="forgotten-result">${forgotten ? card(forgotten) : '<p class="empty">No older memories yet.</p>'}</div></section><section class="section">${section("Your longest rabbit holes", "One question led to another.")}<div class="editorial-list">${[
    ...R,
  ]
    .sort((a, b) => score(b) - score(a))
    .slice(0, 6)
    .map((r) =>
      editorialConversation(
        r,
        `${fmt(r.user_message_count)} user messages · ${fmt(r.conversation_span_days)} days of visible-message activity`,
      ),
    )
    .join(
      "",
    )}</div></section><section class="section era-section">${section("Your eras", "Choose a chapter. Open its memories.")}${eraCards()}<p class="chart-note">Three-month blocks, merged when a dominant topic persists. Names describe category activity only.</p></section>`;
}
function timeline() {
  const months = Object.entries(A.by_month).filter(([m]) =>
      m.startsWith(timelineYear),
    ),
    max = Math.max(...months.map(([, v]) => v.conversations), 1);
  return `${intro("The rhythm of a year.", "Quiet stretches, active chapters, and the conversations that shaped them.")}<div class="year-tabs">${years.map((y) => `<button data-timeline-year="${y}" class="${String(y) === String(timelineYear) ? "selected-toggle" : ""}">${y} <span class="count-pill">${fmt(A.by_year[y].conversations)}</span></button>`).join("")}</div><div class="year-rhythm">${months.map(([m, v]) => `<button data-month="${m}" style="--activity:${Math.max(3, (v.conversations / max) * 100)}%" title="${m}: ${v.conversations} conversations"><i></i><span>${monthLabel(m).split(" ")[0].slice(0, 3)}</span></button>`).join("")}</div>${months
    .map(([m, v]) => {
      const rs = R.filter((r) => r.date.startsWith(m)),
        ratio = v.conversations / max,
        level = ratio >= 0.65 ? "peak" : ratio >= 0.25 ? "active" : "quiet",
        ts = topicStats(rs)
          .sort((a, b) => b.count - a.count)
          .slice(0, 3),
        days = Object.entries(A.daily_activity)
          .filter(([d]) => d.startsWith(m))
          .sort((a, b) => b[1].messages - a[1].messages);
      return `<section class="timeline-item timeline-${level}"><div class="panel"><div class="timeline-month"><div><span class="eyebrow">${m}</span><br><strong>${monthLabel(m).split(" ")[0]}</strong>${level === "peak" ? '<span class="tag accent">An active chapter</span>' : level === "quiet" ? '<span class="quiet-label">A quieter month</span>' : ""}</div><div class="volume">${fmt(v.conversations)} conversations · ${fmt(v.messages)} messages</div></div><div class="share-track"><i style="width:${ratio * 100}%"></i></div><div class="topic-chips">${ts.map((t) => `<button data-topic="${esc(t.category)}">${esc(shortCategory(t.category))} · ${t.count}</button>`).join("")}</div>${
        level !== "quiet"
          ? [...rs]
              .sort((a, b) => score(b) - score(a))
              .slice(0, level === "peak" ? 3 : 1)
              .map(mini)
              .join("")
          : ""
      }<div class="actions"><button class="text-btn small" data-month="${m}">Explore ${rs.length} conversations ↗</button>${days.length ? `<button class="text-btn small" data-day="${days[0][0]}">Activity peak · ${dateLabel(days[0][0], { day: "numeric", month: "short" })}</button>` : ""}</div></div></section>`;
    })
    .join("")}`;
}
function topicDetail(t) {
  const trend = Trends.topics.find((x) => x.category === t.category);
  const monthly = Object.entries(A.by_month).map(([m, v]) => [
      m,
      {
        conversations: t.rows.filter((r) => r.date.startsWith(m)).length,
        share:
          (100 * t.rows.filter((r) => r.date.startsWith(m)).length) /
          Math.max(1, v.conversations),
      },
    ]),
    peak = [...monthly].sort(
      (a, b) => b[1].conversations - a[1].conversations,
    )[0],
    secondary = {},
    tags = {};
  for (const r of t.rows) {
    if (r.secondary_category)
      secondary[r.secondary_category] =
        (secondary[r.secondary_category] || 0) + 1;
    for (const tag of r.tags) tags[tag] = (tags[tag] || 0) + 1;
  }
  return `<section class="section panel topic-evolution"><span class="eyebrow green">TOPIC EVOLUTION · ${esc(trend?.trend || "Stable")}</span><div class="section-head" style="margin-top:10px"><h2>${esc(t.category)}</h2><button class="quiet small" data-explore-topic="${esc(t.category)}">Explore conversations ↗</button></div><div class="data-grid">${[
    ["Conversations", fmt(t.count)],
    ["Messages", fmt(t.messages)],
    ["Words", fmt(t.words)],
    ["Active months", t.months],
    ["First appearance", dateLabel(t.first)],
    ["Latest appearance", dateLabel(t.latest)],
    ["Peak month", `${monthLabel(peak[0])} · ${peak[1].conversations} chats`],
    ["Active years", t.years.join(" · ")],
  ]
    .map(
      ([k, v]) =>
        `<div class="data-item"><span class="muted">${k}</span><strong>${esc(v)}</strong></div>`,
    )
    .join(
      "",
    )}</div><div class="chart-controls" style="margin-top:22px"><select id="topic-metric" aria-label="Topic evolution metric">${option("share", "Share of monthly conversations", topicMetric)}${option("conversations", "Monthly conversation count", topicMetric)}</select></div><div class="chart" id="topic-chart">${bars(
    monthly.map(([m, v]) => [m, v[topicMetric]]),
    topicMetric === "share"
      ? "Monthly topic share (%)"
      : "Monthly topic conversations",
    "month",
  )}</div><p class="chart-note">${topicMetric === "share" ? "Percentage of conversations created each month." : "Conversations created each month."} Click a month to explore it.</p><h3 style="margin-top:25px">Year distribution</h3>${spark(
    t.years.map((y) => [
      String(y),
      { conversations: t.rows.filter((r) => r.year === y).length },
    ]),
    "conversations",
    "topic-year",
  )}<div class="small muted">${t.years.join(" · ")}</div><h3 style="margin-top:25px">Related threads</h3><div class="topic-chips">${Object.entries(
    secondary,
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(
      ([c, n]) =>
        `<button data-topic="${esc(c)}">${esc(shortCategory(c))} · ${n}</button>`,
    )
    .join("")}</div><div class="topic-chips">${Object.entries(tags)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(
      ([tag, n]) =>
        `<button data-query="${esc(tag)}">${esc(tag)} · ${n}</button>`,
    )
    .join(
      "",
    )}</div><h3 style="margin-top:25px">Conversations that went deep</h3>${[
    ...t.rows,
  ]
    .sort((a, b) => score(b) - score(a))
    .slice(0, 5)
    .map(mini)
    .join(
      "",
    )}</section><section class="section category-archive">${categoryArchive(t)}</section>`;
}
function topicsView() {
  const t = topics.find((t) => t.category === topicChoice);
  return `${intro("Your thought network.", "Follow a connection. Explore a recurring interest. Find the conversations inside.")}<div class="topic-heading"><label>Jump to any topic<select id="topic-choice">${option("", "Memory map & topic paths", topicChoice)}${topics.map((t) => option(t.category, t.category, topicChoice)).join("")}</select></label>${t ? '<button class="quiet" data-topic-map="true">← Back to Memory Map</button>' : ""}</div>${t ? topicDetail(t) : `${networkSection()}${topicGroups()}`}`;
}
function filterField(id, label, type = "text") {
  return `<label>${label}<input id="${id}" data-filter="${id}" type="${type}" value="${esc(filters[id])}" ${type === "number" ? 'min="0" step="1"' : ""}></label>`;
}
function explorer() {
  return `${intro("Every conversation. Still here.", "Search a thought, narrow a chapter, or browse the complete archive.")}<section class="filters"><div class="filter-main"><label>Search<input id="archive-query" data-filter="q" value="${esc(filters.q)}" placeholder="Search your history…" autocomplete="off"></label><label>Year<select data-filter="year">${selectYears(filters.year, true)}</select></label><label>Month<select data-filter="month">${option("", "All months", filters.month)}${Array.from({ length: 12 }, (_, i) => option(i + 1, new Date(2020, i, 1).toLocaleDateString("en", { month: "long" }), filters.month)).join("")}</select></label><label>Primary topic<select data-filter="category">${option("", "All topics", filters.category)}${A.category_list.map((c) => option(c, c, filters.category)).join("")}</select></label></div><details id="advanced-filters"><summary>Fine-tune your search · dates, content, attachments, size</summary><div class="filter-grid"><label>Search in<select data-filter="scope">${option("global", "Titles, topics, tags & user messages", filters.scope)}${option("title", "Conversation titles", filters.scope)}${option("content", "All user-message branches", filters.scope)}</select></label><label>Secondary topic<select data-filter="secondary">${option("", "Any secondary topic", filters.secondary)}${A.category_list.map((c) => option(c, c, filters.secondary)).join("")}</select></label>${filterField("from", "From date", "date")}${filterField("to", "To date", "date")}<label>Archived<select data-filter="archived">${option("", "Any status", filters.archived)}${option("true", "Archived", filters.archived)}${option("false", "Not archived", filters.archived)}</select></label><label>Attachments<select data-filter="attachments">${option("", "Any", filters.attachments)}${option("true", "With file/media references", filters.attachments)}${option("false", "No attachments", filters.attachments)}</select></label>${filterField("minMessages", "Minimum messages", "number")}${filterField("maxMessages", "Maximum messages", "number")}${filterField("minWords", "Minimum words", "number")}${filterField("maxWords", "Maximum words", "number")}</div></details></section><div class="toolbar"><strong id="result-count" aria-live="polite">${fmt(R.length)} conversations</strong><button class="text-btn" data-action="reset-filters">Reset filters</button><span class="spacer"></span><select id="sort" aria-label="Sort conversations">${[
    ["create_date", "Date created"],
    ["last_update", "Last updated"],
    ["message_count", "Message count"],
    ["word_count", "Word count"],
    ["title", "Title"],
    ["category", "Category"],
  ]
    .map(([v, l]) => option(v, l, sort))
    .join(
      "",
    )}</select><button id="sort-direction" aria-label="Reverse sort order">${direction < 0 ? "↓ Descending" : "↑ Ascending"}</button><button data-result-view="table" class="${displayMode === "table" ? "selected-toggle" : ""}">Table</button><button data-result-view="cards" class="${displayMode === "cards" ? "selected-toggle" : ""}">Compact cards</button><select id="page-size" aria-label="Results per page">${[25, 50, 100].map((n) => option(n, n + " / page", pageSize)).join("")}</select></div><div id="results"></div><div class="pagination"><span id="page-status"></span><div class="actions" style="margin:0"><button id="page-prev">← Previous</button><button id="page-next">Next →</button></div></div><p class="chart-note">User-message search preserves V1’s all-branch coverage and token AND / substring matching. Phrase order is verified by the First Mention tool in Discover.</p>`;
}
function reason(r) {
  if (!filters.q) return "";
  const ts = tokens(filters.q);
  if (ts.every((t) => normalize(r.title).includes(t)))
    return "Matched in title";
  if (
    ts.every((t) =>
      normalize([r.category, r.secondary_category].join(" ")).includes(t),
    )
  )
    return "Matched category";
  if (ts.every((t) => normalize(r.tags.join(" ")).includes(t)))
    return "Matched tags";
  return "Matched in user message or across indexed fields";
}
async function indexedSearch(q, scope = "global") {
  if (!q.trim()) return null;
  if (scope === "title") {
    const ts = tokens(q);
    return R.map((r, i) =>
      ts.every((t) => normalize(r.title).includes(t)) ? i : -1,
    ).filter((i) => i >= 0);
  }
  if (!worker && typeof Worker !== "undefined") {
    worker = new Worker("assets/search-worker.js");
    worker.postMessage({
      metadata: R.map((r) =>
        [r.title, r.category, r.secondary_category, ...r.tags].join(" "),
      ),
    });
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (p) {
        pending.delete(data.id);
        data.error ? p.reject(Error(data.error)) : p.resolve(data.indices);
      }
    };
    worker.onerror = () => {
      for (const p of pending.values())
        p.reject(Error("Search worker could not start"));
      pending.clear();
      worker.terminate();
      worker = null;
    };
  }
  if (worker) {
    const id = ++workerId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, q, scope });
    });
  }
  if (!searchFallback)
    searchFallback = Promise.all(
      ["search-index.json", "user-search-exclusions.json"].map((f) =>
        fetch("data/" + f).then((r) => r.json()),
      ),
    );
  const [s, exclusions] = await searchFallback;
  let result = null;
  for (const t of tokens(q)) {
    const ids = new Set();
    for (const [term, indices] of Object.entries(s.terms))
      if (term.includes(t))
        for (const i of indices)
          if (scope !== "content" || !(exclusions[term] || []).includes(i))
            ids.add(i);
    if (scope === "global")
      R.forEach((r, i) => {
        if (
          normalize(
            [r.title, r.category, r.secondary_category, ...r.tags].join(" "),
          ).includes(t)
        )
          ids.add(i);
      });
    result =
      result === null ? ids : new Set([...result].filter((i) => ids.has(i)));
  }
  return result === null ? null : [...result];
}
async function applyFilters() {
  const revision = ++searchRevision;
  try {
    if (filters.q.trim())
      $("result-count").textContent = "Searching your archive…";
    const indices = await indexedSearch(filters.q, filters.scope);
    if (revision !== searchRevision || view !== "explorer") return;
    matchedIndices = indices === null ? null : new Set(indices);
    resultRows = R.filter((r, i) => {
      if (matchedIndices && !matchedIndices.has(i)) return false;
      return (
        (!filters.year || r.year === +filters.year) &&
        (!filters.month || r.month === +filters.month) &&
        (!filters.category || r.category === filters.category) &&
        (!filters.secondary || r.secondary_category === filters.secondary) &&
        (!filters.from || r.date >= filters.from) &&
        (!filters.to || r.date <= filters.to) &&
        (!filters.archived || String(r.archived) === filters.archived) &&
        (!filters.attachments ||
          String(r.attachments) === filters.attachments) &&
        (!focusedDay ||
          (D.day_conversations[focusedDay] || []).includes(r.id)) &&
        (!filters.minMessages || r.message_count >= +filters.minMessages) &&
        (!filters.maxMessages || r.message_count <= +filters.maxMessages) &&
        (!filters.minWords || r.word_count >= +filters.minWords) &&
        (!filters.maxWords || r.word_count <= +filters.maxWords)
      );
    });
    resultRows.sort(
      (a, b) =>
        direction *
        (typeof a[sort] === "string"
          ? a[sort].localeCompare(b[sort], "tr")
          : Number(a[sort]) - Number(b[sort])),
    );
    page = Math.min(
      page,
      Math.max(0, Math.ceil(resultRows.length / pageSize) - 1),
    );
    renderResults();
  } catch (e) {
    if (view === "explorer" && revision === searchRevision) {
      $("result-count").textContent = "Search could not load";
      $("results").innerHTML =
        `<p class="error">${esc(e.message)}. Check the local server, then try searching again.</p>`;
    }
  }
}
function renderResults() {
  const rows = resultRows.slice(page * pageSize, (page + 1) * pageSize),
    count = resultRows.length;
  $("result-count").textContent =
    `${fmt(count)} / ${fmt(R.length)} conversations${focusedDay ? " · active on " + dateLabel(focusedDay) : ""}`;
  $("results").innerHTML = !count
    ? '<div class="empty">No conversations match this combination. Try fewer filters or a different word.</div>'
    : displayMode === "cards"
      ? `<div class="grid three">${rows.map((r) => card(r, { reason: reason(r) })).join("")}</div>`
      : `<div class="table-wrap"><table class="results-table"><thead><tr><th>Date</th><th>Conversation</th><th>Primary / secondary topic</th><th class="numeric">Messages</th><th class="numeric">Words</th><th>Status</th><th>Details</th></tr></thead><tbody>${rows.map((r) => `<tr><td style="white-space:nowrap">${dateLabel(r.date)}</td><td style="min-width:260px;max-width:400px"><button class="title-button private-title" data-detail="${r.id}">${esc(r.title)}</button><p class="table-snippet private-text">${esc(D.snippets[r.id] || "No text preview")}</p>${filters.q ? `<span class="match-reason">${esc(reason(r))}</span>` : ""}<div class="small muted">Updated ${dateLabel(r.last_update)}</div></td><td><div>${categoryLink(r.category)}</div><div class="small muted">${r.secondary_category ? categoryLink(r.secondary_category) : "—"}</div></td><td class="numeric">${fmt(r.message_count)}</td><td class="numeric">${fmt(r.word_count)}</td><td><span class="small muted">${r.archived ? "Archived" : "Active"}</span>${r.attachments ? '<br><span class="small muted" title="File/media references">⌑ Attachment</span>' : ""}</td><td style="white-space:nowrap"></td></tr>`).join("")}</tbody></table></div>`;
  const n = Math.max(1, Math.ceil(count / pageSize));
  $("page-status").textContent = `Page ${page + 1} of ${n}`;
  $("page-prev").disabled = page === 0;
  $("page-next").disabled = page + 1 >= n;
}
function bars(items, label, attr = null) {
  if (!items.length) return '<p class="empty">No data for this selection.</p>';
  const W = Math.max(560, items.length * 18),
    H = 215,
    left = 48,
    base = 175,
    height = 150,
    max = Math.max(...items.map((x) => x[1] || 0), 1),
    w = (W - left - 12) / items.length,
    interval = Math.max(1, Math.ceil(items.length / 9));
  return `<svg class="${attr === "month" && items.length > 18 ? "wide" : ""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${Array.from(
    { length: 4 },
    (_, i) => {
      const y = base - (height * i) / 3;
      return `<line class="axis" x1="${left}" x2="${W - 10}" y1="${y}" y2="${y}"/><text x="${left - 7}" y="${y + 4}" text-anchor="end">${compact((max * i) / 3)}</text>`;
    },
  ).join(
    "",
  )}${items.map(([d, v], i) => `<rect class="bar" ${attr ? `data-${attr}="${esc(d)}" tabindex="0" role="button" aria-label="Explore ${esc(d)}"` : ""} x="${left + i * w + 2}" y="${base - ((v || 0) / max) * height}" width="${Math.max(1, w - 5)}" height="${((v || 0) / max) * height}"><title>${esc(d)} · ${fmt(v)} ${esc(label)}</title></rect>${i % interval === 0 || i === items.length - 1 ? `<text x="${left + i * w + w / 2}" y="198" text-anchor="middle">${esc(d)}</text>` : ""}`).join("")}</svg>`;
}
function heatmap() {
  const start = new Date(Date.UTC(+heatYear, 0, 1)),
    offset = (start.getUTCDay() + 6) % 7,
    days = (Date.UTC(+heatYear + 1, 0, 1) - start) / 864e5,
    max = Math.max(
      ...Object.entries(A.daily_activity)
        .filter(([d]) => d.startsWith(heatYear))
        .map(([, v]) => v[heatMetric] || 0),
      1,
    );
  let cells = "";
  for (let i = 0; i < Math.ceil((offset + days) / 7) * 7; i++) {
    const n = i - offset;
    if (n < 0 || n >= days) {
      cells += '<span class="heat-cell blank"></span>';
      continue;
    }
    const d = new Date(+start + n * 864e5).toISOString().slice(0, 10),
      v = A.daily_activity[d] || { conversations: 0, messages: 0, words: 0 },
      l = v[heatMetric]
        ? Math.max(1, Math.ceil(Math.sqrt(v[heatMetric] / max) * 4))
        : 0,
      future = d > A.summary.latest_activity.slice(0, 10);
    cells += `<button class="heat-cell l${l} ${future ? "future" : ""}" data-day="${d}" ${future ? "disabled" : ""} title="${d} · ${fmt(v.conversations)} conversations · ${fmt(v.messages)} messages · ${fmt(v.words)} words${future ? " · beyond export" : ""}" aria-label="${d}: ${fmt(v.conversations)} conversations, ${fmt(v.messages)} messages, ${fmt(v.words)} words"></button>`;
  }
  return `<div class="heat-scroll"><div class="heatmap">${cells}</div><div class="heat-months">${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m) => `<span>${m}</span>`).join("")}</div></div><div class="heat-legend">Less ${[0, 1, 2, 3, 4].map((l) => `<span class="heat-cell l${l}"></span>`).join("")} More</div><p class="chart-note">Click a day to see conversations active then. Messages and words use actual message dates; conversation counts use creation dates. Faded future cells are beyond the export.</p>`;
}
function rank(items, kind) {
  return items
    .map(
      ([d, v], i) =>
        `<div class="rank-row"><span class="rank">${i + 1}</span><button class="text-btn name" data-${kind}="${d}">${kind === "day" ? dateLabel(d) : monthLabel(d)}</button><span class="small muted">${fmt(v.messages)} messages · ${compact(v.words)} words</span><strong>${fmt(v.conversations)} chats</strong></div>`,
    )
    .join("");
}
function stories() {
  const busiest = Object.entries(A.by_month).sort(
      (a, b) => b[1].conversations - a[1].conversations,
    )[0],
    longest = [...R].sort((a, b) => b.message_count - a.message_count)[0],
    mostYear = Object.entries(A.by_year).sort(
      (a, b) => b[1].messages - a[1].messages,
    )[0],
    day = A.activity_by_weekday.indexOf(Math.max(...A.activity_by_weekday)),
    hour = A.activity_by_hour.indexOf(Math.max(...A.activity_by_hour)),
    recurring = [...topics].sort((a, b) => b.months - a.months)[0];
  return `<div class="grid three">${[
    [
      "Your busiest month",
      monthLabel(busiest[0]),
      `${fmt(busiest[1].conversations)} conversations`,
      "month",
      busiest[0],
    ],
    [
      "Your longest conversation",
      `${fmt(longest.message_count)} messages`,
      "Your longest visible message thread",
      "detail",
      longest.id,
    ],
    [
      "The year you talked the most",
      mostYear[0],
      `${fmt(mostYear[1].messages)} messages`,
      "insight-year",
      mostYear[0],
    ],
    [
      "Your most recurring topic",
      shortCategory(recurring.category),
      `${recurring.months} active months`,
      "topic",
      recurring.category,
    ],
    [
      "Your busiest weekday",
      [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ][day],
      `${fmt(A.activity_by_weekday[day])} messages`,
      null,
      null,
    ],
    [
      "Your most active hour",
      String(hour).padStart(2, "0") + ":00",
      `${fmt(A.activity_by_hour[hour])} messages · Berlin time`,
      null,
      null,
    ],
  ]
    .map(
      ([a, b, c, attr, value]) =>
        `<article class="panel story"><span class="eyebrow">${a}</span><h3>${esc(b)}</h3><p>${esc(c)}</p>${attr ? `<button class="text-btn small" data-${attr}="${esc(value)}" style="margin-top:12px">Explore ↗</button>` : ""}</article>`,
    )
    .join("")}</div>`;
}
function evolutionChart() {
  const cats = A.top_categories.slice(0, 3).map((c) => c[0]),
    names = [...cats, "Other topics"],
    colors = ["#10b981", "#38bdf8", "#a1b7cb", "#243b51"],
    months =
      evolutionPeriod === "year"
        ? years.filter((y) => !insightYear || y === insightYear)
        : Object.keys(A.category_evolution).filter(
            (m) => !insightYear || m.startsWith(insightYear),
          ),
    distribution =
      evolutionPeriod === "year"
        ? Object.fromEntries(
            years.map((y) => [
              y,
              Object.fromEntries(
                Object.entries(A.categories_by_year[y] || {}).map(([c, v]) => [
                  c,
                  v.conversations,
                ]),
              ),
            ]),
          )
        : A.category_evolution,
    W = Math.max(560, months.length * 18),
    w = (W - 45) / months.length;
  return `<svg class="${months.length > 18 ? "wide" : ""}" viewBox="0 0 ${W} 230" role="img" aria-label="Monthly category shares">${months
    .map((m, i) => {
      const values = cats.map((c) => distribution[m][c] || 0),
        all = Object.values(distribution[m]).reduce((a, b) => a + b, 0),
        other = all - values.reduce((a, b) => a + b, 0);
      let y = 180;
      return (
        [...values, other]
          .map((v, j) => {
            const h = all ? (v / all) * 160 : 0;
            y -= h;
            return `<rect x="${35 + i * w}" y="${y}" height="${h}" width="${Math.max(1, w - 4)}" fill="${colors[j]}" data-${evolutionPeriod === "year" ? "insight-year" : "month"}="${m}"><title>${m} · ${esc(names[j])}: ${fmt(all ? (v / all) * 100 : 0)}%</title></rect>`;
          })
          .join("") +
        (i % Math.ceil(months.length / 9) === 0
          ? `<text x="${35 + i * w}" y="200">${m}</text>`
          : "")
      );
    })
    .join(
      "",
    )}</svg><div class="evolution-legend">${names.map((c, i) => `<span><i style="background:${colors[i]}"></i>${esc(shortCategory(c))}</span>`).join("")}</div>`;
}
function insights() {
  const rs = R.filter((r) => !insightYear || r.year === +insightYear),
    months = Object.entries(A.by_month).filter(
      ([m]) => !insightYear || m.startsWith(insightYear),
    ),
    days = Object.entries(A.daily_activity).filter(
      ([d]) => !insightYear || d.startsWith(insightYear),
    ),
    weekday = insightYear
      ? A.activity_by_year[insightYear]?.weekday
      : A.activity_by_weekday,
    hours = insightYear
      ? A.activity_by_year[insightYear]?.hour
      : A.activity_by_hour,
    chartPanel = (title, html, note = "") =>
      `<section class="panel"><h2>${title}</h2><div class="chart">${html}</div>${note ? `<p class="chart-note">${note}</p>` : ""}</section>`;
  return `${intro("The shape of your curiosity.", "A closer look at your rhythms, recurring topics, and longest conversations.")}<section>${stories()}</section><div class="toolbar"><label>Explore a year<select id="insight-year">${selectYears(insightYear, true)}</select></label><span class="insight-summary">${fmt(rs.length)} conversations · ${fmt(total(rs, "message_count"))} messages · ${fmt(total(rs, "word_count"))} words · ${days.length} active days</span></div><div class="grid equal">${chartPanel(
    "Conversations by year",
    bars(
      Object.entries(A.by_year).map(([y, v]) => [y, v.conversations]),
      "conversations",
      "insight-year",
    ),
  )}<section class="panel">${section("Month by month", "", `<select id="monthly-metric" aria-label="Monthly activity metric" style="width:auto">${["conversations", "messages", "words", "active_days"].map((m) => option(m, m.replace("_", " "), monthlyMetric)).join("")}</select>`)}<div class="chart">${bars(
    months.map(([m, v]) => [
      m,
      monthlyMetric === "active_days"
        ? Object.keys(A.daily_activity).filter((d) => d.startsWith(m)).length
        : v[monthlyMetric],
    ]),
    monthlyMetric.replace("_", " "),
    "month",
  )}</div><p class="chart-note">Messages and words are grouped by actual activity dates.</p></section></div><section class="section panel">${section("Your activity, day by day", "", `<div class="chart-controls"><select id="heat-year" aria-label="Heatmap year">${selectYears(heatYear)}</select><select id="heat-metric" aria-label="Heatmap activity metric">${["conversations", "messages", "words"].map((m) => option(m, m, heatMetric)).join("")}</select></div>`)}<div id="heatmap">${heatmap()}</div></section><div class="grid equal section">${chartPanel(
    "Messages by weekday",
    bars(
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => [
        d,
        weekday?.[i] || 0,
      ]),
      "messages",
    ),
  )}${chartPanel(
    "Messages by hour",
    bars(
      (hours || Array(24).fill(0)).map((n, i) => [
        String(i).padStart(2, "0") + ":00",
        n,
      ]),
      "messages",
    ),
    "Europe/Berlin, including daylight saving time.",
  )}${chartPanel(
    "Average messages per conversation",
    bars(
      months.map(([m, v]) => [m, v.average_messages]),
      "messages",
      "month",
    ),
    "Full visible-thread size for conversations created that month.",
  )}${chartPanel(
    "Average words per conversation",
    bars(
      months.map(([m, v]) => [m, v.average_words]),
      "words",
      "month",
    ),
  )}</div><section class="section panel">${section("Category share over time", "", `<select id="evolution-period" aria-label="Category share period" style="width:auto">${option("month", "By month", evolutionPeriod)}${option("year", "Categories by year", evolutionPeriod)}</select>`)}<div class="chart">${evolutionChart()}</div><p class="chart-note">Monthly share of created conversations. Select individual topics in Topics to trace their evolution.</p></section><div class="grid equal section"><section class="panel"><h2>Top topics ${insightYear || "across the years"}</h2>${topicStats(
    rs,
  )
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map(
      (t, i) =>
        `<div class="rank-row"><span class="rank">${i + 1}</span><button class="text-btn name" data-topic="${esc(t.category)}">${esc(shortCategory(t.category))}</button><strong>${fmt(t.count)} chats</strong></div>`,
    )
    .join("")}</section><section class="panel">${section(
    "Longest conversations",
    "",
    `<select id="long-metric" aria-label="Longest conversation metric" style="width:auto">${[
      ["message_count", "Messages"],
      ["word_count", "Words"],
      ["conversation_span_days", "Visible-message span"],
    ]
      .map(([v, l]) => option(v, l, longMetric))
      .join("")}</select>`,
  )}${[...rs]
    .sort((a, b) => (b[longMetric] || 0) - (a[longMetric] || 0))
    .slice(0, 8)
    .map(
      (r, i) =>
        `<div class="rank-row"><span class="rank">${i + 1}</span><button class="text-btn name private-title" data-detail="${r.id}">${esc(r.title)}</button><strong>${compact(r[longMetric])}${longMetric === "conversation_span_days" ? " days" : ""}</strong></div>`,
    )
    .join(
      "",
    )}</section><section class="panel"><h2>Most active days</h2>${rank([...days].sort((a, b) => b[1].conversations - a[1].conversations || b[1].messages - a[1].messages).slice(0, 8), "day")}</section><section class="panel"><h2>Most active months</h2>${rank([...months].sort((a, b) => b[1].conversations - a[1].conversations || b[1].messages - a[1].messages).slice(0, 8), "month")}</section></div><section class="section panel">${section("The bookends", "Every archive starts somewhere.")}<div class="grid equal">${mini([...R].sort((a, b) => Date.parse(a.create_date) - Date.parse(b.create_date))[0])}${mini([...R].sort((a, b) => Date.parse(b.create_date) - Date.parse(a.create_date))[0])}</div></section>`;
}
function detail(id) {
  const r = byid.get(id);
  if (!r) return;
  $("detail-body").innerHTML =
    `<div class="card-category">${categoryLink(r.category)}</div><h2 class="private-title">${esc(r.title)}</h2><p class="small">${dateLabel(r.date)} · Last updated ${dateLabel(r.last_update)}</p>${snippet(r)}${metrics(r)}<div class="actions">${link(r)}</div><div class="data-grid section">${[
      [
        "User / assistant messages",
        `${fmt(r.user_message_count)} / ${fmt(r.assistant_message_count)}`,
      ],
      ["Visible-message span", `${fmt(r.conversation_span_days)} days`],
      ["Secondary topic", r.secondary_category || "—"],
      ["Status", r.archived ? "Archived" : "Active"],
      ["Attachment references", r.file_reference_count],
      ["Alternative branch nodes", r.off_path_messages],
      ["Created timestamp", r.create_date],
      ["Updated timestamp", r.last_update],
      ["Quality flags", Object.keys(r.quality_flags).join(", ") || "None"],
      ["Conversation ID", r.id],
    ]
      .map(
        ([k, v]) =>
          `<div class="data-item"><span class="muted">${k}</span><div style="overflow-wrap:anywhere">${esc(v)}</div></div>`,
      )
      .join(
        "",
      )}</div><div class="topic-chips">${r.tags.map((t) => `<button data-query="${esc(t)}">${esc(t)}</button>`).join("")}</div><p class="small muted">Keywords: ${esc(r.keywords.join(" · "))}</p>`;
  openDialog();
}
function openDialog() {
  if (!$("detail").open) $("detail").showModal();
}
function showDay(d) {
  if (!d) return;
  const v = A.daily_activity[d] || { conversations: 0, messages: 0, words: 0 },
    rs = (D.day_conversations[d] || [])
      .map((id) => byid.get(id))
      .filter(Boolean)
      .sort((a, b) => score(b) - score(a));
  $("detail-body").innerHTML =
    `<h2>${dateLabel(d)}</h2><p>${fmt(v.conversations)} conversations created · ${fmt(v.messages)} messages · ${fmt(v.words)} words</p><p class="small muted">${rs.length} conversations active on this day. Threads started earlier may also appear.</p><div class="dialog-list">${rs.map(mini).join("") || '<p class="empty">No conversation activity on this date.</p>'}</div><div class="actions"><button class="primary" data-explore-day="${d}">Explore this day ↗</button></div>`;
  openDialog();
}
function showQuality() {
  const q = A.data_quality;
  $("detail-body").innerHTML =
    `<div class="quality"><h2>About your data</h2><p>V1’s verified processing, preserved in V2.</p><div class="warning">The original export ZIP was truncated. All 11 complete conversation JSON shards and chat.html were recovered and independently reconciled; later unseen archive entries cannot be ruled out. Some attachment files were not recovered.</div><div class="data-grid">${[
      ["Conversations", A.summary.total_conversations],
      ["Messages", A.summary.total_messages],
      ["User messages", A.summary.user_messages],
      ["Assistant messages", A.summary.assistant_messages],
      ["Words", A.summary.total_words],
      ["Active days", A.summary.active_days],
      ["Archived conversations", A.summary.archived_conversations],
      
    ]
      .map(
        ([k, v]) =>
          `<div class="data-item"><span class="muted">${k}</span><strong>${fmt(v)}</strong></div>`,
      )
      .join("")}</div><dl>${Object.entries(A.methods)
      .map(
        ([k, v]) => `<dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(v)}</dd>`,
      )
      .join(
        "",
      )}</dl><details><summary>All validation flags and source counts</summary><dl>${Object.entries(
      q,
    )
      .map(
        ([k, v]) => `<dt>${esc(k.replaceAll("_", " "))}</dt><dd>${fmt(v)}</dd>`,
      )
      .join("")}${Object.entries(A.sources)
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${fmt(v)} conversations</dd>`)
      .join(
        "",
      )}</dl></details><p class="small">First Mention checks exact normalized phrases only in user messages, including alternative branches. Memory previews are short redacted excerpts; complete transcripts are never rendered here.</p></div>`;
  openDialog();
}
async function firstMention(q) {
  const revision = ++mentionRevision;
  $("mention-result").innerHTML =
    '<p class="empty" role="status">Looking for where this thread began…</p>';
  try {
    const response = await fetch(
      "/api/first-mention?q=" + encodeURIComponent(q),
    );
    if (!response.ok)
      throw Error(
        "The local First Mention service is unavailable. Restart with Baslat.command.",
      );
    const data = await response.json();
    if (data.error) throw Error(data.error);
    if (revision !== mentionRevision || !$("mention-result")) return;
    if (!data.count) {
      $("mention-result").innerHTML =
        '<p class="empty">No exact user-message phrase matches. Try a shorter phrase or browse with Explorer’s broader token search.</p>';
      return;
    }
    const r = byid.get(data.first.conversation_id);
    $("mention-result").innerHTML =
      `<p class="small green">${fmt(data.count)} matching conversations · ${data.first_year} → ${data.latest_year}</p><h3 class="private-title">${esc(r.title)}</h3><div class="small muted">First matching user message: ${dateLabel(data.first.message_date || r.date)} · Conversation created ${dateLabel(r.date)}</div><div class="card-category" style="margin-top:8px">${categoryLink(r.category)}</div><p class="snippet private-text">“${esc(data.first.snippet)}”</p><div class="actions">${link(r)}<button data-detail="${r.id}" class="quiet">Details</button></div><div class="chart">${bars(Object.entries(data.by_year), "matching conversations")}</div><p class="chart-note">First result is ordered by actual matching user-message timestamp where available. Year counts use conversation creation year. Alternative branches are included; phrase order is verified locally.</p>`;
  } catch (e) {
    if (revision === mentionRevision && $("mention-result"))
      $("mention-result").innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}
function navigate(next) {
  if (view !== next) {
    view = next;
    location.hash = next;
  }
  render();
}
function render() {
  view = [
    "home",
    "timeline",
    "topics",
    "discover",
    "explorer",
    "insights",
  ].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "home";
  searchRevision++;
  mentionRevision++;
  document.querySelectorAll("nav a").forEach((a) => {
    const selected = a.dataset.view === view;
    a.classList.toggle("selected", selected);
    selected
      ? a.setAttribute("aria-current", "page")
      : a.removeAttribute("aria-current");
  });
  $("breadcrumb").textContent =
    "Your archive / " + view[0].toUpperCase() + view.slice(1);
  $("main").innerHTML = {
    home,
    timeline,
    topics: topicsView,
    discover,
    explorer,
    insights,
  }[view]();
  $("main").className = "view-fade";
  if (view === "explorer") applyFilters();
  if (view === "topics") {
    if (topicChoice) applyCategoryList();
    else loadNetwork();
  }
  window.scrollTo({ top: 0 });
}
function resetFilters() {
  for (const k of Object.keys(filters))
    filters[k] = k === "scope" ? "global" : "";
  focusedDay = null;
  page = 0;
}
function explore(values = {}) {
  resetFilters();
  Object.assign(filters, values);
  if ($("detail").open) $("detail").close();
  view = "explorer";
  if (location.hash !== "#explorer") location.hash = "explorer";
  else render();
}
let searchTimer;
document.addEventListener("input", (e) => {
  if (e.target.id === "category-query") {
    categoryFilter.q = e.target.value;
    categoryPage = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyCategoryList, 120);
    return;
  }
  if (e.target.matches("[data-filter]")) {
    filters[e.target.dataset.filter] = e.target.value;
    page = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(
      applyFilters,
      e.target.dataset.filter === "q" ? 120 : 0,
    );
  }
});
document.addEventListener("change", (e) => {
  const id = e.target.id,
    value = e.target.value;
  if (id === "category-year" || id === "category-sort") {
    categoryFilter[id === "category-year" ? "year" : "sort"] = value;
    categoryPage = 0;
    applyCategoryList();
    return;
  }
  if (id === "memory-date") {
    memoryDate = value || today;
    memoryPos = 0;
    $("memory-panel").innerHTML = renderMemory();
    const weekly = document.querySelector(".weekly-memories");
    if (weekly) {
      const wrapper = weekly.parentElement;
      const note = weekly.nextElementSibling;
      note?.remove();
      weekly.outerHTML = weeklySection(view === "home" ? 3 : 6);
    }
  } else if (id === "compare-a" || id === "compare-b") {
    if (id === "compare-a") compareA = +value;
    else compareB = +value;
    $("comparison").innerHTML = comparison();
  } else if (id === "topic-choice") {
    topicChoice = value;
    categoryPage = 0;
    categoryFilter.q = "";
    categoryFilter.year = "";
    render();
  } else if (id === "topic-metric") {
    topicMetric = value;
    render();
  } else if (id === "sort") {
    sort = value;
    applyFilters();
  } else if (id === "page-size") {
    pageSize = +value;
    page = 0;
    renderResults();
  } else if (id === "heat-year" || id === "heat-metric") {
    if (id === "heat-year") heatYear = value;
    else heatMetric = value;
    $("heatmap").innerHTML = heatmap();
  } else if (id === "insight-year") {
    insightYear = value;
    render();
  } else if (id === "monthly-metric") {
    monthlyMetric = value;
    render();
  } else if (id === "long-metric") {
    longMetric = value;
    render();
  } else if (id === "evolution-period") {
    evolutionPeriod = value;
    render();
  }
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "hero-search") {
    e.preventDefault();
    explore({ q: $("home-query").value });
  } else if (e.target.id === "mention-form") {
    e.preventDefault();
    firstMention($("mention-query").value);
  }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button,a,[role=button],rect[data-month]");
  if (!b) return;
  const ds = b.dataset;
  if (ds.mapReset) {
    mapFocus = "";
    mapExpanded = 0;
    mapLimit = 10;
    renderNetwork();
    return;
  }
  if (ds.mapFocus) {
    mapFocus = ds.mapFocus;
    mapExpanded = 0;
    mapLimit = 10;
    renderNetwork();
    return;
  }
  if (ds.mapExpand) {
    mapExpanded = mapExpanded ? 0 : 10;
    renderNetwork();
    return;
  }
  if (ds.mapMore) {
    mapLimit = Math.min(20, mapLimit + 10);
    mapExpanded = mapExpanded ? 20 : 0;
    renderNetwork();
    return;
  }
  if (ds.topicMap) {
    topicChoice = "";
    render();
    return;
  }
  if (ds.eraDetail !== undefined) {
    showEra(+ds.eraDetail);
    return;
  }
  if (ds.categoryPage) {
    categoryPage += Number(ds.categoryPage);
    applyCategoryList();
    return;
  }

  if (ds.detail) {
    detail(ds.detail);
    return;
  }
  if (ds.day) {
    showDay(ds.day);
    return;
  }
  if (ds.month) {
    explore({
      year: ds.month.slice(0, 4),
      month: String(+ds.month.slice(5, 7)),
    });
    return;
  }
  if (ds.topic) {
    topicChoice = ds.topic;
    categoryPage = 0;
    categoryFilter.q = "";
    categoryFilter.year = "";
    if ($("detail").open) $("detail").close();
    if (location.hash === "#topics") render();
    else location.hash = "topics";
    return;
  }
  if (ds.query) {
    explore({ q: ds.query });
    return;
  }
  if (ds.exploreTopic) {
    explore({ category: ds.exploreTopic });
    return;
  }
  if (ds.exploreDay) {
    explore();
    focusedDay = ds.exploreDay;
    if (location.hash === "#explorer") render();
    return;
  }
  if (ds.era) {
    const era = eraData[+ds.era];
    explore({ from: era.first, to: era.latest });
    return;
  }
  if (ds.timelineYear) {
    timelineYear = ds.timelineYear;
    render();
    return;
  }
  if (ds.topicYear) {
    explore({ category: topicChoice, year: ds.topicYear });
    return;
  }
  if (ds.insightYear) {
    insightYear = ds.insightYear;
    if (view === "insights") render();
    else location.hash = "insights";
    return;
  }
  if (ds.memoryBack) {
    memoryBack = +ds.memoryBack;
    memoryPos = 0;
    $("memory-panel").innerHTML = renderMemory();
    return;
  }
  if (ds.resultView) {
    displayMode = ds.resultView;
    document
      .querySelectorAll("[data-result-view]")
      .forEach((x) =>
        x.classList.toggle(
          "selected-toggle",
          x.dataset.resultView === displayMode,
        ),
      );
    renderResults();
    return;
  }
  const action = ds.action;
  if (action === "random-next") {
    randomId = randomPick();
    $("random-panel").innerHTML = renderRandom();
  } else if (action === "forgotten-next") {
    forgottenId = randomPick("forgotten");
    $("forgotten-result").innerHTML = forgottenId
      ? card(byid.get(forgottenId))
      : '<p class="empty">No older memories yet.</p>';
  } else if (action === "memory-next" || action === "memory-prev") {
    const s = memories(R, memoryDate).find((x) => x.back === memoryBack),
      len = (s.exact.length ? s.exact : s.nearby).length;
    memoryPos =
      (memoryPos + (action === "memory-next" ? 1 : -1) + len) %
      Math.max(1, len);
    $("memory-panel").innerHTML = renderMemory();
  } else if (action === "memory-surprise") {
    const eligible = R.filter(
        (r) =>
          meaningful(r) &&
          r.year < +today.slice(0, 4) &&
          r.date.slice(5) !== "02-29",
      ),
      r = eligible[Math.floor(Math.random() * eligible.length)];
    if (r) {
      memoryDate = `${today.slice(0, 4)}-${r.date.slice(5)}`;
      memoryBack = +memoryDate.slice(0, 4) - r.year;
      memoryPos = 0;
      $("memory-panel").innerHTML = renderMemory();
    }
  } else if (action === "reset-filters") {
    resetFilters();
    render();
  }
  if (b.id === "detail-close") $("detail").close();
  else if (b.id === "quality-open") showQuality();
  else if (b.id === "top-search") {
    if (view !== "explorer") {
      explore();
      setTimeout(() => $("archive-query")?.focus(), 80);
    } else $("archive-query").focus();
  } else if (b.id === "sort-direction") {
    direction *= -1;
    b.textContent = direction < 0 ? "↓ Descending" : "↑ Ascending";
    applyFilters();
  } else if (b.id === "page-prev") {
    page--;
    renderResults();
  } else if (b.id === "page-next") {
    page++;
    renderResults();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    $("top-search").click();
  }
  if (
    (e.key === "Enter" || e.key === " ") &&
    e.target.matches("rect[role=button], .network-node[role=button]")
  ) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
$("detail").addEventListener("click", (e) => {
  if (e.target === $("detail")) {
    const rect = $("detail").getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      $("detail").close();
  }
});
window.addEventListener("hashchange", () => {
  if (R) render();
});
function categoryLink(category) {
  return `<button class="category-link" data-topic="${esc(category)}">${esc(shortCategory(category))}</button>`;
}
function editorialConversation(r, context = "") {
  return `<article class="editorial-conversation"><div class="editorial-date">${dateLabel(r.date, { day: "numeric", month: "short" })}<small>${r.year}</small></div><div class="editorial-body"><div class="card-category">${categoryLink(r.category)}${context ? `<span class="muted"> · ${esc(context)}</span>` : ""}</div><h3 class="private-title"><button class="title-button" data-detail="${r.id}">${esc(r.title)}</button></h3>${snippet(r)}<div class="editorial-meta">${metrics(r)}${r.secondary_category ? `<span class="small muted">Also ${categoryLink(r.secondary_category)}</span>` : ""}</div></div><div class="editorial-action">${link(r)}</div></article>`;
}
function weeklySection(limit) {
  const rows = weekMemories(R, memoryDate, limit);
  return `<div class="weekly-memories" data-week-date="${memoryDate}">${rows.map((r) => editorialConversation(r, `${r.yearsBack} year${r.yearsBack > 1 ? "s" : ""} ago · same calendar week`)).join("") || '<p class="empty">No meaningful memories in this historical calendar week. Try another date with On This Day.</p>'}</div><p class="chart-note">Monday–Sunday around ${dateLabel(memoryDate)}; the same month/day dates in previous years. Exact On This Day matches are kept in the hero.</p>`;
}
function topicRow(t, context = "") {
  if (!t) return "";
  return `<button class="topic-path" data-topic="${esc(t.category)}"><span class="topic-node"></span><span><strong>${esc(shortCategory(t.category))}</strong><small>${esc(context || t.count + " conversations")}</small></span><span class="path-count">${t.count}<small>conversations</small></span><span class="path-arrow">↗</span></button>`;
}
function dormantRows(limit) {
  return `<div class="dormant-list">${
    Trends.candidates
      .slice(0, limit)
      .map(
        (t) =>
          `<article class="dormant-topic"><span class="eyebrow violet">${t.days_since_last} DAYS SINCE LAST ACTIVITY</span>${topicRow(
            topics.find((x) => x.category === t.category),
            "Active across " + t.active_months + " months",
          )}<p class="small">Peak: ${monthLabel(t.peak_month)} · Last conversation: ${dateLabel(t.last_date)}</p><p class="small muted">${t.historical_conversations} historical conversations · no conversations in the recent window.</p></article>`,
      )
      .join("") ||
    '<p class="empty">No topics meet the strict dormancy criteria in this archive.</p>'
  }</div>`;
}
function topicGroups() {
  const info = (category) => Trends.topics.find((t) => t.category === category),
    groups = [
      [
        "Always there",
        topics
          .filter((t) => t.category !== "Miscellaneous" && t.months >= 12)
          .slice(0, 5),
        "Recurring across many months",
      ],
      [
        "Growing",
        topics.filter((t) => info(t.category)?.trend === "Growing"),
        "Recent share and activity increased",
      ],
      [
        "Fading",
        topics.filter((t) =>
          ["Declining", "Dormant"].includes(info(t.category)?.trend),
        ),
        "Less conversation activity in the recent window",
      ],
      [
        "New",
        topics.filter((t) => info(t.category)?.trend === "New"),
        "First appearance within the last six calendar months",
      ],
      [
        "Peaked",
        topics
          .filter((t) => {
            const v = info(t.category);
            return v && v.peak_count >= 3 && v.peak_count >= t.count * 0.2;
          })
          .slice(0, 5),
        "A concentrated historical high point",
      ],
    ];
  const row = (t, name) => {
    const v = info(t.category);
    return topicRow(
      t,
      name === "Always there"
        ? `Active across ${t.months} months`
        : name === "Peaked"
          ? `Most active in ${monthLabel(v.peak_month)}`
          : name === "Fading"
            ? `${v.previous_activity} → ${v.recent_activity} recent-window conversations · last ${dateLabel(v.last_date)}`
            : `${v.previous_activity} → ${v.recent_activity} conversations across the two windows`,
    );
  };
  return `<div class="topic-path-groups section">${groups
    .map(
      ([name, items, copy]) =>
        `<section class="topic-path-group"><div class="section-head"><div><span class="eyebrow">${name.toUpperCase()}</span><p>${copy}</p></div><span class="count-pill">${items.length}</span></div>${
          items
            .slice(0, 5)
            .map((t) => row(t, name))
            .join("") ||
          '<p class="small muted">No topics meet this criterion.</p>'
        }${
          items.length > 5
            ? `<details class="more-topic-paths"><summary>Show ${items.length - 5} more ${name.toLowerCase()} topics</summary>${items
                .slice(5)
                .map((t) => row(t, name))
                .join("")}</details>`
            : ""
        }</section>`,
    )
    .join(
      "",
    )}</div><section class="section all-topic-paths">${section("Every topic has a doorway", "Choose any category to see its conversations.")}<div class="topic-chips">${topics.map((t) => `<button data-topic="${esc(t.category)}">${esc(shortCategory(t.category))} · ${t.count}</button>`).join("")}</div></section><p class="chart-note">Windows are archive-relative: recent ${dateLabel(Trends.recent_start)}–${dateLabel(Trends.reference_date)}; preceding window ${dateLabel(Trends.previous_start)}–${dateLabel(Trends.recent_start)} (end exclusive). Labels describe conversation activity only.</p>`;
}
function networkSection() {
  return `<section class="memory-network section"><div class="section-head"><div><span class="eyebrow green">MEMORY MAP</span><h2>Follow a connection.</h2><p>Node size: conversations. Lines: actual primary / secondary topic pairings.</p></div><div class="heading-actions"><span class="small muted" id="network-topic-count">${Network ? Network.nodes.length : "…"} topics</span><button class="text-btn small" data-map-reset="true">Reset map ↻</button></div></div><div id="network-content">${Network ? networkContents() : '<div class="loading" role="status">Connecting your archive…</div>'}</div><p class="chart-note">Hover or focus a node to see its relationships. Select it for memories; expand up to 20 conversation nodes. Isolated categories have no co-labeled links in the preserved metadata.</p></section>`;
}
function networkContents() {
  return `<div class="network-layout"><div class="network-canvas"><div id="network-hover" class="network-hover" role="status">Choose a topic. See what connects.</div>${networkSVG(Network, { focus: mapFocus, expanded: mapExpanded, rowsById: byid, esc, shortCategory })}<div class="network-legend"><span><i></i> Topics</span><span><i class="sky"></i> Connected thoughts</span><span>Stronger line = more paired conversations</span></div></div><aside class="network-detail" id="network-detail">${mapDetail()}</aside></div>`;
}
function mapDetail() {
  const node = Network.nodes.find((n) => n.id === mapFocus);
  if (!node)
    return `<span class="eyebrow">A LIVING MAP</span><h3>Start anywhere.</h3><p class="small">Each point is a real category in your archive. The lines come from conversations carrying both topics.</p><div class="network-suggestion">${Network.nodes
      .slice(0, 4)
      .map(
        (n) =>
          `<button class="text-btn" data-map-focus="${esc(n.id)}">${esc(shortCategory(n.category))} <span class="muted">${n.conversation_count}</span> ↗</button>`,
      )
      .join("")}</div>`;
  const t = topics.find((t) => t.category === mapFocus),
    trend = Trends.topics.find((t) => t.category === mapFocus),
    topYears = t.years
      .map((y) => [y, t.rows.filter((r) => r.year === y).length])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  return `<span class="eyebrow green">${esc(trend?.trend || "Stable")} · TOPIC IN FOCUS</span><h3>${esc(node.category)}</h3><p class="small">${t.count} conversations · ${compact(t.messages)} messages · ${t.months} active months</p><p class="small">Top years: ${topYears.map(([y, n]) => y + " (" + n + ")").join(" · ")}<br>${trend.recent_activity} recent conversations · last ${dateLabel(t.latest)}</p><div class="topic-chips">${
    node.related
      .slice(0, 4)
      .map(
        (r) =>
          `<button data-map-focus="${esc(r.category)}">${esc(shortCategory(r.category))} · ${r.weight}</button>`,
      )
      .join("") ||
    '<span class="small muted">No paired categories in this metadata.</span>'
  }</div><div class="actions"><button class="quiet small" data-map-expand="true">${mapExpanded ? "Collapse" : "Expand"} conversations</button><button class="text-btn small" data-topic="${esc(node.category)}">View all conversations ↗</button></div><div class="map-conversations">${node.representative_conversations
    .slice(0, mapLimit)
    .map((id) => {
      const r = byid.get(id);
      return `<article><small>${dateLabel(r.date)}</small><button class="title-button private-title" data-detail="${r.id}">${esc(r.title)}</button></article>`;
    })
    .join(
      "",
    )}</div>${mapLimit < Math.min(20, t.count) ? '<button class="text-btn small" data-map-more="true">Show more conversations ↗</button>' : ""}`;
}
async function loadNetwork() {
  if (Network) return;
  if (!networkPromise)
    networkPromise = fetch("data/topic-network.json")
      .then((r) => {
        if (!r.ok) throw Error("Memory Map could not load");
        return r.json();
      })
      .then((data) => (Network = data));
  try {
    await networkPromise;
    if (view === "topics" && !topicChoice) renderNetwork();
  } catch (e) {
    networkPromise = null;
    if ($("network-content"))
      $("network-content").innerHTML =
        `<p class="empty">${esc(e.message)}. Reload to try again.</p>`;
  }
}
function renderNetwork() {
  if ($("network-topic-count") && Network)
    $("network-topic-count").textContent = Network.nodes.length + " topics";
  if ($("network-content") && Network)
    $("network-content").innerHTML = networkContents();
}
function highlightNetwork(category) {
  if (!Network || !$("network-content")) return;
  const related = new Set([
    category,
    ...Network.edges
      .filter((e) => e.source === category || e.target === category)
      .flatMap((e) => [e.source, e.target]),
  ]);
  document
    .querySelectorAll(".category-node")
    .forEach((n) =>
      n.classList.toggle(
        "hover-dim",
        !!category && !related.has(n.dataset.mapFocus),
      ),
    );
  const n = Network.nodes.find((n) => n.id === category);
  if ($("network-hover"))
    $("network-hover").textContent = n
      ? `${n.category} · ${n.conversation_count} conversations · ${n.related.length} related topics`
      : "Choose a topic. See what connects.";
}
function categoryArchive(t) {
  return `${section("The conversations", "Every conversation in this topic, right here.")}<div class="category-controls"><label>Search within category<input id="category-query" value="${esc(categoryFilter.q)}" placeholder="Title, tag, or user-message content…"></label><label>Year<select id="category-year">${option("", "All years", categoryFilter.year)}${t.years.map((y) => option(y, y, categoryFilter.year)).join("")}</select></label><label>Sort<select id="category-sort">${[
    ["newest", "Newest"],
    ["oldest", "Oldest"],
    ["messages", "Most messages"],
    ["words", "Most words"],
  ]
    .map(([v, l]) => option(v, l, categoryFilter.sort))
    .join(
      "",
    )}</select></label></div><div id="category-count" class="small muted" aria-live="polite"></div><div id="category-conversations"></div><div id="category-pagination" class="pagination"></div>`;
}
async function applyCategoryList() {
  const revision = ++categoryRevision,
    t = topics.find((t) => t.category === topicChoice);
  if (!t || !$("category-conversations")) return;
  try {
    if (categoryFilter.q)
      $("category-count").textContent = "Following the thread…";
    const indices = await indexedSearch(categoryFilter.q),
      ids = indices === null ? null : new Set(indices.map((i) => R[i].id));
    if (
      revision !== categoryRevision ||
      view !== "topics" ||
      topicChoice !== t.category ||
      !$("category-conversations")
    )
      return;
    const rs = t.rows.filter(
      (r) =>
        (!ids || ids.has(r.id)) &&
        (!categoryFilter.year || r.year === +categoryFilter.year),
    );
    rs.sort((a, b) =>
      categoryFilter.sort === "messages"
        ? b.message_count - a.message_count
        : categoryFilter.sort === "words"
          ? b.word_count - a.word_count
          : categoryFilter.sort === "oldest"
            ? Date.parse(a.create_date) - Date.parse(b.create_date)
            : Date.parse(b.create_date) - Date.parse(a.create_date),
    );
    const pages = Math.max(1, Math.ceil(rs.length / 12));
    categoryPage = Math.min(Math.max(0, categoryPage), pages - 1);
    $("category-count").textContent = `${rs.length} / ${t.count} conversations`;
    $("category-conversations").innerHTML =
      rs
        .slice(categoryPage * 12, (categoryPage + 1) * 12)
        .map((r) => editorialConversation(r))
        .join("") ||
      '<p class="empty">No conversations match this search and year.</p>';
    $("category-pagination").innerHTML =
      `<span>Page ${categoryPage + 1} of ${pages} · 12 per page</span><div class="actions" style="margin:0"><button data-category-page="-1" ${categoryPage === 0 ? "disabled" : ""}>← Previous</button><button data-category-page="1" ${categoryPage + 1 >= pages ? "disabled" : ""}>Next →</button></div>`;
  } catch (e) {
    if ($("category-conversations"))
      $("category-conversations").innerHTML =
        `<p class="empty">${esc(e.message)}</p>`;
  }
}
function showEra(i) {
  const e = eraData[i];
  $("detail-body").innerHTML =
    `<span class="eyebrow violet">CHAPTER ${i + 1}</span><h2>${esc(e.name)}</h2><p>${dateLabel(e.first)} — ${dateLabel(e.latest)}</p><p class="small">${e.rows.length} conversations · ${fmt(total(e.rows, "message_count"))} messages</p><div class="topic-chips">${e.top.map((t) => `<button data-topic="${esc(t.category)}">${esc(shortCategory(t.category))} · ${t.count}</button>`).join("")}</div><div class="dialog-list">${[
      ...e.rows,
    ]
      .sort((a, b) => score(b) - score(a))
      .slice(0, 6)
      .map((r) => editorialConversation(r))
      .join(
        "",
      )}</div><div class="actions"><button class="primary" data-era="${i}">Explore all conversations in this era ↗</button></div>`;
  openDialog();
}
document.addEventListener("pointerover", (e) => {
  const n = e.target.closest?.(".category-node");
  if (n) highlightNetwork(n.dataset.mapFocus);
});
document.addEventListener("pointerout", (e) => {
  const n = e.target.closest?.(".category-node");
  if (n && !n.contains(e.relatedTarget)) highlightNetwork("");
});
document.addEventListener("focusin", (e) => {
  if (e.target.matches(".category-node"))
    highlightNetwork(e.target.dataset.mapFocus);
});
document.addEventListener("focusout", (e) => {
  if (e.target.matches(".category-node")) highlightNetwork("");
});

async function init() {
  try {
    [R, A, D, V21, Trends] = await Promise.all(
      [
        "conversations-index.json",
        "analytics.json",
        "discovery.json",
        "category-refinements.json",
        "dormant-topics.json",
      ].map(async (f) => {
        const r = await fetch("data/" + f);
        if (!r.ok) throw Error(`${f}: ${r.status}`);
        return r.json();
      }),
    );
    const expected = {
      total_conversations: R.length,
      total_messages: total(R, "message_count"),
      user_messages: total(R, "user_message_count"),
      assistant_messages: total(R, "assistant_message_count"),
      total_words: total(R, "word_count"),
      active_days: Object.keys(D.day_conversations).length,
    };
    if (new Set(R.map((r) => r.id)).size !== R.length)
      throw Error("Duplicate conversation IDs");
    for (const [k, v] of Object.entries(expected))
      if (A.summary[k] !== v) throw Error(`Archive total mismatch: ${k}`);
    R = R.map((r) => ({
      ...r,
      category: V21.primary_overrides[r.id] || r.category,
    }));
    Object.assign(A, V21.category_analytics);
    A.methods.classification +=
      " V2.1 refines only Miscellaneous with audited local metadata rules; original records remain unchanged.";
    byid = new Map(R.map((r) => [r.id, r]));
    topics = topicStats(R);
    eraData = eras(R);
    years = Object.keys(A.by_year).filter(
      (y) => A.by_year[y].conversations > 0,
    );
    heatYear = timelineYear = years.at(-1);
    randomId = randomPick();
    forgottenId = randomPick("forgotten");
    $("footer-period").textContent =
      `${dateLabel(A.summary.first_conversation)} — ${dateLabel(A.summary.latest_conversation)}`;
    render();
    document.body.dataset.ready = "true";
  } catch (e) {
    $("main").innerHTML =
      `<div class="error"><h2>Your archive could not load.</h2><p>${esc(e.message)}</p><p>Launch using Baslat.command and reload. The verified V1 data is required.</p></div>`;
    console.error(e);
  }
}
init();
