// PDF'in ilk sayfalarından birim adı, dosya/karar no ve duruşma zamanını bulur. Bulamadığını boş bırakır; kullanıcı düzeltir.
const DUR = /:|\d{4}\/\d|^(dosya|soruşturma no|esas no|karar|taahh|sayı|konu|örnek no|e-tebl|kovuşturma|gerekçeli|iddianame|çağrı|tebliğ)/i;
const kucuk = s => s.toLocaleLowerCase('tr');
export const baslikYap = s => s !== s.toLocaleUpperCase('tr') ? s
  : kucuk(s).replace(/(^|[\s.(\-])(\p{L})/gu, (_, o, h) => o + h.toLocaleUpperCase('tr'));

/** ogeler: [{str,x,y,w,h}] (PDF koordinatı; y yukarı doğru artar) */
export function satirlar(ogeler) {
  const s = [];
  for (const o of ogeler.filter(o => o.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = s.find(l => Math.abs(l.y - o.y) < 3);
    if (l) l.o.push(o); else s.push({ y: o.y, o: [o] });
  }
  return s.map(l => {
    l.o.sort((a, b) => a.x - b.x);
    const bolum = [];
    for (const o of l.o) {
      const son = bolum.at(-1);
      if (son && o.x - son.bit < Math.max(12, o.h * 1.5)) { son.str += (o.x - son.bit > 0.8 && !/\s$/.test(son.str) ? ' ' : '') + o.str; son.bit = o.x + o.w; }
      else bolum.push({ str: o.str, bas: o.x, bit: o.x + o.w });
    }
    for (const b of bolum) b.str = b.str.replace(/\s+/g, ' ').trim();
    return { y: l.y, bolum, metin: bolum.map(b => b.str).join(' ') };
  });
}

export function ayikla(sayfalar) {
  const sonuc = { birim: '', dosyaNo: '', kararNo: '', durusma: '' };
  for (const ogeler of sayfalar) {
    const l = satirlar(ogeler), hepsi = l.map(x => x.metin).join('\n');
    if (!sonuc.birim) {
      const i = l.findIndex(x => x.bolum.some(b => /^T\.?\s?C\.?$/.test(b.str)));
      if (i >= 0) {
        const tc = l[i].bolum.find(b => /^T\.?\s?C\.?$/.test(b.str)), orta = (tc.bas + tc.bit) / 2, ad = [];
        let sonY = l[i].y;
        for (const x of l.slice(i + 1, i + 9)) {
          const uzak = b => Math.abs((b.bas + b.bit) / 2 - orta), b = x.bolum.filter(b => uzak(b) < 90 && !/\. ?\.|^\d+ ?-/.test(b.str)).sort((a, b) => uzak(a) - uzak(b))[0];
          if (!b) continue;
          if (sonY - x.y > 30 || DUR.test(b.str) || ad.length === 4) break;
          sonY = x.y;
          ad.push(baslikYap(b.str));
        }
        sonuc.birim = ad.join(' ');
      }
    }
    if (!sonuc.dosyaNo) {
      const m = /(Soruşturma|Dosya|Esas)\s*(?:No|Numarası)\s*[:.]?\s*(\d{4} ?\/ ?\d+)[ \t]*(Esas|Soruşturma|Talimat|İcra|(?:D|Değişik)\.?\s?İş)?/i.exec(hepsi);
      if (m) sonuc.dosyaNo = `${m[2].replace(/\s/g, '')} ${m[3] || (/dosya/i.test(m[1]) ? '' : m[1])}`.trim();
    }
    if (!sonuc.kararNo) sonuc.kararNo = /Karar\s*(?:No|Numarası)\s*[:.]?\s*(\d{4}\s?\/\s?\d+)/i.exec(hepsi)?.[1].replace(/\s/g, '') || '';
    if (!sonuc.durusma) {
      const g = /Duruşma\s*(?:Günü|Tarihi)\s*:?\s*(\d{2}[./]\d{2}[./]\d{4})/i.exec(hepsi), s = /Duruşma\s*Saati\s*:?\s*(\d{2}[:.]\d{2})/i.exec(hepsi);
      if (g) sonuc.durusma = [g[1].replace(/\//g, '.'), s?.[1]].filter(Boolean).join(' ');
    }
  }
  return sonuc;
}

/** UETS konusu: "Mahkeme adı [2026/807] [Mahkeme adı-barkod-0-2026/807]" */
export function konudan(konu) {
  const m = /^\s*(.+?)\s*\[\s*(\d{4}\s?\/\s?\d+)[^\]]*\]/.exec(konu || '');
  return m ? { birim: m[1], dosyaNo: m[2].replace(/\s/g, '') } : { birim: '', dosyaNo: '' };
}
/** Konudaki numara esastır; PDF'lerden yalnız aynı numarayı taşıyanların karar no ve duruşması alınır. */
export function kunyeBirlestir(konu, bulunan) {
  const k = konudan(konu);
  if (!k.dosyaNo) return kunyeSec(bulunan) || { birim: '', dosyaNo: '', kararNo: '', durusma: '' };
  const ayni = bulunan.filter(b => b.dosyaNo.split(' ')[0] === k.dosyaNo), ilk = a => ayni.find(b => b[a])?.[a] || '';
  return { birim: k.birim, dosyaNo: ilk('dosyaNo') || k.dosyaNo, kararNo: ilk('kararNo'), durusma: ilk('durusma') };
}

/** Künye tek evraktan alınır; üst yazı ile ekin numaraları birbirine karıştırılmaz. */
export const kunyeSec = l => l.find(b => b.dosyaNo) || l.find(b => b.birim) || null;

/** Üst yazı + ekler → indirilecek parçalar */
export function parcalar(ileti) {
  const d = ileti?.eyp_details || {}, sonuc = [], var_ = new Set();
  const ekle = (id, ad, tur) => { if (id == null || id === '' || var_.has(String(id))) return; var_.add(String(id)); sonuc.push({ id: String(id), ad: ad || `adsiz-ek-${sonuc.length}`, tur: tur || '', ...(!ad && { adsiz: true }) }); };
  ekle(d.BelgeId, d.DosyaAdi, d.MimeTuru);
  // HRF: harici referans (fiziki ek); indirilecek dosyası yoktur.
  const harici = [], bos = [];
  let sira = 0;
  for (const e of Object.values(d.Ekler || {})) {
    if (e?.Tur === 'HRF') { harici.push(e.Ad || e.Referans || 'Fiziki ek'); continue; }
    sira++;
    if (e?.Id == null || e.Id === '') bos.push(`${sira}. ek`); else ekle(e.Id, e.DosyaAdi, e.MimeTuru);
  }
  return { dosyalar: sonuc, harici, bos };
}
