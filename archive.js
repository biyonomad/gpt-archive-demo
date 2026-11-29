"use strict";

const conversations = [
  { title: "Plan a library display", messages: [
    { role: "Reader", text: "Suggest a theme for a display of picture books about the weather." },
    { role: "Assistant", text: "Use the theme Cloud Watch and group the books by what happens in the sky." },
  ] },
  { title: "Draft a workshop checklist", messages: [
    { role: "Reader", text: "What should be on a checklist for a paper-folding workshop?" },
    { role: "Assistant", text: "Prepare paper, a large sample and a clear space for each participant." },
  ] },
];

function search(query) {
  const needle = query.trim().toLowerCase();
  return conversations.filter(({ title, messages }) =>
    title.toLowerCase().includes(needle) ||
    messages.some(({ text }) => text.toLowerCase().includes(needle))
  );
}

if (typeof module === "object" && module.exports) {
  module.exports = { search };
} else {
  const queryInput = document.querySelector("#query");
  const results = document.querySelector("#results");
  const count = document.querySelector("#count");
  function render() {
    const matches = search(queryInput.value);
    count.textContent = matches.length === 1 ? "1 conversation" : `${matches.length} conversations`;
    results.replaceChildren(...matches.map(({ title, messages }) => {
      const item = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = title;
      item.append(summary);
      for (const { role, text } of messages) {
        const message = document.createElement("p");
        message.textContent = `${role}: ${text}`;
        item.append(message);
      }
      return item;
    }));
  }
  queryInput.addEventListener("input", render);
  render();
}
