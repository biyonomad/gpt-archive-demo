/* V2.1 SVG map renderer. Precomputed coordinates and capped expansions; no simulation. */
export function networkSVG(
  network,
  { focus = "", expanded = 0, rowsById, esc, shortCategory },
) {
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n])),
    related = new Set([
      focus,
      ...network.edges
        .filter((e) => e.source === focus || e.target === focus)
        .flatMap((e) => [e.source, e.target]),
    ]);
  // Initial screen shows strongest 40 relationships. Focusing reveals every measured edge for that topic.
  const edges = focus
      ? network.edges.filter((e) => e.source === focus || e.target === focus)
      : [...network.edges].sort((a, b) => b.weight - a.weight).slice(0, 40),
    max = Math.max(...network.edges.map((e) => e.weight), 1);
  const lines = edges
    .map((e) => {
      const a = nodeMap.get(e.source),
        b = nodeMap.get(e.target);
      return `<line class="network-edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${0.5 + 2.5 * Math.sqrt(e.weight / max)}"><title>${esc(shortCategory(a.category))} ↔ ${esc(shortCategory(b.category))}: ${e.weight} co-labeled conversations</title></line>`;
    })
    .join("");
  const nodes = network.nodes
    .map((n, i) => {
      const label = shortCategory(n.category),
        labelBelow = n.y < 290 ? -(n.radius + 13) : n.radius + 20;
      return `<g class="network-node category-node ${focus === n.id ? "focused" : ""} ${focus && !related.has(n.id) ? "unrelated" : ""}" data-map-focus="${esc(n.id)}" role="button" tabindex="0" aria-label="${esc(n.category)}: ${n.conversation_count} conversations"><circle cx="${n.x}" cy="${n.y}" r="${n.radius + 7}" class="node-halo"/><circle cx="${n.x}" cy="${n.y}" r="${n.radius}" class="node-dot tone${i % 3}"/><text x="${n.x}" y="${n.y + labelBelow}" text-anchor="middle">${esc(label)}</text><title>${esc(n.category)} · ${n.conversation_count} conversations · ${n.message_count} messages</title></g>`;
    })
    .join("");
  let conversationNodes = "";
  const chosen = nodeMap.get(focus);
  if (expanded && chosen) {
    const ids = chosen.representative_conversations.slice(
      0,
      Math.min(20, expanded),
    );
    conversationNodes = ids
      .map((id, i) => {
        const angle = (2 * Math.PI * i) / ids.length,
          x = Math.max(34, Math.min(865, chosen.x + 100 * Math.cos(angle))),
          y = Math.max(28, Math.min(570, chosen.y + 90 * Math.sin(angle))),
          r = rowsById.get(id);
        return `<line class="conversation-edge" x1="${chosen.x}" y1="${chosen.y}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><g class="network-node conversation-node" data-detail="${id}" role="button" tabindex="0" aria-label="Conversation ${i + 1}: ${esc(r.title)}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8"/><text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle">${i + 1}</text><title class="private-title">${esc(r.title)} · ${r.date}</title></g>`;
      })
      .join("");
  }
  return `<svg viewBox="0 0 900 610" role="group" aria-label="Memory Map: category nodes connected by actual co-labeled conversations"><g>${lines}${nodes}${conversationNodes}</g></svg>`;
}
