// Address and display text are separate: the document stores a link mark on text.
export function linkDetails(editor) {
  const { selection, doc } = editor.state;
  const { from, to, $from } = selection;
  const ranges = [];
  $from.parent.forEach((node, offset) => {
    const href = node.marks.find(mark => mark.type.name === 'link')?.attrs.href;
    if (!href || !node.isText) return;
    const start = $from.start() + offset;
    const previous = ranges.at(-1);
    if (previous?.to === start && previous.href === href) previous.to += node.nodeSize;
    else ranges.push({ from: start, to: start + node.nodeSize, href });
  });
  const candidates = ranges.filter(range => range.from <= from && range.to >= to && (from < range.to || from === to));
  const activeHref = editor.getAttributes('link').href;
  const existing = candidates.find(range => range.href === activeHref) || candidates.find(range => from < range.to) || candidates[0];
  return existing
    ? { href: existing.href, text: doc.textBetween(existing.from, existing.to, ' '), existing: true }
    : { href: '', text: doc.textBetween(from, to, ' '), existing: false };
}

export function applyEditorLink(editor, chain, address, name, validate) {
  const href = validate(address.trim());
  if (!href) throw new Error('请输入有效的 HTTP、HTTPS 链接、本站公开路径或本页锚点。');
  const requested = name.trim().normalize('NFC');
  if (Array.from(requested).length > 2048) throw new Error('链接显示名称不能超过 2048 个字符。');
  return chain().extendMarkRange('link').command(({ tr }) => {
    const { from, to, $from, $to } = tr.selection;
    if (!$from.parent.inlineContent || $from.parent.type.name === 'codeBlock')
      throw new Error('请在正文段落中插入链接。');
    const original = tr.doc.textBetween(from, to, ' ');
    const label = requested || href;
    const mark = editor.schema.marks.link.create({ href });
    if (original === label && from !== to) {
      tr.addMark(from, to, mark); // Keep bold, colour and other existing text marks.
    } else {
      if (!$from.sameParent($to)) throw new Error('重命名链接时，请在同一段落中选择文字。');
      const marks = (tr.storedMarks || $from.marks()).filter(mark => mark.type.name !== 'link');
      tr.insertText(label, from, to);
      tr.addMark(from, from + label.length, mark);
      tr.setStoredMarks(marks);
    }
    return true;
  }).run();
}
