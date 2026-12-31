// Full-screen in-app camera. Every tap of the shutter saves straight to the
// current item; "Next item" starts a new item without leaving the camera.

const MAX_EDGE = 1600;

// mode 'shoot': Done / Next item (keeps going across items).
// mode 'item': Exit (discards this session's shots) / Done (keeps them), for one listing.
export async function openCamera({ mode = 'shoot', getItem, saveShot, saveTitle, nextItem, discardShots, onClose, toast }) {
  const el = document.createElement('div');
  el.className = 'cam';
  el.innerHTML = `
    <video playsinline muted autoplay></video>
    <div class="cam-flash"></div>
    <label class="cam-top"><input class="cam-title" placeholder="Title" autocomplete="off" enterkeyhint="done" maxlength="255">
      <span class="cam-meta"><b class="cam-sku"></b><span class="cam-count"></span></span></label>
    <div class="cam-strip"></div>
    <div class="cam-bottom">${mode === 'item' ? `
      <button class="cam-btn" data-a="exit">Exit</button>
      <button class="cam-shutter" aria-label="Take photo"></button>
      <button class="cam-btn orange" data-a="done">Done</button>` : `
      <button class="cam-btn" data-a="done">Done</button>
      <button class="cam-shutter" aria-label="Take photo"></button>
      <button class="cam-btn orange" data-a="next">Next item ›</button>`}
    </div>`;
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';

  const video = el.querySelector('video');
  const strip = el.querySelector('.cam-strip');
  let stream;
  let queue = Promise.resolve();
  let thumbs = [];
  let taken = 0;

  const titleIn = el.querySelector('.cam-title');
  let titleTimer;
  // Title saves go through the same queue as photos so they never overwrite each other.
  const flushTitle = async () => {
    clearTimeout(titleTimer);
    const v = titleIn.value;
    queue = queue.then(() => saveTitle?.(v)).catch(() => {});
    await queue;
  };
  titleIn.addEventListener('input', () => { clearTimeout(titleTimer); titleTimer = setTimeout(flushTitle, 400); });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleIn.blur(); });
  titleIn.addEventListener('blur', flushTitle);
  const onHide = () => { if (document.hidden) flushTitle(); };
  document.addEventListener('visibilitychange', onHide);

  const label = () => {
    const it = getItem();
    if (document.activeElement !== titleIn) titleIn.value = it.title || '';
    el.querySelector('.cam-sku').textContent = it.sku;
    el.querySelector('.cam-count').textContent = `${it.photos.length} photo${it.photos.length === 1 ? '' : 's'}`;
  };

  const close = async (reason = 'done') => {
    document.removeEventListener('visibilitychange', onHide);
    await flushTitle();
    await queue;
    stream?.getTracks().forEach((t) => t.stop());
    thumbs.forEach((u) => URL.revokeObjectURL(u));
    document.body.style.overflow = '';
    el.remove();
    onClose(reason);
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3024 }, height: { ideal: 4032 } },
    });
    video.srcObject = stream;
    await video.play().catch(() => {});
  } catch (e) {
    toast('Camera not available. Allow camera access, or use Library.');
    await close();
    return false;
  }

  label();

  const shoot = () => {
    if (!video.videoWidth) return;
    const w0 = video.videoWidth, h0 = video.videoHeight;
    const scale = Math.min(1, MAX_EDGE / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * scale);
    c.height = Math.round(h0 * scale);
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
    navigator.vibrate?.(25);
    const f = el.querySelector('.cam-flash');
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');

    queue = queue.then(async () => {
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      await saveShot(blob);
      taken++;
      const u = URL.createObjectURL(blob);
      thumbs.push(u);
      strip.insertAdjacentHTML('beforeend', `<img src="${u}" alt="">`);
      strip.scrollLeft = strip.scrollWidth;
      label();
    }).catch((err) => toast('Could not save photo: ' + err.message));
  };

  el.querySelector('.cam-shutter').onclick = shoot;
  el.querySelector('[data-a="done"]').onclick = () => close('done');
  el.querySelector('[data-a="exit"]')?.addEventListener('click', async () => {
    await queue;
    if (taken && !confirm(`Discard the ${taken} photo${taken === 1 ? '' : 's'} you just took?`)) return;
    if (taken) await discardShots(taken);
    await close('exit');
  });
  el.querySelector('[data-a="next"]')?.addEventListener('click', async () => {
    await queue;
    if (!getItem().photos.length) { toast('Take a photo of this item first'); return; }
    await flushTitle();
    titleIn.blur();
    await nextItem();
    thumbs.forEach((u) => URL.revokeObjectURL(u));
    thumbs = [];
    strip.innerHTML = '';
    label();
    toast(`Now shooting ${getItem().sku}`);
  });
  return true;
}
