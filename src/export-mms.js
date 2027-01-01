// One-shot MMS export for Monkey Kombat.
//
// SpriteX has no dedicated MMS preset. Its easy share path
// (`triggerDownload` in spriteX/src/main.ts) prefers:
//   1) Android WebView bridge
//   2) Web Share API with File (Android standalone / TWA)
//   3) <a download> fallback
// We reuse that order, broaden (2) to any mobile agent that canShare files,
// and always emit a single JPEG — the most widely accepted MMS image type,
// typically well under carrier size caps (~1 MB, often lower).

const MIME = 'image/jpeg';
const EXT = 'jpg';
const JPEG_QUALITY = 0.82;
const MAX_EDGE = 720;

function isMobileLike() {
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    window.matchMedia('(hover: none) and (pointer: coarse)').matches
  );
}

function isAndroidStandalone() {
  return (
    /Android/i.test(navigator.userAgent) &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches)
  );
}

function stampName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `monkey-kombat-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${EXT}`;
}

function scaleToMaxEdge(sourceCanvas, maxEdge = MAX_EDGE) {
  const sw = sourceCanvas.width || 1;
  const sh = sourceCanvas.height || 1;
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  if (w === sw && h === sh) return sourceCanvas;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  return out;
}

function canvasToJpegBlob(canvas) {
  const sized = scaleToMaxEdge(canvas);
  return new Promise((resolve, reject) => {
    sized.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('JPEG encode failed'))),
      MIME,
      JPEG_QUALITY
    );
  });
}

function gameCanvas() {
  return (
    document.querySelector('#gameRoot canvas:not(#frameHold)') ||
    document.querySelector('#gameRoot canvas') ||
    null
  );
}

async function captureGameJpeg() {
  const canvas = gameCanvas();
  if (!canvas || !canvas.width || !canvas.height) {
    throw new Error('No game canvas to capture');
  }
  // Phaser is configured with preserveDrawingBuffer: true so this readback
  // returns the last presented frame instead of an empty buffer.
  return canvasToJpegBlob(canvas);
}

/** html-to-image cannot rasterize CSS 3D cube walls correctly. Flatten the
 *  stage to the front face for one frame, capture, then restore. */
function flattenSelectForCapture() {
  const stage = document.getElementById('stage');
  const cube = document.getElementById('cube');
  const walls = cube ? Array.from(cube.querySelectorAll('.wall')) : [];
  const restores = [];

  const save = (el) => {
    if (!el) return;
    restores.push({ el, css: el.style.cssText });
  };

  save(stage);
  save(cube);
  walls.forEach(save);

  if (stage) stage.style.perspective = 'none';
  if (cube) {
    cube.style.transition = 'none';
    cube.style.transform = 'none';
  }
  walls.forEach((wall) => {
    const isFront = wall.style.pointerEvents === 'auto';
    if (isFront) {
      wall.style.transform = 'none';
      wall.style.opacity = '1';
      wall.style.visibility = 'visible';
    } else {
      wall.style.visibility = 'hidden';
    }
  });

  return () => {
    restores.forEach(({ el, css }) => {
      el.style.cssText = css;
    });
  };
}

async function captureSelectJpeg() {
  const target =
    document.querySelector('.select-screen') || document.body;
  const restore = flattenSelectForCapture();
  try {
    // Let the flattened layout paint before rasterizing.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const mod = await import(
      'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/+esm'
    );
    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    const blob = await mod.toBlob(target, {
      type: MIME,
      quality: JPEG_QUALITY,
      pixelRatio,
      cacheBust: true,
      // Skip the always-on export chrome so the share shows the roster, not the button.
      filter: (node) =>
        !(node instanceof HTMLElement && node.id === 'exportBtn'),
    });
    if (!blob) throw new Error('Select-screen capture failed');

    // Re-encode through a canvas so the long edge is capped for MMS.
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Capture image decode failed'));
        el.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return canvasToJpegBlob(c);
    } finally {
      URL.revokeObjectURL(url);
    }
  } finally {
    restore();
  }
}

export async function captureMmsJpeg() {
  const inGame =
    document.body.classList.contains('game-active') ||
    document.body.classList.contains('game-booting');
  if (inGame && gameCanvas()) {
    return captureGameJpeg();
  }
  return captureSelectJpeg();
}

async function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

function anchorDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Share or download one JPEG. Returns { mode: 'shared' | 'downloaded' | 'cancelled' }.
 * Mirrors SpriteX triggerDownload, with mobile file-share preferred whenever available.
 */
export async function shareOrDownloadJpeg(blob, filename = stampName()) {
  const file = new File([blob], filename, { type: MIME });

  if (window.Android?.downloadFile) {
    const dataUrl = await blobToDataUrl(blob);
    window.Android.downloadFile(dataUrl, filename, MIME);
    return { mode: 'downloaded', filename, bytes: blob.size, mime: MIME };
  }

  const canTryShare =
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    (isMobileLike() || isAndroidStandalone());

  if (canTryShare) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Monkey Kombat',
        });
        return { mode: 'shared', filename, bytes: blob.size, mime: MIME };
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        return { mode: 'cancelled', filename, bytes: blob.size, mime: MIME };
      }
      console.warn('Share failed, falling back to download:', e);
    }
  }

  const dataUrl = await blobToDataUrl(blob);
  anchorDownload(dataUrl, filename);
  return { mode: 'downloaded', filename, bytes: blob.size, mime: MIME };
}

let busy = false;

/** Capture + share/download with no format options. */
export async function exportMms() {
  if (busy) return { mode: 'busy' };
  busy = true;
  try {
    const blob = await captureMmsJpeg();
    const filename = stampName();
    const result = await shareOrDownloadJpeg(blob, filename);
    return result;
  } finally {
    busy = false;
  }
}

export const MMS_EXPORT = {
  mime: MIME,
  ext: EXT,
  quality: JPEG_QUALITY,
  maxEdge: MAX_EDGE,
};
