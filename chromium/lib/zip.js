/**
 * Pure-JS ZIP32 (STORE / method 0) writer with CRC32 and UTF-8 filenames.
 * Ideal for CBZ (manga pages are already compressed WebP/JPG/PNG)
 * and bundling multiple CBZ files into an outer ZIP without double-compression.
 */
(function (root) {
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  const encoder = new TextEncoder();

  function dosDateTime(date = new Date()) {
    const year = Math.max(1980, Math.min(2107, date.getFullYear()));
    const dosTime =
      ((date.getHours() & 0x1f) << 11) |
      ((date.getMinutes() & 0x3f) << 5) |
      ((date.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((date.getMonth() + 1) & 0x0f) << 5) |
      (date.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  class StoreZip {
    constructor() {
      this.entries = [];
      this.totalDataBytes = 0;
    }

    /**
     * Add a file entry.
     * @param {string} name - File path inside archive (UTF-8)
     * @param {Uint8Array|ArrayBuffer} data - Raw file bytes
     * @param {Date} [mtime]
     */
    addFile(name, data, mtime = new Date()) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const nameBytes = encoder.encode(name.replace(/^\/+/, ""));
      const crc = crc32(bytes);
      const { dosTime, dosDate } = dosDateTime(mtime);
      this.entries.push({
        nameBytes,
        data: bytes,
        crc,
        size: bytes.length,
        dosTime,
        dosDate,
      });
      this.totalDataBytes += bytes.length;
    }

    get fileCount() {
      return this.entries.length;
    }

    get estimatedBytes() {
      // Data + ~128 bytes overhead per entry
      return this.totalDataBytes + this.entries.length * 128 + 22;
    }

    /**
     * Builds an array of Uint8Array chunks without copying entry payloads.
     */
    toParts() {
      const parts = [];
      const centralHeaders = [];
      let offset = 0;

      for (const entry of this.entries) {
        const nameLen = entry.nameBytes.length;

        // Local file header (30 bytes + filename)
        const local = new Uint8Array(30 + nameLen);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true); // Local file header signature
        lv.setUint16(4, 20, true);         // Version needed (2.0)
        lv.setUint16(6, 0x0800, true);     // General purpose bit flag (UTF-8)
        lv.setUint16(8, 0, true);          // Compression method: 0 (STORE)
        lv.setUint16(10, entry.dosTime, true);
        lv.setUint16(12, entry.dosDate, true);
        lv.setUint32(14, entry.crc, true);
        lv.setUint32(18, entry.size, true); // Compressed size
        lv.setUint32(22, entry.size, true); // Uncompressed size
        lv.setUint16(26, nameLen, true);
        lv.setUint16(28, 0, true);          // Extra field length
        local.set(entry.nameBytes, 30);

        parts.push(local, entry.data);

        // Central directory header (46 bytes + filename)
        const central = new Uint8Array(46 + nameLen);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true); // Central directory signature
        cv.setUint16(4, 20, true);         // Version made by
        cv.setUint16(6, 20, true);         // Version needed
        cv.setUint16(8, 0x0800, true);     // UTF-8 flag
        cv.setUint16(10, 0, true);         // Method: STORE
        cv.setUint16(12, entry.dosTime, true);
        cv.setUint16(14, entry.dosDate, true);
        cv.setUint32(16, entry.crc, true);
        cv.setUint32(20, entry.size, true);
        cv.setUint32(24, entry.size, true);
        cv.setUint16(28, nameLen, true);
        cv.setUint16(30, 0, true);         // Extra length
        cv.setUint16(32, 0, true);         // Comment length
        cv.setUint16(34, 0, true);         // Disk number
        cv.setUint16(36, 0, true);         // Internal attrs
        cv.setUint32(38, 0, true);         // External attrs
        cv.setUint32(42, offset, true);    // Relative offset of local header
        central.set(entry.nameBytes, 46);

        centralHeaders.push(central);
        offset += local.length + entry.size;
      }

      const centralStart = offset;
      let centralSize = 0;
      for (const ch of centralHeaders) {
        parts.push(ch);
        centralSize += ch.length;
      }

      // End of central directory record (22 bytes)
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(4, 0, true);
      ev.setUint16(6, 0, true);
      ev.setUint16(8, this.entries.length, true);
      ev.setUint16(10, this.entries.length, true);
      ev.setUint32(12, centralSize, true);
      ev.setUint32(16, centralStart, true);
      ev.setUint16(20, 0, true);
      parts.push(eocd);

      return parts;
    }

    toUint8Array() {
      const parts = this.toParts();
      let total = 0;
      for (const p of parts) total += p.length;
      const out = new Uint8Array(total);
      let pos = 0;
      for (const p of parts) {
        out.set(p, pos);
        pos += p.length;
      }
      return out;
    }

    toBlob(mimeType = "application/zip") {
      return new Blob(this.toParts(), { type: mimeType });
    }
  }

  const api = { StoreZip, crc32 };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.MangaZip = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
