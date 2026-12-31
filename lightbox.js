// Full-screen photo viewer. Swipe (or use the arrow keys) to move between photos.
// photos: [{ id, src }]. onDelete(id) asks first and resolves to true if the photo was deleted.
// Returns close().
export function openLightbox(photos, startId, onDelete) {
  photos = [...photos];
  let at = Math.max(0, photos.findIndex((p) => p.id === startId));
  const box = document.createElement('dialog');
  box.className = 'lb';
  box.setAttribute('aria-label', 'Photos');
  box.innerHTML = `
    <div class="lb-top"><button type="button" class="lb-close" aria-label="Close"><img src="assets/camera-close.svg" width="28" height="28" alt=""></button>
      <span class="lb-count" role="status"></span></div>
    <div class="lb-mid"><div class="lb-track"></div>
      <button type="button" class="lb-arrow prev" aria-label="Previous photo">‹</button>
      <button type="button" class="lb-arrow next" aria-label="Next photo">›</button></div>
    <div class="lb-foot"><button type="button" class="btn danger lb-del">Delete photo</button></div>`;
  const $ = (sel) => box.querySelector(sel);
  const track = $('.lb-track');
  track.append(...photos.map((p, i) => {
    const slide = document.createElement('div');
    slide.className = 'lb-slide';
    const img = document.createElement('img');
    if (p.src) img.src = p.src;
    img.alt = `Photo ${i + 1}`;
    slide.append(img);
    return slide;
  }));

  const label = () => {
    $('.lb-count').textContent = `${at + 1} / ${photos.length}`;
    $('.prev').hidden = at === 0;
    $('.next').hidden = at === photos.length - 1;
  };
  const show = (i, behavior = 'instant') => {
    if (!photos[i]) return;
    track.scrollTo({ left: i * track.clientWidth, behavior });
    if (behavior === 'instant') { at = i; label(); }
  };
  const reshow = () => show(at); // the phone was turned
  const close = () => box.close();

  track.addEventListener('scroll', () => {
    const i = Math.min(photos.length - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
    if (i !== at) { at = i; label(); }
  }, { passive: true });
  $('.prev').onclick = () => show(at - 1, 'smooth');
  $('.next').onclick = () => show(at + 1, 'smooth');
  // On the document, because focus is lost when an arrow button hides at either end.
  const onKey = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); show(at + step, 'smooth'); }
  };
  $('.lb-close').onclick = close;
  $('.lb-del').onclick = async (e) => {
    const btn = e.currentTarget, { id } = photos[at];
    btn.disabled = true;
    try {
      if (!await onDelete(id)) return;
      const i = photos.findIndex((p) => p.id === id);
      photos.splice(i, 1);
      track.children[i].remove();
      if (!photos.length) return close();
      show(Math.min(i, photos.length - 1));
    } finally { btn.disabled = false; }
  };
  box.addEventListener('close', () => {
    window.removeEventListener('resize', reshow);
    document.removeEventListener('keydown', onKey);
    box.remove();
  });

  document.body.append(box);
  box.showModal();
  window.addEventListener('resize', reshow);
  document.addEventListener('keydown', onKey);
  show(at);
  return close;
}
