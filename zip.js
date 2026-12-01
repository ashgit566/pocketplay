// Minimal zip reader: reads the central directory, then inflates one entry at a time
// with the browser's DecompressionStream, so a big zip is never loaded into memory at once.
(function (g) {
  const utf8 = new TextDecoder('utf-8');

  async function bytes(file, start, length) {
    return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
  }
  const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

  async function listEntries(file) {
    const tailLen = Math.min(file.size, 22 + 65535);
    const tail = await bytes(file, file.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This file is not a zip.');
    const e = view(tail.subarray(eocd));
    const count = e.getUint16(10, true);
    const cdSize = e.getUint32(12, true);
    const cdOffset = e.getUint32(16, true);
    if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
      throw new Error('This zip is in ZIP64 format (over 4 GB or 65,535 files), which is not supported yet.');
    }
    const cd = await bytes(file, cdOffset, cdSize);
    const d = view(cd);
    const entries = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (d.getUint32(p, true) !== 0x02014b50) throw new Error('The zip looks damaged (bad directory).');
      const flags = d.getUint16(p + 8, true);
      const method = d.getUint16(p + 10, true);
      const csize = d.getUint32(p + 20, true);
      const usize = d.getUint32(p + 24, true);
      const nameLen = d.getUint16(p + 28, true);
      const extraLen = d.getUint16(p + 30, true);
      const commentLen = d.getUint16(p + 32, true);
      const localHeader = d.getUint32(p + 42, true);
      const name = utf8.decode(cd.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      if (flags & 1) throw new Error('Password-protected zips are not supported.');
      if (!name.endsWith('/')) entries.push({ name, method, csize, usize, localHeader });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function readEntry(file, entry) {
    const h = view(await bytes(file, entry.localHeader, 30));
    if (h.getUint32(0, true) !== 0x04034b50) throw new Error('The zip looks damaged at ' + entry.name);
    const start = entry.localHeader + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    const raw = file.slice(start, start + entry.csize);
    if (entry.method === 0) return raw;
    if (entry.method === 8) {
      return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    }
    throw new Error(`Unsupported compression in ${entry.name} (method ${entry.method}). Re-zip with normal settings.`);
  }

  g.PPZip = { listEntries, readEntry };
})(self);
