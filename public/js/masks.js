export const OUTLINE_PAD_RATIO = 0.02;

export function loadImageFromSvgString(svgStr) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function parseFallbackViewBox(svgEl) {
  const vbAttr = svgEl.getAttribute('viewBox');
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
  }
  const w = parseFloat(svgEl.getAttribute('width')) || 100;
  const h = parseFloat(svgEl.getAttribute('height')) || 100;
  return { x: 0, y: 0, width: w, height: h };
}

function measureSvgTightBounds(svgEl) {
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  host.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  host.style.cssText =
    'position:fixed;left:-99999px;top:-99999px;width:1000px;height:1000px;visibility:hidden;pointer-events:none;';
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  for (const child of Array.from(svgEl.childNodes)) {
    g.appendChild(document.importNode(child, true));
  }
  host.appendChild(g);
  document.body.appendChild(host);

  let bbox = null;
  try {
    const b = g.getBBox();
    if (b && b.width > 0 && b.height > 0 && Number.isFinite(b.x) && Number.isFinite(b.y)) {
      bbox = { x: b.x, y: b.y, width: b.width, height: b.height };
    }
  } catch {
    bbox = null;
  } finally {
    host.remove();
  }
  return bbox || parseFallbackViewBox(svgEl);
}

export function serializeSvgRegion(svgEl, x, y, w, h, outW, outH, outlineOnly = false) {
  const clone = svgEl.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  clone.setAttribute('width', String(outW));
  clone.setAttribute('height', String(outH));
  clone.setAttribute('preserveAspectRatio', 'none');

  if (outlineOnly) {
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.textContent =
      '* { fill: none !important; stroke: rgba(255, 255, 255, 0.8) !important; stroke-width: 2px !important; vector-effect: non-scaling-stroke !important; }';
    clone.appendChild(styleEl);
  }

  return new XMLSerializer().serializeToString(clone);
}

export async function fetchMasksManifest() {
  const res = await fetch('masks/manifest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Manifest missing');
  const data = await res.json();
  return Array.isArray(data.masks) ? data.masks : [];
}

export async function loadMaskEntry(entry) {
  const res = await fetch(entry.file, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Failed to fetch ${entry.file}`);
  const svgText = await res.text();
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error(`Invalid SVG: ${entry.file}`);
  }

  const vb = measureSvgTightBounds(svgEl);
  const aspect = vb.width / vb.height;

  const maxPreview = 1400;
  const previewW = aspect >= 1 ? maxPreview : Math.max(1, Math.round(maxPreview * aspect));
  const previewH = aspect >= 1 ? Math.max(1, Math.round(maxPreview / aspect)) : maxPreview;

  const padX = vb.width * OUTLINE_PAD_RATIO;
  const padY = vb.height * OUTLINE_PAD_RATIO;

  const [previewImg, outlineImg] = await Promise.all([
    loadImageFromSvgString(
      serializeSvgRegion(svgEl, vb.x, vb.y, vb.width, vb.height, previewW, previewH, false)
    ),
    loadImageFromSvgString(
      serializeSvgRegion(
        svgEl,
        vb.x - padX,
        vb.y - padY,
        vb.width + padX * 2,
        vb.height + padY * 2,
        previewW,
        previewH,
        true
      )
    ),
  ]);

  const rawFile = entry.file.split('/').pop() || 'mask';
  let decodedFile = rawFile;
  try {
    decodedFile = decodeURIComponent(rawFile);
  } catch {
    decodedFile = rawFile;
  }
  const slug = decodedFile.replace(/\.svg$/i, '');

  return {
    name: entry.name,
    slug,
    svgEl,
    vb,
    aspect,
    previewImg,
    outlineImg,
  };
}