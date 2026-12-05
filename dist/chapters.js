export const chapters = [
  {
    id: "reading",
    title: "个人书架",
    en: "Reading",
    color: "#0b20ab",
    light: "#73a3ff",
    desc: "抽出一本书，翻看夹在里面的笔记。",
  },
  {
    id: "works",
    title: "创意工坊",
    en: "Workshop",
    color: "#6407a4",
    light: "#cf9aff",
    desc: "写过的程序，和让它们成形的几个决定。",
  },
  {
    id: "study",
    title: "学习手记",
    en: "Studies",
    color: "#a70954",
    light: "#ff91be",
    desc: "把一次调试、一个疑问，写成能再次读懂的笔记。",
  },
  {
    id: "training",
    title: "健身记录",
    en: "Training",
    color: "#006033",
    transitionInk: "#dc730c",
    light: "#69ebbb",
    desc: "记录路线、节奏，和身体留下的细小反馈。",
  },
];

export const thumbnail = (entry) =>
  entry.thumbnail || `assets/edition/thumbs/${entry.id}.webp`;
export const chapterById = new Map(
  chapters.map((chapter) => [chapter.id, chapter]),
);
export const number = (index) => String(index + 1).padStart(2, "0");
