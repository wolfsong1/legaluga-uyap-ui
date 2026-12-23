// İşler ve evraklar bu Chrome profilinde, dışa aktarılamayan AES-GCM anahtarıyla şifreli saklanır.
const soz = r => new Promise((t, h) => { r.onsuccess = () => t(r.result); r.onerror = () => h(r.error); });
let vt, anahtar;
async function ac() {
  if (vt) return;
  const r = indexedDB.open('uets-is-dagitim', 1);
  r.onupgradeneeded = () => { for (const ad of ['anahtar', 'isler', 'dosyalar']) r.result.createObjectStore(ad); };
  const d = await soz(r);
  anahtar = await soz(d.transaction('anahtar').objectStore('anahtar').get('ana'));
  if (!anahtar) {
    anahtar = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await soz(d.transaction('anahtar', 'readwrite').objectStore('anahtar').put(anahtar, 'ana'));
  }
  vt = d;
}
const depo = (ad, kip) => vt.transaction(ad, kip).objectStore(ad);
async function yaz(ad, id, bayt) {
  await ac(); const iv = crypto.getRandomValues(new Uint8Array(12));
  const veri = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, anahtar, bayt);
  await soz(depo(ad, 'readwrite').put({ iv, veri }, id));
}
const coz = async k => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: k.iv }, anahtar, k.veri));

export const isYaz = is => yaz('isler', is.id, new TextEncoder().encode(JSON.stringify(is)));
export async function isleriOku() { await ac(); return Promise.all((await soz(depo('isler').getAll())).map(async k => JSON.parse(new TextDecoder().decode(await coz(k))))); }
export const dosyaYaz = (anah, bayt) => yaz('dosyalar', anah, bayt);
export async function dosyaOku(anah) { await ac(); const k = await soz(depo('dosyalar').get(anah)); if (!k) throw new Error('Evrak yerel kayıtta yok.'); return coz(k); }
export async function isSil(is) {
  await ac();
  for (const d of is.dosyalar || []) await soz(depo('dosyalar', 'readwrite').delete(d.anahtar));
  await soz(depo('isler', 'readwrite').delete(is.id));
}
