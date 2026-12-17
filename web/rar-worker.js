// libarchive-wasm 1.2.0. Keep the WASM heap off the UI thread and release it
// as soon as the archive has been checked and read (including solid archives).
"use strict";
importScripts("vendor/libarchive.js");

self.onmessage = async ({ data: { buffer, count, maxEntry, maxTotal } }) => {
  try {
    const mod = await libarchive({ locateFile: (name) => "vendor/" + name });
    const text = (name) => mod.cwrap("archive_" + name, "string", ["number"]);
    const pathname = text("entry_pathname_utf8");
    const link = text("entry_hardlink_utf8");
    const error = text("error_string");
    const source = mod._malloc(buffer.byteLength);
    if (!source) throw new Error("out of memory");
    mod.HEAP8.set(new Int8Array(buffer), source);
    const archive = mod._archive_read_new_memory(source, buffer.byteLength, 0);
    if (!archive) throw new Error("invalid RAR");
    const entries = [];
    let total = 0;
    for (;;) {
      const entry = mod._archive_read_next_entry(archive);
      if (!entry) break;
      const name = pathname(entry);
      const size = mod._archive_entry_size(entry);
      const type = mod._archive_entry_filetype(entry);
      const dir = type === 0o040000;
      total += size;
      if (!name || entries.length >= count || size < 0 || size > maxEntry || total > maxTotal ||
          (dir ? size : type !== 0o100000) || link(entry) || mod._archive_entry_is_encrypted(entry)) throw new Error("unsupported RAR entry");
      const ptr = mod._malloc(size + 1);
      if (!ptr) throw new Error("out of memory");
      // Read through the end of each member so checksum failures surface here.
      if (dir ? mod._archive_read_data_skip(archive) !== 0 : mod._archive_read_data(archive, ptr, size + 1) !== size) throw new Error(error(archive) || "damaged RAR entry");
      const blob = new Blob([mod.HEAP8.subarray(ptr, ptr + size)]);
      mod._free(ptr);
      entries.push({ name, size, dir, blob, time: mod._archive_entry_mtime(entry) });
    }
    if (error(archive) || entries.length !== count) throw new Error(error(archive) || "incomplete RAR");
    self.postMessage({ entries });
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
