// Drag and drop for the .ph thumbnails inside `box`. By touch: hold briefly, then drag, so a quick
// swipe still scrolls. By mouse: just drag. Calls onDrop with the new order of data-pid values.
const HOLD_MS = 220, SLOP = 8, EDGE = 48;

export function sortable(box, onDrop) {
  const state = { active: false };
  let el = null, ghost, timer, raf, x0, y0, x, y, before;

  const begin = () => {
    clearTimeout(timer);
    state.active = true;
    before = order().join();
    const r = el.getBoundingClientRect();
    ghost = el.cloneNode(true);
    ghost.classList.add('ghost');
    Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    document.body.appendChild(ghost);
    el.classList.add('lifted');
    x0 = x; y0 = y;
    navigator.vibrate?.(15);
    tick();
  };
  const order = () => [...box.querySelectorAll('.ph')].map((p) => p.dataset.pid);

  const place = () => {
    ghost.style.transform = `translate(${x - x0}px, ${y - y0}px) scale(1.08)`;
    const r = box.getBoundingClientRect();
    // In the single row, only the sideways position counts.
    const hitY = box.classList.contains('strip') ? r.top + r.height / 2 : y;
    const over = document.elementFromPoint(Math.min(Math.max(x, r.left + 2), r.right - 2), hitY)?.closest('.ph');
    if (!over || over === el || over.parentNode !== box) return;
    // Move the neighbours, never the touched photo itself, so the touch keeps its target.
    const forward = el.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
    while (el[forward ? 'previousElementSibling' : 'nextElementSibling'] !== over) {
      if (forward) box.insertBefore(el.nextElementSibling, el); else box.insertBefore(el.previousElementSibling, el.nextElementSibling);
    }
  };
  // Runs every frame while dragging, so the row keeps scrolling when a photo is held at its edge.
  const tick = () => {
    if (!box.isConnected) return end(false); // the page was left mid-drag
    const r = box.getBoundingClientRect();
    if (x < r.left + EDGE) box.scrollLeft -= 7; else if (x > r.right - EDGE) box.scrollLeft += 7;
    place();
    raf = requestAnimationFrame(tick);
  };

  const press = (target, px, py) => {
    if (state.active || target.closest('.ph-x')) return false;
    el = target.closest('.ph');
    x = x0 = px; y = y0 = py;
    return !!el;
  };
  const end = (drop) => {
    clearTimeout(timer);
    if (state.active) {
      state.active = false;
      cancelAnimationFrame(raf);
      ghost.remove();
      el.classList.remove('lifted');
      const now = order();
      if (drop && now.join() !== before) onDrop(now); else onDrop(before.split(','));
    }
    el = null;
  };
  const far = () => Math.hypot(x - x0, y - y0) > SLOP;

  box.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) return end(false);
    if (press(e.target, e.touches[0].clientX, e.touches[0].clientY)) timer = setTimeout(begin, HOLD_MS);
  }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    if (!el) return;
    x = e.touches[0].clientX; y = e.touches[0].clientY;
    if (state.active) e.preventDefault(); // stops the page and the row from scrolling
    else if (far()) end(false);
  }, { passive: false });
  box.addEventListener('touchend', (e) => { if (state.active) e.preventDefault(); end(true); });
  box.addEventListener('touchcancel', () => end(false));
  box.addEventListener('contextmenu', (e) => { if (el) e.preventDefault(); });

  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button || !press(e.target, e.clientX, e.clientY)) return;
    e.preventDefault();
    const move = (m) => { x = m.clientX; y = m.clientY; if (!state.active && far()) begin(); };
    const up = (u) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      end(u.type === 'pointerup');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  return state;
}
