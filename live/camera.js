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

  // The preview takes the shape of the camera's picture, so nothing is cut off. Fires again if the phone is turned.
  const fit = () => { if (video.videoWidth) box.style.setProperty('--ar', video.videoWidth / video.videoHeight); };
  video.addEventListener('loadedmetadata', fit);
  video.addEventListener('resize', fit);

  const open = async (size) => {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, resizeMode: { ideal: 'none' }, ...size },
    });
    // The page may have been left while the permission prompt was showing.
    if (stopped) { s.getTracks().forEach((t) => t.stop()); return false; }
    release();
    stream = s;
    return true;
  };
  const show = async () => { video.srcObject = stream; await video.play().catch(() => {}); };
  // Held upright, a phone should give a tall picture. A wide one is sideways or cut from the real frame.
  const sideways = () => matchMedia('(pointer: coarse) and (orientation: portrait)').matches && video.videoWidth > video.videoHeight;

  const start = async () => {
    // Only a height: asking for a width too sets a shape, and phones may crop the picture to match it.
    if (!live() && !await open({ height: { ideal: 3024 } })) return;
    await show();
    if (!sideways()) return;
    await new Promise((r) => setTimeout(r, 400)); // the size can take a moment to settle after a turn
    if (stopped || !sideways()) return;
    release(); // iPhones run one camera request at a time
    if (await open({ width: { ideal: 3024 }, height: { ideal: 4032 } })) await show();
  };
  const run = () => start().catch((e) => { if (!stopped) onError(e); });

  // Phones can end or pause the camera while the app is in the background.
  const onShow = () => { if (!document.hidden && video.srcObject) live() ? video.play().catch(() => {}) : run(); };
  document.addEventListener('visibilitychange', onShow);

  box.querySelector('.cam-shutter').onclick = () => {
    if (!video.videoWidth || stopped) return;
    const w = video.videoWidth, h = video.videoHeight; // the whole picture, same as the preview
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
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
