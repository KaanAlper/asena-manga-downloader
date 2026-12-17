/**
 * Pure-JS PDF 1.4 writer for manga chapters (1 JPEG image per page via /DCTDecode).
 * Zero dependencies, exact page aspect ratio, opens in all PDF viewers.
 */
(function (root) {
  const encoder = new TextEncoder();

  function ascii(str) {
    return encoder.encode(str);
  }

  /**
   * Parse width & height from raw JPEG bytes (SOF0/SOF1/SOF2 markers).
   */
  function getJpegDimensions(bytes) {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return null;
    }
    let pos = 2;
    while (pos + 9 < bytes.length) {
      if (bytes[pos] !== 0xff) {
        pos++;
        continue;
      }
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
      if (pos + 1 >= bytes.length) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (pos + 7 < bytes.length) {
          const height = (bytes[pos + 3] << 8) | bytes[pos + 4];
          const width = (bytes[pos + 5] << 8) | bytes[pos + 6];
          if (width > 0 && height > 0) return { width, height };
        }
      }
      if (segLen < 2) break;
      pos += segLen;
    }
    return null;
  }

  /**
   * Build a PDF 1.4 Uint8Array from an array of { jpegBytes: Uint8Array, width: number, height: number }.
   */
  function buildPdfFromJpegs(pages) {
    if (!pages || !pages.length) {
      throw new Error("PDF requires at least 1 page");
    }

    // Object numbering:
    // 1: Catalog
    // 2: Pages
    // For each page i (0..N-1):
    //   imgObj  = 3 + i*3
    //   contObj = 4 + i*3
    //   pageObj = 5 + i*3
    const chunks = [];
    const offsets = [0]; // 1-indexed object offsets
    let byteOffset = 0;

    function push(part) {
      const bytes = typeof part === "string" ? ascii(part) : part;
      chunks.push(bytes);
      byteOffset += bytes.length;
    }

    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    // 1: Catalog
    offsets[1] = byteOffset;
    push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    // 2: Pages
    const kidsRefs = pages.map((_, i) => `${5 + i * 3} 0 R`).join(" ");
    offsets[2] = byteOffset;
    push(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>\nendobj\n`);

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const jpeg = p.jpegBytes instanceof Uint8Array ? p.jpegBytes : new Uint8Array(p.jpegBytes);
      const dims = p.width && p.height ? { width: p.width, height: p.height } : (getJpegDimensions(jpeg) || { width: 800, height: 1200 });

      // Scale px to PDF points (72/96 = 0.75) for comfortable reading size
      const ptW = +(dims.width * 0.75).toFixed(2);
      const ptH = +(dims.height * 0.75).toFixed(2);

      const imgObjId = 3 + i * 3;
      const contObjId = 4 + i * 3;
      const pageObjId = 5 + i * 3;
      const imgName = `Im${i + 1}`;

      // Image XObject
      offsets[imgObjId] = byteOffset;
      push(
        `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${dims.width} /Height ${dims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
      );
      push(jpeg);
      push("\nendstream\nendobj\n");

      // Content stream drawing image full-bleed on page
      const contentStr = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/${imgName} Do\nQ\n`;
      const contentBytes = ascii(contentStr);
      offsets[contObjId] = byteOffset;
      push(`${contObjId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
      push(contentBytes);
      push("endstream\nendobj\n");

      // Page object
      offsets[pageObjId] = byteOffset;
      push(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /${imgName} ${imgObjId} 0 R >> >> /Contents ${contObjId} 0 R >>\nendobj\n`
      );
    }

    const totalObjs = 2 + pages.length * 3;
    const xrefOffset = byteOffset;
    push(`xref\n0 ${totalObjs + 1}\n`);
    push("0000000000 65535 f \n");
    for (let id = 1; id <= totalObjs; id++) {
      push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    }

    push(
      `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    const out = new Uint8Array(byteOffset);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  const api = { buildPdfFromJpegs, getJpegDimensions };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.MangaPdf = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
