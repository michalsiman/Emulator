// The radio's flash chips kept in this browser (IndexedDB), and as a file.

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('emulator', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('radio');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

async function run(mode, f) {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('radio', mode), r = f(t.objectStore('radio'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}

export const load = async () => await run('readonly', s => s.get('flash')) || null;
export const save = flash => run('readwrite', s => s.put(flash, 'flash'));

// anything else of the page's own, by a name
export const kept = name => run('readonly', s => s.get(name));
export const keep = (name, x) => run('readwrite', s => s.put(x, name));

const EXT = 0x200000;
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// The outside flash (settings, channels, apps), gzipped
export const toFile = async ext => new Blob([await through(ext, new CompressionStream('gzip'))], { type: 'application/gzip' });

export async function fromFile(file) {
  let b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0x1F && b[1] === 0x8B) b = await through(b, new DecompressionStream('gzip'));
  if (b.length !== EXT) throw new Error('not-a-backup');
  return b;
}
