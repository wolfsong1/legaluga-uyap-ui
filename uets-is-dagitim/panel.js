import { isYaz, isleriOku, dosyaYaz, dosyaOku, isSil } from './lib/depo.js';
import { zipYap, guvenliAd } from './lib/zip.js';
import { emlYap, govde, epostaMi } from './lib/eml.js';
import { ayikla, konudan, kunyeBirlestir, parcalar } from './lib/ayikla.js';
import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.min.mjs');

const $ = id => document.getElementById(id);
const el = (ad, oz = {}, ...cocuk) => {
  const e = document.createElement(ad);
  for (const [k, v] of Object.entries(oz)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...cocuk.filter(c => c != null && c !== false)); return e;
};
const GUN = 86400, SAKLA_GUN = 30, BOYUT_UYARI = 20 * 1024 * 1024;
const tarih = (sn, saat) => sn ? new Date(sn * 1000).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', ...(saat && { hour: '2-digit', minute: '2-digit' }), timeZone: 'Europe/Istanbul' }) : '-';
const SEKME = { gunler: '1. Gün seç', isler: '2. İşler ve mail', takip: '3. Takip', tamam: 'Tamamlanan' };
const DURUM = { delivered: 'Okunmamış', readtimeout: '5 günü dolmuş', read: 'Okunmuş' };
// Türkiye saatiyle gün (yyyy-aa-gg) ve o günün başlangıcı; 2016'dan beri sabit UTC+3.
const gun = sn => new Date((sn + 10800) * 1000).toISOString().slice(0, 10);
const gunBasi = g => Date.parse(g + 'T00:00:00+03:00') / 1000;
const gunAdi = g => new Date(g + 'T12:00:00+03:00').toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long', timeZone: 'Europe/Istanbul' });
const SURE_GUN = 14; // Son gün önerisi: ulaşma günü + 14. Kullanıcı değiştirebilir.
const sonGunOner = ulasma => ulasma ? gun(ulasma + SURE_GUN * 86400) : '';
const kalanGun = g => Math.round((gunBasi(g) - gunBasi(bugun())) / 86400);
const bugun = () => gun(Date.now() / 1000);
const oncesi = n => gun(gunBasi(bugun()) + 43200 - n * 86400);
const VARSAYILAN = { otomatikAc: true, konu: 'UETS', selam: 'Herkese Selamlar,', kapanis: 'İşi bitirince bu maili yanıtlayıp hangi işi bitirdiğinizi (ör. 1. İş) yazar mısınız?', imza: 'Saygılarımla,', bilgi: [], logo: null };

let isler = [], aralikListe = [], okunmamis = [], secili = new Set(), bas = oncesi(6), son = bugun(), konuElle = null, avukatlar = [], ayarlar = { ...VARSAYILAN }, sekme = 'gunler', mesgul = false, evrakAdresi = '';
const uyar = (m = '') => { $('uyari').textContent = m; $('uyari').hidden = !m; };
const kayitli = id => isler.find(i => i.id === id);
const avukat = id => avukatlar.find(a => a.id === id);
const bekleyen = () => isler.filter(i => !i.tamam && !i.gonderildi).sort((a, b) => a.ulasma - b.ulasma || a.id.localeCompare(b.id));
const avukatlari = i => i.avukatlar.map(avukat).filter(Boolean);
const maildekiler = () => bekleyen().filter(i => i.secili).map((i, n) => ({ ...i, no: n + 1 }));

