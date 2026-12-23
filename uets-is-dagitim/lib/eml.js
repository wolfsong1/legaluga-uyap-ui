// Outlook'ta düzenlenebilir taslak olarak açılan .eml üretir (X-Unsent: 1). Hiçbir şey göndermez.
const kod = new TextEncoder();
export const b64 = bayt => { let s = ''; for (let i = 0; i < bayt.length; i += 0x8000) s += String.fromCharCode(...bayt.subarray(i, i + 0x8000)); return btoa(s); };
const satirla = s => s.replace(/.{76}(?=.)/g, '$&\r\n');
const tekSatir = s => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
export const kac = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function baslikKodla(metin) {
  const m = tekSatir(metin);
  if (/^[\x20-\x7e]*$/.test(m) && !m.includes('=?')) return m;
  const parcalar = []; let p = '';
  for (const c of m) { if (kod.encode(p + c).length > 42) { parcalar.push(p); p = ''; } p += c; }
  return [...parcalar, p].map(x => `=?UTF-8?B?${b64(kod.encode(x))}?=`).join('\r\n ');
}
export const epostaMi = e => /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/.test(e) && /^[\x21-\x7e]+$/.test(e);
const adres = k => { const ad = tekSatir(k.ad); return !ad ? `<${k.eposta}>` : `${/^[\x20-\x7e]*$/.test(ad) ? `"${ad.replace(/["\\]/g, '')}"` : baslikKodla(ad)} <${k.eposta}>`; };
const ekAdi = ad => `filename="${baslikKodla(ad).replace(/\r\n /g, ' ')}";\r\n filename*=UTF-8''${encodeURIComponent(ad).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;

export const kunye = i => [i.birim || i.gonderen, i.dosyaNo && `Dosya No: ${i.dosyaNo}`, i.kararNo && `Karar No: ${i.kararNo}`,
  i.durusma && `Duruşma: ${i.durusma}`].filter(Boolean).join(' | ');

const trGun = g => /^\d{4}-\d{2}-\d{2}$/.test(g || '') ? g.split('-').reverse().join('.') : '';
/** isler: [{no, avukatlar:[{ad,eposta}], not, sonGun:'yyyy-aa-gg', birim, dosyaNo, ...}] */
export function govde({ isler, ayarlar, logoAdresi }) {
  const p = (ic, ek = '') => `<p style="margin:0 0 10px;${ek}">${ic}</p>`, cok = s => kac(s).replace(/\r?\n/g, '<br>');
  const html = p(cok(ayarlar.selam)) + isler.map(i => `<div style="margin:0 0 14px">` +
    `<b>${i.no}. İş</b> - ${i.avukatlar.map(a => `<a href="mailto:${kac(a.eposta)}" style="text-decoration:none">@${kac(a.ad)}</a>`).join(', ')}${i.not ? ` - ${cok(i.not)}` : ''}` +
    `<br><span style="color:#555;font-size:10pt">${kac(kunye(i))}</span>${trGun(i.sonGun) ? `<br><b>Son gün: ${trGun(i.sonGun)}</b>` : ''}</div>`).join('') +
    (ayarlar.kapanis ? p(cok(ayarlar.kapanis), 'margin-top:20px') : '') +
    (ayarlar.imza ? p(cok(ayarlar.imza), 'margin-top:20px') : '') + (logoAdresi ? `<p><img src="${logoAdresi}" height="48" alt=""></p>` : '');
  const duz = [ayarlar.selam, ...isler.map(i => `${i.no}. İş - ${i.avukatlar.map(a => '@' + a.ad).join(', ')}${i.not ? ' - ' + i.not : ''}\n${kunye(i)}${trGun(i.sonGun) ? `\nSon gün: ${trGun(i.sonGun)}` : ''}`), ayarlar.kapanis, ayarlar.imza].filter(Boolean).join('\n\n');
  return { html: `<div style="font-family:Arial,sans-serif;font-size:11pt">${html}</div>`, duz };
}

/** ekler: [{ad, veri:Uint8Array}], logo: {tur, veri:base64} */
export function emlYap({ konu, kime, bilgi = [], isler, ayarlar, ekler, logo }) {
  const s = n => `----=_uets_${n}_${crypto.randomUUID().replace(/-/g, '')}`, dis = s('d'), orta = s('o'), ic = s('i');
  const { html, duz } = govde({ isler, ayarlar, logoAdresi: logo ? 'cid:logo@uets-is' : '' });
  const metin = (tur, m) => `Content-Type: text/${tur}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${satirla(b64(kod.encode(m)))}\r\n`;
  const kisiler = l => l.map(adres).join(',\r\n ');
  const p = [`X-Unsent: 1\r\nMIME-Version: 1.0\r\nSubject: ${baslikKodla(konu)}\r\nTo: ${kisiler(kime)}\r\n`,
    bilgi.length ? `Cc: ${kisiler(bilgi)}\r\n` : '', `Content-Type: multipart/mixed; boundary="${dis}"\r\n\r\n`,
    `--${dis}\r\nContent-Type: multipart/related; boundary="${orta}"\r\n\r\n--${orta}\r\nContent-Type: multipart/alternative; boundary="${ic}"\r\n\r\n`,
    `--${ic}\r\n${metin('plain', duz)}--${ic}\r\n${metin('html', `<html><body>${html}</body></html>`)}--${ic}--\r\n`];
  if (logo) p.push(`--${orta}\r\nContent-Type: ${logo.tur}; name="logo"\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <logo@uets-is>\r\nContent-Disposition: inline; filename="logo"\r\n\r\n${satirla(logo.veri)}\r\n`);
  p.push(`--${orta}--\r\n`);
  for (const e of ekler) p.push(`--${dis}\r\nContent-Type: application/zip\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; ${ekAdi(e.ad)}\r\n\r\n${satirla(b64(e.veri))}\r\n`);
  p.push(`--${dis}--\r\n`);
  return new Blob(p, { type: 'message/rfc822' });
}
