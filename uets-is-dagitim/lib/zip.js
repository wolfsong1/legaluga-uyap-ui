// Sıkıştırmasız (STORE) ZIP yazar; adlar UTF-8, Windows'ta güvenli.
const TABLO = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLO[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function guvenliAd(ad, yedek = 'evrak') {
  let s = String(ad || '').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = '_' + s;
  if (s.length > 120) { const u = /\.[^.]{1,8}$/.exec(s)?.[0] || ''; s = s.slice(0, 120 - u.length) + u; }
  return s || yedek;
}

export function zipYap(dosyalar, zaman = new Date()) {
  const kod = new TextEncoder(), parcalar = [], dizin = [], adlar = new Set();
  const dosZaman = (zaman.getHours() << 11) | (zaman.getMinutes() << 5) | (zaman.getSeconds() >> 1);
  const dosGun = ((zaman.getFullYear() - 1980) << 9) | ((zaman.getMonth() + 1) << 5) | zaman.getDate();
  let konum = 0;
  for (const { ad, veri } of dosyalar) {
    const temiz = guvenliAd(ad), u = /\.[^.]{1,8}$/.exec(temiz)?.[0] || '';
    let son = temiz;
    for (let i = 2; adlar.has(son.toLocaleLowerCase('tr')); i++) son = `${temiz.slice(0, temiz.length - u.length)} (${i})${u}`;
    adlar.add(son.toLocaleLowerCase('tr'));
    const a = kod.encode(son), crc = crc32(veri);
    const ortak = d => { d.v.setUint16(d.i, 20, true); d.v.setUint16(d.i + 2, 0x800, true); d.v.setUint16(d.i + 4, 0, true);
      d.v.setUint16(d.i + 6, dosZaman, true); d.v.setUint16(d.i + 8, dosGun, true); d.v.setUint32(d.i + 10, crc, true);
      d.v.setUint32(d.i + 14, veri.length, true); d.v.setUint32(d.i + 18, veri.length, true); d.v.setUint16(d.i + 22, a.length, true); };
    const yerel = new Uint8Array(30 + a.length), yv = new DataView(yerel.buffer);
    yv.setUint32(0, 0x04034b50, true); ortak({ v: yv, i: 4 }); yerel.set(a, 30);
    const mer = new Uint8Array(46 + a.length), mv = new DataView(mer.buffer);
    mv.setUint32(0, 0x02014b50, true); mv.setUint16(4, 20, true); ortak({ v: mv, i: 6 }); mv.setUint32(42, konum, true); mer.set(a, 46);
    parcalar.push(yerel, veri); dizin.push(mer); konum += yerel.length + veri.length;
  }
  const boy = dizin.reduce((t, d) => t + d.length, 0), son = new Uint8Array(22), sv = new DataView(son.buffer);
  sv.setUint32(0, 0x06054b50, true); sv.setUint16(8, dizin.length, true); sv.setUint16(10, dizin.length, true);
  sv.setUint32(12, boy, true); sv.setUint32(16, konum, true);
  const cikti = new Uint8Array(konum + boy + 22); let i = 0;
  for (const p of [...parcalar, ...dizin, son]) { cikti.set(p, i); i += p.length; }
  return cikti;
}
