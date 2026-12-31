// Live camera that sits inside the item page. Every tap of the shutter hands a JPEG to onShot.

const MAX_EDGE = 1600;
let stream = null; // kept between items when "+ New Item" is pressed, so the camera doesn't restart

const live = () => stream?.getVideoTracks().some((t) => t.readyState === 'live');
function release() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

// Fills `box` with the camera. Resolves to true once it runs, false if it can't.
// Returned stop() waits for photos still being saved; stop(true) keeps the camera warm for the next item.
export function mountCamera(box, { onShot, onClose, onError }) {
  box.innerHTML = `<video playsinline muted autoplay></video><div class="cam-flash"></div>
    <button type="button" class="cam-close" aria-label="Close camera"><img src="assets/camera-close.svg" width="24" height="24" alt=""></button>
    <button type="button" class="cam-shutter" aria-label="Take photo"></button>`;
  const video = box.querySelector('video');
  let stopped = false;
  let queue = Promise.resolve();

  const start = async () => {
    if (!live()) {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3024 }, height: { ideal: 4032 } },
      });
      // The page may have been left while the permission prompt was showing.
      if (stopped) { s.getTracks().forEach((t) => t.stop()); return; }
      release();
      stream = s;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
  };
  const run = () => start().catch((e) => { if (!stopped) onError(e); });

  // Phones can end or pause the camera while the app is in the background.
  const onShow = () => { if (!document.hidden && video.srcObject) live() ? video.play().catch(() => {}) : run(); };
  document.addEventListener('visibilitychange', onShow);

  box.querySelector('.cam-shutter').onclick = () => {
    if (!video.videoWidth || stopped) return;
    // Save exactly what the preview shows: the preview is a centred crop of the camera picture.
    const ratio = video.clientWidth / video.clientHeight;
    const w = Math.min(video.videoWidth, video.videoHeight * ratio), h = w / ratio;
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext('2d').drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height);
    navigator.vibrate?.(25);
    const f = box.querySelector('.cam-flash');
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
    queue = queue.then(async () => onShot(await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))));
  };
  box.querySelector('.cam-close').onclick = () => onClose();

  run();
  return async function stop(keep = false) {
    stopped = true;
    document.removeEventListener('visibilitychange', onShow);
    video.srcObject = null;
    if (!keep) release();
    box.replaceChildren();
    await queue;
  };
}
