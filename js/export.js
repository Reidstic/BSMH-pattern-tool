// Export: SVG (vector, screen colours), PNG (1x/2x) and a print PDF
// (vector, brand CMYK values, sized from the zone's pixel size and a ppi).

import { SRGB_ICC_B64 } from './srgb.js';

// shapes: [{ d, hex, cmyk }], bg: { hex, cmyk }
// photos: [{ x, y, w, h, dataURL, jpeg, pw, ph, clip: [d...], canvas }] (see photos.js)
// extras: [{ d, fill: {hex,cmyk} } | { d, stroke: {hex,cmyk}, width }] — text box and text outlines
// radius: rounded canvas corners (0 = square); clear: no background (transparent)
export function toSVG({ W, H, bg, radius = 0, clear = false, shapes, extras = [], photos = [], title = 'BSMH pattern' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<title>${title}</title>` +
    (photos.length ? '<defs>' + photos.map((p, i) => `<clipPath id="photo${i}">${p.clip.map(d => `<path d="${d}"/>`).join('')}</clipPath>`).join('') + '</defs>' : '') +
    (clear ? '' : `<rect width="${W}" height="${H}"${radius > 0 ? ` rx="${radius}" ry="${radius}"` : ''} fill="${bg.hex}"/>`) +
    shapes.map(s => `<path d="${s.d}" fill="${s.hex}"/>`).join('') +
    extras.map(e => (e.stroke ? `<path d="${e.d}" fill="none" stroke="${e.stroke.hex}" stroke-width="${e.width}"/>` : `<path d="${e.d}" fill="${e.fill.hex}"${e.evenodd ? ' fill-rule="evenodd"' : ''}/>`)).join('') +
    photos.map((p, i) => `<image clip-path="url(#photo${i})" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" preserveAspectRatio="none" href="${p.dataURL}" xlink:href="${p.dataURL}"/>`).join('') +
    '</svg>';
}

// The pattern is drawn from SVG; photos are drawn straight onto the canvas,
// clipped to their shapes (more reliable across browsers than images in SVG).
export function toPNG(svg, W, H, scale = 1, photos = []) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.round(W * scale); c.height = Math.round(H * scale);
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      for (const p of photos) {
        ctx.save();
        ctx.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
        const clip = new Path2D();
        for (const d of p.clip) clip.addPath(new Path2D(d));
        ctx.clip(clip);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(p.canvas, p.x, p.y, p.w, p.h);
        ctx.restore();
      }
      c.toBlob(b => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not draw the pattern')); };
    img.src = url;
  });
}

