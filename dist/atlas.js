import { chapters, entryById, inChapter, thumbnail } from "./content.js";

export function artwork(entry, small = false) {
  return `<img src="${small ? thumbnail(entry) : entry.image}" alt="" draggable="false" decoding="async" loading="${small ? "eager" : "lazy"}">`;
}

// Positions are exhibition coordinates. The same buttons stay on the table in both views.
const constellations = [
  { x: 0.202, y: 0.355, rx: 0.152, ry: 0.176, phase: 2.65, ink: "#aec5fe" },
  { x: 0.762, y: 0.247, rx: 0.173, ry: 0.168, phase: -0.6, ink: "#bbbcff" },
  { x: 0.245, y: 0.74, rx: 0.169, ry: 0.157, phase: 1.16, ink: "#a8e8e7" },
  { x: 0.789, y: 0.732, rx: 0.149, ry: 0.174, phase: -1.25, ink: "#d3df9a" },
];

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createData() {
  const random = seeded(260914);
  return constellations.map((hub, i) => {
    const items =
      chapters[i].id === "reading"
        ? ["hackers", "design", "zen", "meditations", "thinking"]
            .map((id) => entryById.get(id))
            .filter(Boolean)
        : inChapter(chapters[i].id);
    const ends = Array.from({ length: 27 + i * 2 }, (_, j) => {
      const angle =
        (j * Math.PI * 2) / (27 + i * 2) + hub.phase + (random() - 0.5) * 0.22;
      const length = 0.38 + random() * 0.65;
      return {
        x: hub.x + Math.cos(angle) * length * hub.rx,
        y: hub.y + Math.sin(angle) * length * hub.ry,
        bright: random(),
        join: random(),
      };
    });
    const leaves = items.map((entry, j) => {
      const angle = hub.phase + j * ((2 * Math.PI) / items.length);
      return {
        entry,
        x: hub.x + Math.cos(angle) * hub.rx * 0.8,
        y: hub.y + Math.sin(angle) * hub.ry * 0.86,
      };
    });
    return { ...hub, ends, leaves, chapter: chapters[i] };
  });
}

export const plot = createData();
