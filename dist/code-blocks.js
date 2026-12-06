import { highlightReadingCode } from './reading-code.bundle.js';

const mounted = new WeakSet();

// ProseMirror combines nested Lowlight scopes on each text segment. Use the
// same flat classes so overlapping scopes receive the editor's exact palette.
function flattenScopes(root) {
  for (const code of root.querySelectorAll('.reading-code pre code')) {
    if (!code.querySelector('span span')) continue;
    const doc = code.ownerDocument;
    const fragment = doc.createDocumentFragment();
    function append(node, classes) {
      if (node.nodeType === 3) {
        const text = doc.createTextNode(node.nodeValue);
        if (!classes.length) fragment.append(text);
        else {
          const span = doc.createElement('span');
          span.className = [...new Set(classes)].join(' ');
          span.append(text);
          fragment.append(span);
        }
      } else for (const child of node.childNodes) append(child, [...classes, ...node.classList]);
    }
    for (const child of code.childNodes) append(child, []);
    code.replaceChildren(fragment);
  }
}

export async function copyCode(text, doc = document) {
  try {
    const clipboard = doc.defaultView?.navigator.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return;
    }
  } catch { /* IP HTTP and sandboxed previews may need the selection fallback. */ }
  const selection = doc.getSelection();
  const ranges = Array.from({ length: selection?.rangeCount || 0 }, (_, i) => selection.getRangeAt(i).cloneRange());
  const active = doc.activeElement;
  const position = { x: doc.defaultView.scrollX, y: doc.defaultView.scrollY };
  const input = doc.createElement('textarea');
  input.value = text;
  input.readOnly = true;
  input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;';
  doc.body.append(input);
  try {
    input.focus({ preventScroll: true });
    input.select();
    if (!doc.execCommand('copy')) throw new Error('复制失败，请选中代码复制');
  } finally {
    input.remove();
    active?.focus?.({ preventScroll: true });
    selection?.removeAllRanges();
    for (const range of ranges) selection?.addRange(range);
    doc.defaultView.scrollTo(position.x, position.y);
  }
}

export function enhanceCodeBlocks(root) {
  highlightReadingCode(root);
  flattenScopes(root);
  if (mounted.has(root)) return;
  mounted.add(root);
  root.addEventListener('click', async event => {
    const button = event.target.closest?.('.code-copy');
    if (!button || !root.contains(button) || button.disabled) return;
    const frame = button.closest('.reading-code');
    const code = frame?.querySelector('pre code');
    if (!code) return;
    event.preventDefault();
    const feedback = frame.querySelector('.code-copy-feedback');
    button.disabled = true;
    try {
      await copyCode(code.textContent, button.ownerDocument);
      feedback.textContent = '已复制';
      button.setAttribute('aria-label', '已复制');
      button.title = '已复制';
    } catch {
      feedback.textContent = '复制失败，请选中代码复制';
    } finally {
      button.disabled = false;
      setTimeout(() => {
        feedback.textContent = '';
        button.setAttribute('aria-label', '复制代码');
        button.title = '复制代码';
      }, 1800);
    }
  });
}