// A rounded rectangle as path data (M, L, A only, like the shapes).
function roundRectPath(W, H, r) {
  return `M${r} 0L${W - r} 0A${r} ${r} 0 0 1 ${W} ${r}L${W} ${H - r}A${r} ${r} 0 0 1 ${W - r} ${H}L${r} ${H}A${r} ${r} 0 0 1 0 ${H - r}L0 ${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

// ---- PDF ----
// Our path data only uses M, L, A (corner fillets, never > 180°) and Z.
function pathToPdf(d, f) {
  const tok = d.match(/[MLAZQC]|-?\d*\.?\d+(?:e-?\d+)?/gi);
  let i = 0, cx = 0, cy = 0, sx = 0, sy = 0, out = '';
  const num = () => +tok[i++];
  while (i < tok.length) {
    const c = tok[i++];
    if (c === 'M') { cx = sx = num(); cy = sy = num(); out += `${f(cx)} ${f(cy)} m\n`; }
    else if (c === 'L') { cx = num(); cy = num(); out += `${f(cx)} ${f(cy)} l\n`; }
    else if (c === 'Z' || c === 'z') { out += 'h\n'; cx = sx; cy = sy; }
    else if (c === 'Q') {
      // quadratic (TrueType outlines) as a cubic
      const qx = num(), qy = num(), x = num(), y = num();
      out += `${f(cx + 2 / 3 * (qx - cx))} ${f(cy + 2 / 3 * (qy - cy))} ${f(x + 2 / 3 * (qx - x))} ${f(y + 2 / 3 * (qy - y))} ${f(x)} ${f(y)} c\n`;
      cx = x; cy = y;
    }
    else if (c === 'C') { const a = num(), b = num(), c2 = num(), e = num(); cx = num(); cy = num(); out += `${f(a)} ${f(b)} ${f(c2)} ${f(e)} ${f(cx)} ${f(cy)} c\n`; }
    else if (c === 'A') {
      const r = num(); num(); num(); num(); const sweep = num(); const x = num(), y = num();
      const dx = x - cx, dy = y - cy, dl = Math.hypot(dx, dy);
      if (dl < 1e-9 || r < 1e-9) { cx = x; cy = y; continue; }
      const rr = Math.max(r, dl / 2), h = Math.sqrt(Math.max(0, rr * rr - dl * dl / 4));
      const mx = (cx + x) / 2, my = (cy + y) / 2;
      // centre is on the side given by the sweep direction (small arc)
      const s = sweep ? 1 : -1;
      const ox = mx - s * h * dy / dl, oy = my + s * h * dx / dl;
      const th = 2 * Math.asin(Math.min(1, dl / (2 * rr)));
      const k = 4 / 3 * Math.tan(th / 4) * rr;
      // tangent directions at both ends (perpendicular to the radius, in sweep direction)
      const t1x = -s * (cy - oy) / rr, t1y = s * (cx - ox) / rr;
      const t2x = -s * (y - oy) / rr, t2y = s * (x - ox) / rr;
      out += `${f(cx + t1x * k)} ${f(cy + t1y * k)} ${f(x - t2x * k)} ${f(y - t2y * k)} ${f(x)} ${f(y)} c\n`;
      cx = x; cy = y;
    }
  }
  return out;
}

export function toPDF({ W, H, bg, radius = 0, shapes, extras = [], photos = [], ppi = 300, title = 'BSMH pattern' }) {
  const s = 72 / ppi, Wpt = W * s, Hpt = H * s;
  const f = v => (Math.round(v * 1000) / 1000).toString();
  const k = c => c.map(v => f(v / 100)).join(' ') + ' k\n';
  let content = `q\n${f(s)} 0 0 ${f(-s)} 0 ${f(Hpt)} cm\n`;
  content += k(bg.cmyk) + (radius > 0 ? pathToPdf(roundRectPath(W, H, Math.min(radius, W / 2, H / 2)), f) + 'f\n' : `0 0 ${f(W)} ${f(H)} re f\n`);
  // group shapes by colour to keep the file small
  const byColor = new Map();
  for (const sh of shapes) { const key = sh.cmyk.join(','); if (!byColor.has(key)) byColor.set(key, []); byColor.get(key).push(sh); }
  for (const [key, list] of byColor) {
    content += k(key.split(',').map(Number));
    for (const sh of list) content += pathToPdf(sh.d, f);
    content += 'f\n';
  }
  // text box and text (outlines), in order
  for (const e of extras) {
    if (e.stroke) content += e.stroke.cmyk.map(v => f(v / 100)).join(' ') + ` K\n${f(e.width)} w\n` + pathToPdf(e.d, f) + 'S\n';
    else content += k(e.fill.cmyk) + pathToPdf(e.d, f) + (e.evenodd ? 'f*\n' : 'f\n');
  }
  // photos: clip to their shapes, then draw (image space is flipped: our
  // coordinates run downwards)
  photos.forEach((p, i) => {
    content += 'q\n' + p.clip.map(d => pathToPdf(d, f)).join('') + 'W n\n';
    content += `${f(p.w)} 0 0 ${f(-p.h)} ${f(p.x)} ${f(p.y + p.h)} cm\n/Im${i} Do\nQ\n`;
  });
  content += 'Q\n';
  const esc = t => t.replace(/[\\()]/g, m => '\\' + m);
  // Marked as a CMYK document two ways, so design and print apps (Illustrator,
  // Acrobat, RIPs) open it in CMYK instead of converting to RGB:
  //  - the page's blending colour space is DeviceCMYK
  //  - a CMYK output intent: US Web Coated SWOP (CGATS TR 001), a registered
//    print condition, so no profile needs embedding
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /OutputIntents [6 0 R] >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(Wpt)} ${f(Hpt)}] /TrimBox [0 0 ${f(Wpt)} ${f(Hpt)}] /BleedBox [0 0 ${f(Wpt)} ${f(Hpt)}] /Contents 4 0 R /Resources << ${photos.length ? '/XObject << ' + photos.map((p, i) => `/Im${i} ${8 + i} 0 R`).join(' ') + ' >>' : ''} >> /Group << /Type /Group /S /Transparency /CS /DeviceCMYK >> >>`,
    `<< /Length ${new TextEncoder().encode(content).length} >>\nstream\n${content}endstream`,
    `<< /Title (${esc(title)}) /Creator (BSMH Pattern Studio) /Producer (BSMH Pattern Studio) /Trapped /False >>`,
    '<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (CGATS TR 001) /OutputCondition (SWOP, US web coated) /RegistryName (http://www.color.org) /Info (U.S. Web Coated SWOP v2 compatible) >>',
  ];
  if (photos.length) {
    // photos stay RGB with an sRGB profile; the printer converts them to CMYK
    const icc = Uint8Array.from(atob(SRGB_ICC_B64), c => c.charCodeAt(0));
    objs.push([`<< /N 3 /Alternate /DeviceRGB /Length ${icc.length} >>\nstream\n`, icc, '\nendstream']);   // object 7
    for (const p of photos) {
      objs.push([`<< /Type /XObject /Subtype /Image /Width ${p.pw} /Height ${p.ph} /ColorSpace [/ICCBased 7 0 R] /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    }
  }
  const enc = new TextEncoder();
  const parts = [enc.encode('%PDF-1.4\n%'), new Uint8Array([0xE2, 0xE3, 0xCF, 0xD3]), enc.encode('\n')];
  let bytes = parts.reduce((a, p) => a + p.length, 0);
  const offs = [];
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); bytes += b.length; };
  objs.forEach((o, i) => {
    offs.push(bytes);
    put(`${i + 1} 0 obj\n`);
    (Array.isArray(o) ? o : [o]).forEach(put);
    put('\nendobj\n');
  });
  const xrefAt = bytes;
  put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
