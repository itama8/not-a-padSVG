import { createStrand } from "./strand.js";
import { gummyFilter, podGraphic } from "./pods.js";

export const appearances = [
  ["moons", "Moons"], ["stars", "Constellation"], ["comets", "Comets"],
  ["pods", "Pods"], ["prism", "Prism"],
];

let nextId = 0;

/**
 * Each step has a conversation label and an optional draft label. Both
 * selections are step indices, or null. Append new steps with update(),
 * keeping the existing steps in order. The host owns the selected content.
 * Custom artwork returns a decorative Node for (kind, step, document).
 * The pending marker receives a null step.
 */
export function mountThreadTimeline(host, {
  steps = [], conversation = steps.length ? 0 : null, draft = null, pending = false,
  label = "Conversation and draft timeline", renderMark, onSelect = () => {},
} = {}) {
  const document = host.ownerDocument;
  const id = `thread-timeline-${++nextId}`;
  const strip = document.createElement("div");
  strip.className = "thread-timeline";
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", label);
  const track = document.createElement("div");
  track.className = "timeline-track";
  const filterId = `${id}-gummy`;
  const strand = createStrand(document, `${id}-glow`, gummyFilter(filterId));
  track.append(strand.svg);
  strip.append(track);
  host.append(strip);

  function setAppearance(appearance) {
    if (appearance === "custom" ? !renderMark : !appearances.some(([key]) => key === appearance)) {
      throw new RangeError(`Unknown timeline appearance: ${appearance}`);
    }
    strip.dataset.appearance = appearance;
  }
  setAppearance("moons");

  function select(kind, index) {
    if (pending) return;
    const current = kind === "conversation" ? conversation : draft;
    if (current === index) {
      strand.play({
        from: index, to: kind === "conversation" ? index : null,
        draft: kind === "draft" ? index : null, replay: true,
      });
      return;
    }
    update({ [kind]: index });
    onSelect({ kind, conversation, draft });
  }

  function marker(kind, step) {
    const mark = document.createElement("span");
    mark.className = kind === "conversation" ? "timeline-node" : "timeline-draft";
    mark.setAttribute("aria-hidden", "true");
    const custom = renderMark?.(kind, step, document);
    if (custom) {
      const artwork = document.createElement("span");
      artwork.className = "timeline-custom-mark";
      artwork.append(custom);
      mark.append(artwork);
    }
    return mark;
  }

  function button(kind, step, index) {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "timeline-control";
    control.dataset.kind = kind;
    control.setAttribute("aria-label", step[kind]);
    control.title = step[kind];
    control.append(marker(kind, step));
    control.addEventListener("click", () => select(kind, index));
    return control;
  }

  function createStep(step, index, entering = false) {
    const element = document.createElement("div");
    element.className = "timeline-step";
    const pod = podGraphic(document, Boolean(step?.draft), index * 13, filterId);
    element.append(pod);
    if (!step) {
      element.classList.add("timeline-pending");
      element.setAttribute("aria-hidden", "true");
      element.append(marker("conversation", null));
      return { element };
    }
    if (entering) element.classList.add("timeline-pod-enter");
    const node = button("conversation", step, index);
    const mark = step.draft ? button("draft", step, index) : null;
    element.append(node);
    if (mark) element.append(mark);
    return { element, node, mark };
  }

  const records = [];
  let ghost;
  function layout() {
    const elements = records.map(record => record.element);
    if (ghost) elements.push(ghost);
    track.style.setProperty("--step-count", elements.length);
    strand.measure(track, elements);
  }

  function reveal(index) {
    const element = index === steps.length ? ghost : records[index]?.element;
    if (!element) return;
    strip.scrollLeft = element.offsetLeft + (element.offsetWidth - strip.clientWidth) / 2;
  }

  function render(nextSteps, entering) {
    const previousCount = records.length;
    for (let index = 0; index < nextSteps.length; index++) {
      if (steps[index] === nextSteps[index] && records[index]) continue;
      const record = createStep(nextSteps[index], index, entering && index >= previousCount);
      if (records[index]) records[index].element.replaceWith(record.element);
      else track.insertBefore(record.element, ghost ?? null);
      records[index] = record;
    }
    for (const record of records.splice(nextSteps.length)) record.element.remove();
    if (pending && !ghost) {
      ghost = createStep(null, nextSteps.length).element;
      track.append(ghost);
    } else if (!pending && ghost) {
      ghost.remove();
      ghost = null;
    }
    strip.dataset.hasDrafts = String(records.some(record => record.mark));
    records.forEach(({ element, node, mark }, index) => {
      element.dataset.shown = String(index === conversation);
      node.setAttribute("aria-pressed", element.dataset.shown);
      node.setAttribute("aria-disabled", String(pending));
      if (mark) {
        element.dataset.target = String(index === draft);
        mark.setAttribute("aria-pressed", element.dataset.target);
        mark.setAttribute("aria-disabled", String(pending));
      }
    });
    layout();
  }

  function update(next = {}) {
    const nextSteps = next.steps ?? steps;
    const previousConversation = conversation;
    const previousDraft = draft;
    const wasPending = pending;
    conversation = next.conversation === undefined ? conversation : next.conversation;
    draft = next.draft === undefined ? draft : next.draft;
    pending = next.pending ?? pending;
    if (!nextSteps[conversation]) conversation = null;
    if (!nextSteps[draft]?.draft) draft = null;

    render(nextSteps, true);
    steps = nextSteps;
    const to = previousConversation !== conversation ? conversation : null;
    const draftTo = previousDraft !== draft ? draft : null;
    if (previousConversation !== conversation || previousDraft !== draft) {
      strand.play({ from: previousConversation, to, draft: draftTo });
    }
    if (pending) reveal(steps.length);
    else if (to !== null || draftTo !== null || wasPending) reveal(to ?? draftTo ?? conversation);
  }

  render(steps, false);
  reveal(pending ? steps.length : conversation);
  const observer = new document.defaultView.ResizeObserver(layout);
  observer.observe(strip);

  return {
    update, setAppearance,
    destroy() {
      observer.disconnect();
      strand.destroy();
      strip.remove();
    },
  };
}
