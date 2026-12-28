// One save in the browser's storage, a JSON object with a `version` (none is
// 1). Another tab may write it too, and so may another build of the game: a
// save from a newer one is left alone, and one that can't be read is copied to
// `<key>-backup` before anything is written over it.
export class Save {
  constructor(storage, key, version) {
    this.storage = storage; this.key = key; this.version = version;
    // Whether progress is being kept, and the text as this tab last read or wrote it
    this.kept = Boolean(storage); this.seen = null; this.newer = false; this.damaged = false;
  }
  // The save, if it is not the one this tab last read or wrote, else null.
  // Not while saving fails: progress is only in memory then, and must not be
  // swapped for an older save.
  read() {
    if (!this.kept) return null;
    let text, data = null;
    try { text = this.storage.getItem(this.key) ?? null; } catch { return null; }
    if (text === this.seen) return null;
    this.seen = text; this.damaged = false;
    if (text === null) return null;
    try { data = JSON.parse(text); } catch { /* Damaged. */ }
    if (!data || typeof data !== 'object' || Array.isArray(data)) { this.damaged = true; return null; }
    if ((data.version ?? 1) > this.version) { this.newer = true; this.kept = false; return null; }
    return data;
  }
  write(data) {
    try {
      if (!this.storage || this.newer) throw new Error('Nowhere to save');
      if (this.damaged) this.storage.setItem(`${this.key}-backup`, this.seen);
      const text = JSON.stringify({ version: this.version, ...data });
      this.storage.setItem(this.key, text);
      this.seen = text; this.damaged = false; this.kept = true;
    } catch { this.kept = false; }
  }
}
