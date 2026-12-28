import { mountThreadTimeline } from "../ui/thread-timeline/index.js";

const steps = [
  { conversation: "Conversation 1", draft: "Draft 1" },
  { conversation: "Conversation 2" },
  { conversation: "Conversation 3", draft: "Draft 2" },
  { conversation: "Conversation 4" },
  { conversation: "Conversation 5", draft: "Draft 3" },
  { conversation: "Conversation 6" },
];

function simpleMark(kind, step, document) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", kind === "conversation" ? "20" : "16");
  svg.setAttribute("height", kind === "conversation" ? "20" : "16");
  svg.innerHTML = kind === "conversation"
    ? '<path d="M3 4.5h14v9H9l-4 3v-3H3z"/><path d="M6 8h8m-8 3h5"/>'
    : '<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5V6h3M7.5 9h5m-5 3h5"/>';
  return svg;
}

const timeline = mountThreadTimeline(document.querySelector("#timeline"), {
  steps, conversation: 0, draft: 2, renderMark: simpleMark,
});
timeline.setAppearance("custom");