// --- UETS sekmesiyle konuşma ---
async function uets(ileti) {
  const sekmeler = await chrome.tabs.query({ url: 'https://ptt.etebligat.gov.tr/*' });
  if (!sekmeler.length) throw new Error('UETS sekmesi açık değil. UETS sayfasını açıp giriş yapın, sonra listeyi yenileyin.');
  let ulasilan = false;
  for (const s of sekmeler) {
    const d = await chrome.tabs.sendMessage(s.id, { t: 'durum' }).catch(() => null);
    ulasilan ||= !!d;
    if (!d?.veri?.oturum) continue;
    const y = await chrome.tabs.sendMessage(s.id, ileti);
    if (y?.hata === 'OTURUM') break;
    if (y?.hata) throw new Error(y.hata);
    return y.veri;
  }
  throw new Error(ulasilan ? 'UETS oturumu kapalı. UETS sekmesinde giriş yapıp listeyi yenileyin.' : 'UETS sekmesine ulaşılamadı. O sekmeyi F5 ile yenileyip yeniden deneyin.');
}
const satirdan = m => ({ id: String(m.id), konu: m.subject || '(konu yok)', gonderen: m.sender_name || '', ulasma: Number(m.inserttime) || 0, durum: m.status || '' });
async function listele() {
  if (!bas || !son || bas > son) throw new Error('Başlangıç günü bitiş gününden sonra olamaz.');
  // UETS süzgecinin gün sınırı belgelenmediği için birer gün geniş istenir, kesin süzme burada yapılır.
  const y = await uets({ t: 'liste', aralik: { bas: gunBasi(bas) - GUN, son: gunBasi(son) + 2 * GUN } }), o = await uets({ t: 'liste' });
  aralikListe = y.satirlar.map(satirdan).filter(s => gun(s.ulasma) >= bas && gun(s.ulasma) <= son).sort((a, b) => b.ulasma - a.ulasma);
  okunmamis = o.satirlar.map(satirdan);
  secili = new Set();
  if (y.eksik || o.eksik) uyar('UETS listesi çok uzun; ilk 1000 tebligat alındı. Daha kısa bir aralık seçin.');
}
async function calistir(f) {
  if (mesgul) return;
  mesgul = true; uyar(); ciz();
  try { await f(); } catch (h) { uyar(h.message || String(h)); } finally { mesgul = false; ciz(); }
}

// --- Tebligatı açma ve evrak indirme ---
const cozB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const pdfMi = b => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
async function pdfOgeleri(bayt) {
  const yuk = pdfjs.getDocument({ data: bayt.slice(), isEvalSupported: false }), d = await yuk.promise, s = [];
  try {
    for (let n = 1; n <= Math.min(2, d.numPages); n++) {
      const { items } = await (await d.getPage(n)).getTextContent();
      s.push(items.filter(i => 'str' in i).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || 10 })));
    }
  } finally { await yuk.destroy(); }
  return s;
}
async function getir(satir) {
  // İş, tebligat açılır açılmaz kaydedilir: evrak indirme yarıda kalsa bile okundu olmuş tebligat listeden kaybolmaz.
  const ileti = await uets({ t: 'ac', id: satir.id }), { dosyalar, harici, bos } = parcalar(ileti);
  let is = kayitli(satir.id);
  if (!is) { is = { ...satir, ...konudan(satir.konu), kararNo: '', durusma: '', avukatlar: [], not: '', sonGun: sonGunOner(satir.ulasma), secili: true, gonderildi: 0, tamam: 0, dosyalar: [] }; isler.push(is); }
  is.harici = harici; is.bos = bos; is.eksik = dosyalar.length || !harici.length ? 'Evraklar henüz inmedi.' : '';
  await isYaz(is); ciz();
  if (!dosyalar.length && !harici.length) { is.eksik = 'UETS bu tebligat için evrak listesi vermedi. Tebligatı UETS sayfasında kontrol edin.'; await isYaz(is); return; }
  const inen = [], hatalar = [], bulunan = [];
  for (const p of dosyalar) {
    try {
      const y = await uets({ t: 'parca', id: is.id, parca: p.id }), bayt = cozB64(y.veri), anahtar = `${is.id}/${p.id}`;
      const ad = guvenliAd(pdfMi(bayt) && !/\.\w{2,5}$/.test(p.ad) ? p.ad + '.pdf' : p.ad);
      await dosyaYaz(anahtar, bayt);
      inen.push({ anahtar, ad, boyut: bayt.length, pdf: pdfMi(bayt) });
      if (pdfMi(bayt)) { const b = await pdfOgeleri(bayt).then(ayikla).catch(() => null); if (b) bulunan.push(b); }
    } catch (h) { if (h.message.startsWith('UETS oturumu') || h.message.startsWith('UETS sekmesi')) throw h; p.adsiz ? is.bos.push(p.ad) : hatalar.push(`${p.ad}: ${h.message}`); }
  }
  // Kullanıcının elle düzelttiği alana dokunulmaz; konudan gelen yalın numara PDF'teki türüyle (Esas, Soruşturma) tamamlanır.
  const k = kunyeBirlestir(is.konu, bulunan);
  if (k.dosyaNo.startsWith(is.dosyaNo + ' ')) is.dosyaNo = '';
  for (const a of ['birim', 'dosyaNo', 'kararNo', 'durusma']) is[a] ||= k[a];
  is.birim ||= is.gonderen;
  is.dosyalar = inen; is.eksik = hatalar.length ? `${hatalar.length} evrak indirilemedi. ${hatalar[0]}` : '';
  await isYaz(is);
}
async function acVeGetir(liste) {
  const acilacak = liste.filter(s => !kayitli(s.id) && s.durum !== 'read').length;
  if (acilacak) {
    $('onayMetin').textContent = `Seçtiğiniz ${liste.length} tebligattan ${acilacak} tanesi okunmamış görünüyor.`;
    $('onay').returnValue = ''; $('onay').showModal();
    await new Promise(t => $('onay').addEventListener('close', t, { once: true }));
    if ($('onay').returnValue !== 'evet') return;
  }
  await calistir(async () => {
    sekme = 'isler';
    for (const [n, s] of liste.entries()) { $('yenile').textContent = `${n + 1} / ${liste.length} getiriliyor…`; await getir(s); secili.delete(s.id); }
  });
}

