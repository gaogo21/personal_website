let serial = 0;

// Keep the form field as the value/validation source; render the menu ourselves.
export function createSelectMenu(select) {
  const id = `studio-select-${++serial}`;
  const label = select.labels?.[0];
  const root = document.createElement('div');
  root.className = 'studio-select';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = id;
  trigger.className = 'studio-select-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', id + '-list');
  const value = document.createElement('span');
  value.className = 'studio-select-value';
  value.id = id + '-value';
  trigger.append(value);
  trigger.insertAdjacentHTML('beforeend', '<svg class="studio-select-arrow" viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  if (label) {
    label.htmlFor = id;
    label.id ||= id + '-label';
    trigger.setAttribute('aria-labelledby', label.id + ' ' + value.id);
  } else trigger.setAttribute('aria-label', select.getAttribute('aria-label') || '选择选项');
  const menu = document.createElement('div');
  menu.className = 'studio-select-menu';
  menu.id = id + '-list';
  menu.setAttribute('role', 'listbox');
  if (label) menu.setAttribute('aria-labelledby', label.id);
  else menu.setAttribute('aria-label', select.getAttribute('aria-label') || '选择选项');
  const popover = typeof menu.showPopover === 'function';
  if (popover) menu.setAttribute('popover', 'manual');
  else menu.hidden = true;
  const error = document.createElement('span');
  error.className = 'studio-select-error';
  error.textContent = '请选择一个选项';
  error.hidden = true;
  error.id = id + '-error';
  error.setAttribute('role', 'alert');
  select.before(root);
  root.append(select, trigger, menu, error);
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  const events = new AbortController();
  const options = { signal: events.signal };
  let open = false, active = -1, items = [], buttons = [], frame = 0, typed = '', typedAt = 0;

  function position() {
    if (!open) return;
    if (!popover) {
      Object.assign(menu.style, { position: 'absolute', left: '0', top: 'calc(100% + 6px)', width: '100%', maxHeight: '280px' });
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const topEdge = viewport?.offsetTop || 0, leftEdge = viewport?.offsetLeft || 0;
    const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
    const below = topEdge + height - rect.bottom - 12, above = rect.top - topEdge - 12;
    const up = below < 230 && above > below;
    const available = Math.max(80, up ? above : below);
    menu.style.width = Math.min(rect.width, width - 16) + 'px';
    menu.style.maxHeight = Math.min(320, available) + 'px';
    const bounds = menu.getBoundingClientRect();
    menu.style.left = Math.max(leftEdge + 8, Math.min(rect.left, leftEdge + width - bounds.width - 8)) + 'px';
    menu.style.top = (up ? Math.max(topEdge + 8, rect.top - bounds.height - 6) : rect.bottom + 6) + 'px';
  }
  function schedulePosition() {
    if (open && !frame) frame = requestAnimationFrame(() => { frame = 0; position(); });
  }
  function setActive(index, reveal = true) {
    active = index;
    buttons.forEach((button, i) => button.classList.toggle('is-active', i === active));
    if (active >= 0 && buttons[active]) {
      trigger.setAttribute('aria-activedescendant', buttons[active].id);
      if (reveal) {
        const button = buttons[active];
        if (button.offsetTop < menu.scrollTop) menu.scrollTop = button.offsetTop;
        else if (button.offsetTop + button.offsetHeight > menu.scrollTop + menu.clientHeight)
          menu.scrollTop = button.offsetTop + button.offsetHeight - menu.clientHeight;
      }
    } else trigger.removeAttribute('aria-activedescendant');
  }
  function close() {
    if (!open) return;
    open = false;
    if (popover && menu.matches(':popover-open')) menu.hidePopover();
    else if (!popover) menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
  }
  function choose(index) {
    if (!items[index] || buttons[index].disabled) return;
    select.value = items[index].value;
    close();
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
    trigger.focus({ preventScroll: true });
  }
  function sync() {
    const disabled = select.matches(':disabled');
    trigger.disabled = disabled;
    trigger.setAttribute('aria-required', String(select.required));
    value.textContent = select.selectedOptions[0]?.textContent || '请选择';
    value.title = value.textContent;
    trigger.classList.toggle('is-placeholder', !select.value);
    if (select.value || !select.required) {
      trigger.removeAttribute('aria-invalid');
      trigger.removeAttribute('aria-describedby');
      error.hidden = true;
    }
    if (disabled) close();
    items = [...select.options];
    buttons = items.map((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.id = id + '-option-' + index;
      button.className = 'studio-select-option';
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(option.selected));
      button.disabled = option.disabled || !option.value;
      const text = document.createElement('span');
      text.textContent = option.textContent;
      button.title = option.textContent;
      button.append(text);
      button.insertAdjacentHTML('beforeend', '<svg class="studio-select-check" viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="m3 8 3 3 7-7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
      button.addEventListener('click', () => choose(index));
      button.addEventListener('pointerenter', () => { if (!button.disabled) setActive(index, false); });
      return button;
    });
    menu.replaceChildren(...buttons);
    if (open) {
      setActive(buttons[select.selectedIndex]?.disabled ? buttons.findIndex(button => !button.disabled) : select.selectedIndex);
      position();
    }
  }
  function show() {
    if (select.matches(':disabled') || open) return;
    sync();
    if (popover) menu.showPopover();
    else menu.hidden = false;
    open = true;
    trigger.setAttribute('aria-expanded', 'true');
    position();
    setActive(buttons[select.selectedIndex]?.disabled ? buttons.findIndex(button => !button.disabled) : select.selectedIndex);
  }
  function move(direction) {
    const enabled = buttons.map((button, i) => !button.disabled ? i : -1).filter(i => i >= 0);
    if (!enabled.length) return;
    const index = enabled.indexOf(active);
    setActive(enabled[Math.max(0, Math.min(enabled.length - 1, index + direction))]);
  }
  trigger.addEventListener('click', () => { if (open) close(); else show(); }, options);
  trigger.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); close(); return;
    }
    if (event.key === 'Tab') { close(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (!open) { show(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') move(event.key === 'ArrowDown' ? 1 : -1);
      else if (event.key === 'Home' || event.key === 'End') {
        const enabled = buttons.map((button, i) => !button.disabled ? i : -1).filter(i => i >= 0);
        setActive(event.key === 'Home' ? enabled[0] : enabled.at(-1));
      } else choose(active);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typed = Date.now() - typedAt > 700 ? event.key : typed + event.key;
      typedAt = Date.now();
      show();
      const index = items.findIndex((option, i) => !buttons[i].disabled && option.textContent.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase()));
      if (index >= 0) setActive(index);
    }
  }, options);
  select.addEventListener('change', sync, options);
  select.addEventListener('invalid', event => {
    event.preventDefault();
    trigger.setAttribute('aria-invalid', 'true');
    trigger.setAttribute('aria-describedby', error.id);
    error.hidden = false;
    trigger.focus({ preventScroll: true });
    show();
  }, options);
  document.addEventListener('pointerdown', event => { if (!root.contains(event.target)) close(); }, options);
  document.addEventListener('focusin', event => { if (!root.contains(event.target)) close(); }, options);
  window.addEventListener('resize', schedulePosition, options);
  window.addEventListener('scroll', schedulePosition, { ...options, capture: true, passive: true });
  const observer = new MutationObserver(sync);
  observer.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected', 'required'] });
  function destroy() {
    close(); observer.disconnect(); events.abort(); cancelAnimationFrame(frame);
  }
  select.closest('dialog')?.addEventListener('close', destroy, { once: true, signal: events.signal });
  sync();
  return { sync, close, destroy, root, trigger, menu };
}