// --- Çizim ---
async function evrakAc(d) {
  try {
    const b = await dosyaOku(d.anahtar);
    if (evrakAdresi) URL.revokeObjectURL(evrakAdresi);
    if (!d.pdf) return indir(new Blob([b]), d.ad);
    evrakAdresi = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
    $('evrak').src = evrakAdresi; $('gEvrak').disabled = false; goster('evrak');
  } catch (h) { uyar(h.message); }
}
function goster(k) { $('evrak').hidden = k !== 'evrak'; $('mail').hidden = k === 'evrak'; $('gEvrak').ariaPressed = k === 'evrak'; $('gMail').ariaPressed = k !== 'evrak'; }
function indir(blob, ad) { const a = el('a', { href: URL.createObjectURL(blob), download: ad }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

function tarihSatiri(i) { return `UETS'ye ulaşma: ${tarih(i.ulasma, true)} · İzleyen 5. gün: ${i.ulasma ? tarih(i.ulasma + 5 * GUN) : '-'}`; }
function secimSatiri(s) {
  const i = kayitli(s.id), k = konudan(s.konu);
  return el('label', { className: 'sec' + (i ? ' alinmis' : '') },
    el('input', { type: 'checkbox', checked: secili.has(s.id), disabled: mesgul || !!i, onchange: e => { e.target.checked ? secili.add(s.id) : secili.delete(s.id); ciz(); } }),
    el('span', { className: 'secMetin' }, el('b', {}, k.birim || s.konu), k.dosyaNo ? ` · ${k.dosyaNo}` : '', el('span', { className: 'soluk' }, `Ulaşma: ${tarih(s.ulasma, true)} · İzleyen 5. gün: ${tarih(s.ulasma + 5 * GUN)}`)),
    el('span', { className: 'rozet' + (!i && s.durum !== 'read' ? ' dikkat' : '') }, i ? (i.tamam ? 'Tamamlandı' : i.gonderildi ? 'Takipte' : 'İşlerde') : DURUM[s.durum] || s.durum));
}
function gunlerCiz(ust, kart) {
  const tarihAlani = (ad, v, f) => el('label', { className: 'tarih' }, ad, el('input', { type: 'date', value: v, max: bugun(), disabled: mesgul, onchange: e => f(e.target.value) }));
  const kisa = (ad, b, s) => el('button', { disabled: mesgul, ariaPressed: String(bas === b && son === s), onclick: () => { bas = b; son = s; calistir(listele); } }, ad);
  ust.push(kisa('Bugün', bugun(), bugun()), kisa('Dün', oncesi(1), oncesi(1)), kisa('Son 3 gün', oncesi(2), bugun()), kisa('Son 7 gün', oncesi(6), bugun()),
    tarihAlani('Başlangıç', bas, v => { bas = v; }), tarihAlani('Bitiş', son, v => { son = v; }), el('button', { disabled: mesgul, onclick: () => calistir(listele) }, 'Göster'));
  const disarida = okunmamis.filter(s => !kayitli(s.id) && !aralikListe.some(a => a.id === s.id));
  if (disarida.length) kart.push(el('p', { className: 'hatirlat' }, `Seçtiğiniz günlerin dışında ${disarida.length} okunmamış tebligat var. `, el('button', { disabled: mesgul, onclick: () => { bas = gun(Math.min(...disarida.map(s => s.ulasma), gunBasi(bas))); son = bugun(); calistir(listele); } }, 'Onları da göster')));
  const alinabilir = aralikListe.filter(s => !kayitli(s.id)), sec = l => el('input', { type: 'checkbox', disabled: mesgul || !l.length, checked: l.length > 0 && l.every(s => secili.has(s.id)), onchange: e => { for (const s of l) e.target.checked ? secili.add(s.id) : secili.delete(s.id); ciz(); } });
  if (aralikListe.length) kart.push(el('div', { className: 'secUst' }, el('label', { className: 'satir' }, sec(alinabilir), 'Tümünü seç'), el('span', { className: 'bos' }),
    el('button', { id: 'getir', className: 'ana', disabled: mesgul || !secili.size, onclick: () => acVeGetir(aralikListe.filter(s => secili.has(s.id))) }, secili.size ? `Seçilen ${secili.size} tebligatın evraklarını getir` : 'Tebligat seçin')));
  for (const g of [...new Set(aralikListe.map(s => gun(s.ulasma)))]) {
    const l = aralikListe.filter(s => gun(s.ulasma) === g);
    kart.push(el('section', { className: 'gun' }, el('label', { className: 'satir gunUst' }, sec(l.filter(s => !kayitli(s.id))), el('b', {}, gunAdi(g)), el('span', { className: 'soluk' }, `${l.length} tebligat`)), ...l.map(secimSatiri)));
  }
  if (!aralikListe.length && !mesgul) kart.push(el('p', { className: 'soluk' }, 'Bu günlerde tebligat görünmüyor.'));
}
const evrakDugmeleri = i => el('div', { className: 'evraklar' }, ...i.dosyalar.map(d => el('button', { title: d.ad, onclick: () => evrakAc(d) }, d.ad)), ...(i.harici || []).map(h => el('span', { className: 'soluk' }, `Fiziki ek: ${h}`)));
function gunMetni(g) {
  if (!g) return 'Son gün yok';
  const k = kalanGun(g);
  return `${gunAdi(g)} · ${k < 0 ? `${-k} gün geçti` : k === 0 ? 'bugün' : `${k} gün kaldı`}`;
}
function isKart(i, no) {
  const kaydet = async (k, v) => { i[k] = v; await isYaz(i); mailCiz(); };
  const alan = (ad, k) => el('label', {}, ad, el('input', { value: i[k], onchange: e => kaydet(k, e.target.value.trim()) }));
  const secenek = avukatlar.filter(a => a.aktif || i.avukatlar.includes(a.id)), gunNot = el('span', { className: 'soluk' }, gunMetni(i.sonGun));
  return el('article', { className: 'is' + (i.secili ? '' : ' haric') },
    el('div', { className: 'isUst' }, no ? el('span', { className: 'no' }, `${no}. İş`) : null,
      el('div', {}, el('div', { className: 'konu' }, i.konu), el('p', { className: 'soluk' }, tarihSatiri(i))),
      el('label', { className: 'satir' }, el('input', { type: 'checkbox', checked: i.secili, onchange: async e => { await kaydet('secili', e.target.checked); ciz(); } }), 'Maile ekle')),
    el('label', { className: 'tarih sonGun' }, 'Son gün', el('input', { type: 'date', value: i.sonGun, onchange: async e => { await kaydet('sonGun', e.target.value); gunNot.textContent = gunMetni(i.sonGun); } }), gunNot),
    evrakDugmeleri(i),
    i.eksik ? el('p', { className: 'hata' }, i.eksik + ' ', el('button', { disabled: mesgul, onclick: () => acVeGetir([i]) }, 'Yeniden indir')) : null,
    i.bos?.length ? el('p', { className: 'hatirlat' }, `UETS şu eklerin dosyasını vermedi: ${i.bos.join(', ')}. Tebligatı UETS sayfasında kontrol edin.`) : null,
    el('div', { className: 'alanlar' }, alan('Mahkeme / savcılık / birim', 'birim'), alan('Dosya no', 'dosyaNo'), alan('Karar no', 'kararNo'), alan('Duruşma', 'durusma')),
    el('fieldset', { className: 'avSec' }, el('legend', {}, 'Sorumlu avukatlar'), ...secenek.map(a => el('label', {}, el('input', { type: 'checkbox', checked: i.avukatlar.includes(a.id),
      onchange: e => kaydet('avukatlar', e.target.checked ? [...i.avukatlar, a.id] : i.avukatlar.filter(x => x !== a.id)) }), a.ad + (a.aktif ? '' : ' (pasif)'))),
      secenek.length ? null : el('span', { className: 'soluk' }, 'Önce sağ üstteki Avukatlar ekranından kişi ekleyin.')),
    el('label', { className: 'tam' }, 'Not', el('textarea', { rows: 3, value: i.not, oninput: e => { i.not = e.target.value; mailCiz(); }, onchange: e => kaydet('not', e.target.value.trim()) })));
}
const isBasligi = i => el('div', { className: 'konu' }, `${i.taslak?.no ? `${i.taslak.no}. İş · ` : ''}${i.birim || i.konu}${i.dosyaNo ? ` · ${i.dosyaNo}` : ''}`);
const isOzeti = i => el('p', { className: 'soluk' }, `${i.gonderilenAdlar || avukatlari(i).map(a => a.ad).join(', ') || 'Avukat yok'}${i.not ? ' - ' + i.not : ''}`);
const acikTakip = () => isler.filter(i => i.gonderildi && !i.tamam);
const gecikmis = i => !!i.sonGun && kalanGun(i.sonGun) < 0;
let takipAvukat = '';
function takipCiz(ust, kart) {
  const acik = acikTakip(), gec = acik.filter(gecikmis), yakin = acik.filter(i => i.sonGun && kalanGun(i.sonGun) >= 0 && kalanGun(i.sonGun) <= 3);
  if (!acik.length) { kart.push(el('p', { className: 'soluk' }, 'Açık iş yok. Mail gönderilince işler buraya gelir ve siz tikleyene kadar açık kalır.')); return; }
  const kisi = avukatlar.filter(a => acik.some(i => i.avukatlar.includes(a.id)));
  if (!kisi.some(a => a.id === takipAvukat)) takipAvukat = '';
  ust.push(el('b', {}, `${acik.length} açık iş`), el('label', { className: 'tarih' }, 'Avukat', el('select', { onchange: e => { takipAvukat = e.target.value; ciz(); } }, el('option', { value: '' }, 'Hepsi'), ...kisi.map(a => el('option', { value: a.id, selected: a.id === takipAvukat }, a.ad)))));
  if (gec.length || yakin.length) kart.push(el('p', { className: 'hatirlat' }, [gec.length && `${gec.length} işin son günü geçti.`, yakin.length && `${yakin.length} işin son günü 3 gün içinde.`].filter(Boolean).join(' ')));
  const uyar_ = i => (takipAvukat ? i.avukatlar.includes(takipAvukat) : true), enYakin = l => l.filter(i => !i.tamam && uyar_(i)).map(i => i.sonGun || '9999').sort()[0];
  const mailler = [...new Set(acik.filter(uyar_).map(i => i.taslak.id))].map(id => isler.filter(i => i.gonderildi && i.taslak?.id === id).sort((a, b) => a.taslak.no - b.taslak.no));
  for (const l of mailler.sort((a, b) => enYakin(a).localeCompare(enYakin(b)))) {
    kart.push(el('section', { className: 'gun' }, el('div', { className: 'gunUst mailUst' }, el('b', {}, l[0].taslak.konu), el('span', { className: 'soluk' }, `${tarih(l[0].gonderildi / 1000)} · ${l.filter(i => i.tamam).length} / ${l.length} bitti`)),
      ...l.filter(uyar_).map(i => el('div', { className: 'sec takip' + (i.tamam ? ' bitti' : '') },
        el('input', { type: 'checkbox', checked: !!i.tamam, ariaLabel: `${i.taslak.no}. İş bitti`, onchange: async e => { i.tamam = e.target.checked ? Date.now() : 0; await isYaz(i); ciz(); } }),
        el('div', { className: 'secMetin' }, isBasligi(i), isOzeti(i), evrakDugmeleri(i),
          el('label', { className: 'tarih' }, 'Son gün', el('input', { type: 'date', value: i.sonGun, disabled: !!i.tamam, onchange: async e => { i.sonGun = e.target.value; await isYaz(i); ciz(); } }), i.tamam ? null : el('span', {}, gunMetni(i.sonGun)))),
        el('span', { className: 'rozet' + (!i.tamam && gecikmis(i) ? ' gecti' : '') }, i.tamam ? 'Bitti' : gecikmis(i) ? 'Gecikti' : 'Açık'),
        i.tamam ? null : el('button', { title: 'İşi 2. ekrana geri alır; yeni maile eklenebilir', onclick: async () => { i.gonderildi = 0; i.taslak = null; await isYaz(i); ciz(); } }, 'Maile geri al')))));
  }
}
function tamamKart(i) {
  return el('article', { className: 'is' }, el('div', { className: 'isUst' }, el('div', {}, isBasligi(i), isOzeti(i), el('p', { className: 'soluk' }, `${i.taslak ? i.taslak.konu + ' · ' : ''}Kapatıldı: ${tarih(i.tamam / 1000)}`)),
    el('button', { onclick: async () => { i.tamam = 0; await isYaz(i); ciz(); } }, 'Yeniden aç')), evrakDugmeleri(i));
}
// Taslağı hazırlanmış ama gönderildiği henüz işaretlenmemiş mailler; panel kapanıp açılsa da görünür.
function taslakUyarilari(bek) {
  return [...new Set(bek.filter(i => i.taslak).map(i => i.taslak.id))].map(id => {
    const l = bek.filter(i => i.taslak?.id === id);
    return el('p', { className: 'hatirlat' }, `"${l[0].taslak.konu}" taslağı hazırlandı (${l.length} iş). Maili Outlook'tan gönderdiyseniz işleri takibe alın. `,
      el('button', { onclick: async () => { for (const i of l) { i.gonderildi = Date.now(); i.gonderilenAdlar = i.taslak.adlar; await isYaz(i); } sekme = 'takip'; uyar(); ciz(); } }, 'Maili gönderdim, takibe al'));
  });
}
function ciz() {
  const bek = bekleyen(), ust = [], kart = [];
  $('sekmeler').replaceChildren(...Object.entries(SEKME).map(([k, ad]) => el('button', { ariaPressed: String(k === sekme), disabled: mesgul, onclick: () => { sekme = k; ciz(); } }, k === 'isler' ? `${ad} (${bek.length})` : k === 'takip' ? `${ad} (${acikTakip().length}${acikTakip().some(gecikmis) ? `, ${acikTakip().filter(gecikmis).length} gecikti` : ''})` : ad)));
  $('yenile').disabled = mesgul; $('yenile').textContent = mesgul ? 'Çalışıyor…' : 'Listeyi yenile';
  if (sekme === 'gunler') gunlerCiz(ust, kart);
  else if (sekme === 'isler') {
    let n = 0; kart.push(...taslakUyarilari(bek), ...bek.map(i => isKart(i, i.secili ? ++n : 0)));
    if (!kart.length) kart.push(el('p', { className: 'soluk' }, 'Bekleyen iş yok. "Gün seç" ekranından tebligat getirin.'));
  } else if (sekme === 'takip') takipCiz(ust, kart);
  else {
    kart.push(...isler.filter(i => i.tamam).sort((a, b) => b.tamam - a.tamam).map(tamamKart));
    ust.push(el('span', { className: 'soluk' }, `Evraklar iş kapatıldıktan ${SAKLA_GUN} gün sonra bu bilgisayardan silinir; UETS'dekine dokunulmaz.`));
  }
  $('ust').replaceChildren(...ust); $('liste').replaceChildren(...kart); mailCiz();
}
// Konu: maildeki tebligatların günü ya da gün aralığı; kullanıcı elle değiştirirse o kullanılır.
const konuYap = l => {
  if (konuElle !== null) return konuElle;
  const g = l.map(i => i.ulasma).filter(Boolean), ilk = tarih(Math.min(...g)), sonu = tarih(Math.max(...g));
  return `${ayarlar.konu} ${!g.length ? tarih(Date.now() / 1000) : ilk === sonu ? ilk : `${ilk} - ${sonu}`}`.trim();
};
$('konu').oninput = e => { konuElle = e.target.value.trim() || null; };
const kisiler = l => [...new Map(l.flatMap(avukatlari).map(a => [a.eposta.toLowerCase(), a])).values()];
function mailCiz() {
  const l = maildekiler(); $('taslak').disabled = mesgul || !l.length; $('konu').disabled = !l.length;
  if (document.activeElement !== $('konu')) $('konu').value = l.length ? konuYap(l) : '';
  if (!l.length) return $('mail').replaceChildren(el('p', {}, 'Evrakları getirilen işler burada mail olarak görünür.'));
  const kap = el('div'), g = govde({ ayarlar, isler: l.map(i => ({ ...i, avukatlar: avukatlari(i).length ? avukatlari(i) : [{ ad: 'avukat seçilmedi', eposta: '' }] })), logoAdresi: ayarlar.logo ? `data:${ayarlar.logo.tur};base64,${ayarlar.logo.veri}` : '' });
  // govde() bütün kullanıcı ve UETS metnini kaçışlar; betik CSP ile ayrıca kapalıdır.
  kap.innerHTML = g.html;
  $('mail').replaceChildren(el('div', { className: 'bilgi' }, `Kime: ${kisiler(l).map(a => a.ad).join(', ') || '-'}`, el('br'), `Ekler: ${l.map(i => `${i.no}. İş.zip`).join(', ')}`), kap);
}

// --- Taslak ---
$('taslak').onclick = () => calistir(async () => {
  const l = maildekiler(), avsiz = l.filter(i => !avukatlari(i).length), evraksiz = l.filter(i => !i.dosyalar.length || i.eksik);
  if (avsiz.length) throw new Error(`Sorumlu avukat seçilmemiş: ${avsiz.map(i => i.no + '. İş').join(', ')}`);
  if (evraksiz.length) throw new Error(`Evrakı eksik: ${evraksiz.map(i => i.no + '. İş').join(', ')}. Yeniden indirin ya da maile ekle işaretini kaldırın.`);
  const ekler = [];
  for (const i of l) ekler.push({ ad: `${i.no}. İş.zip`, veri: zipYap(await Promise.all(i.dosyalar.map(async d => ({ ad: d.ad, veri: await dosyaOku(d.anahtar) })))) });
  const konu = konuYap(l);
  indir(emlYap({ konu, kime: kisiler(l), bilgi: ayarlar.bilgi.map(eposta => ({ eposta })), isler: l.map(i => ({ ...i, avukatlar: avukatlari(i) })), ayarlar, ekler, logo: ayarlar.logo }), guvenliAd(konu) + '.eml');
  const boy = ekler.reduce((t, e) => t + e.veri.length, 0);
  // Numara ve kişiler maildeki hâliyle saklanır; listeye sonradan iş eklense de "1. İş" aynı işi gösterir.
  const id = crypto.randomUUID();
  for (const i of l) { const k = kayitli(i.id); k.taslak = { id, no: i.no, konu, adlar: avukatlari(i).map(a => a.ad).join(', ') }; await isYaz(k); }
  konuElle = null;
  uyar(`Taslak indirildi. Dosyayı Outlook'ta açıp kontrol ederek gönderin.${boy > BOYUT_UYARI ? ` Ekler ${Math.round(boy / 1048576)} MB; mail sunucusu reddedebilir.` : ''}`);
});
$('gMail').onclick = () => goster('mail'); $('gEvrak').onclick = () => goster('evrak');
$('yenile').onclick = () => calistir(listele);

// --- Avukatlar ---
const avSatir = (a = { id: crypto.randomUUID(), ad: '', eposta: '', aktif: true }) => {
  const s = el('tr', {}, el('td', {}, el('input', { value: a.ad, ariaLabel: 'Ad' })), el('td', {}, el('input', { value: a.eposta, type: 'email', ariaLabel: 'E-posta' })),
    el('td', {}, el('input', { type: 'checkbox', checked: a.aktif, ariaLabel: 'Aktif' })), el('td', {}, el('button', { onclick: () => {
      if (isler.some(i => !i.tamam && i.avukatlar.includes(a.id))) { $('avHata').textContent = `${a.ad} açık bir işte seçili. Önce o işi kapatın ya da kişiyi pasif yapın.`; return; }
      s.remove(); } }, 'Sil')));
  s.dataset.id = a.id; return s;
};
$('avukatlarAc').onclick = () => { $('avHata').textContent = ''; $('avSatir').replaceChildren(...avukatlar.map(avSatir)); if (!avukatlar.length) $('avSatir').append(avSatir()); $('avukatlar').showModal(); };
$('avEkle').onclick = () => { const s = avSatir(); $('avSatir').append(s); s.querySelector('input').focus(); };
$('avVazgec').onclick = () => $('avukatlar').close();
const avOku = () => [...$('avSatir').children].map(s => { const [ad, e, ak] = s.querySelectorAll('input'); return { id: s.dataset.id, ad: ad.value.trim().replace(/^@/, ''), eposta: e.value.trim(), aktif: ak.checked }; }).filter(a => a.ad || a.eposta);
$('avKaydet').onclick = async () => {
  const l = avOku(), kotu = l.find(a => !a.ad || !epostaMi(a.eposta));
  if (kotu) { $('avHata').textContent = `Ad veya e-posta geçersiz: ${kotu.ad || kotu.eposta}`; return; }
  avukatlar = l; await chrome.storage.local.set({ avukatlar }); $('avukatlar').close(); ciz();
};
$('avDisa').onclick = () => indir(new Blob([JSON.stringify(avOku().map(({ ad, eposta, aktif }) => ({ ad, eposta, aktif })), null, 2)], { type: 'application/json' }), 'avukatlar.json');
$('avIce').onclick = () => $('avDosya').click();
$('avDosya').onchange = async e => {
  try {
    const l = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(l)) throw 0;
    const var_ = new Set(avOku().map(a => a.eposta.toLowerCase()));
    for (const s of [...$('avSatir').children]) if (![...s.querySelectorAll('input')].slice(0, 2).some(i => i.value.trim())) s.remove();
    for (const a of l) if (typeof a?.ad === 'string' && typeof a.eposta === 'string' && !var_.has(a.eposta.toLowerCase())) $('avSatir').append(avSatir({ id: crypto.randomUUID(), ad: a.ad, eposta: a.eposta, aktif: a.aktif !== false }));
    $('avHata').textContent = '';
  } catch { $('avHata').textContent = 'Dosya okunamadı.'; }
  e.target.value = '';
};

// --- Ayarlar ---
let yeniLogo;
const logoYaz = () => { $('aLogoDurum').textContent = yeniLogo ? 'Logo ekli.' : 'Logo yok.'; };
$('ayarlarAc').onclick = () => { $('aOto').checked = ayarlar.otomatikAc; $('aKonu').value = ayarlar.konu; $('aSelam').value = ayarlar.selam; $('aImza').value = ayarlar.imza; $('aKapanis').value = ayarlar.kapanis; $('aBilgi').value = ayarlar.bilgi.join(', '); $('aLogo').value = ''; $('aHata').textContent = ''; yeniLogo = ayarlar.logo; logoYaz(); $('ayarlar').showModal(); };
$('aLogo').onchange = async e => {
  const d = e.target.files[0]; if (!d) return;
  if (!/^image\/(png|jpeg)$/.test(d.type) || d.size > 300000) { $('aHata').textContent = 'Logo PNG veya JPG ve en çok 300 KB olmalı.'; return; }
  const b = new Uint8Array(await d.arrayBuffer()); yeniLogo = { tur: d.type, veri: btoa(Array.from(b, c => String.fromCharCode(c)).join('')) }; $('aHata').textContent = ''; logoYaz();
};
$('aLogoSil').onclick = () => { yeniLogo = null; $('aLogo').value = ''; logoYaz(); };
$('aVazgec').onclick = () => $('ayarlar').close();
$('aKaydet').onclick = async () => {
  const bilgi = $('aBilgi').value.split(/[,;\s]+/).filter(Boolean), kotu = bilgi.find(e => !epostaMi(e));
  if (kotu) { $('aHata').textContent = `E-posta geçersiz: ${kotu}`; return; }
  ayarlar = { otomatikAc: $('aOto').checked, konu: $('aKonu').value.trim(), selam: $('aSelam').value.trim(), imza: $('aImza').value.trim(), kapanis: $('aKapanis').value.trim(), bilgi, logo: yeniLogo };
  await chrome.storage.local.set({ ayarlar }); $('ayarlar').close(); ciz();
};

const s = await chrome.storage.local.get(['avukatlar', 'ayarlar']);
avukatlar = s.avukatlar || []; ayarlar = { ...VARSAYILAN, ...s.ayarlar };
await calistir(async () => {
  isler = await isleriOku();
  // 0.2 kayıtları: tek avukat alanı listeye çevrilir, son gün önerisi eklenir.
  for (const i of isler) if (!i.avukatlar || i.sonGun === undefined) { i.avukatlar ||= i.avukat ? [i.avukat] : []; delete i.avukat; i.sonGun ??= sonGunOner(i.ulasma); i.gonderildi ||= 0; await isYaz(i); }
  for (const i of isler.filter(i => i.tamam && Date.now() - i.tamam > SAKLA_GUN * GUN * 1000)) { await isSil(i); isler.splice(isler.indexOf(i), 1); }
  await listele();
});
// UETS sekmesi yeni okunmamış bildirdiğinde liste tazelenir.
chrome.runtime.onMessage.addListener(m => { if (m?.t === 'yeniTebligat' && sekme === 'gunler' && !secili.size) calistir(listele); });
