'use strict';
// UETS sayfasında çalışır. Kullanıcının açık oturumuyla yalnız GET isteği yapar.
// Oturum anahtarı bu sekmeden çıkmaz: panele, saklanan kayda ya da başka bir adrese gönderilmez.
(() => {
  const API = 'https://api.etebligat.gov.tr/v1';
  const GELEN = 1, SAYFA = 100, AZAMI_SAYFA = 10, AZAMI_BAYT = 45 * 1024 * 1024;
  const ISARET = 'uetsIsDagitimGosterildi';
  const kimlikMi = v => /^[\w.\-]{1,100}$/.test(String(v));
  const anahtar = () => localStorage.getItem('accessToken');

  async function iste(yol) {
    const a = anahtar();
    if (!a) throw new Error('OTURUM');
    const y = await fetch(API + yol, { headers: { Authorization: 'Bearer ' + a } });
    if (y.status === 401) throw new Error('OTURUM');
    if (!y.ok) {
      const govde = await y.json().catch(() => null);
      throw new Error(govde?.message || `UETS yanıt vermedi (${y.status}).`);
    }
    return y;
  }

  // aralik yoksa bütün okunmamışlar; varsa o aralıktaki her durumdaki tebligat (saniye cinsinden).
  async function liste(aralik) {
    if (aralik && !(Number.isInteger(aralik.bas) && Number.isInteger(aralik.son) && aralik.bas < aralik.son)) throw new Error('Geçersiz tarih aralığı.');
    const suzgec = aralik ? `&starttime=${aralik.bas}&endtime=${aralik.son}` : '&status=delivered';
    const hepsi = [];
    for (let s = 0; s < AZAMI_SAYFA; s++) {
      const y = await iste(`/messages?sort=inserttime&folders_id=${GELEN}&count=${SAYFA}${s ? '&start=' + s * SAYFA : ''}${suzgec}`);
      const satirlar = await y.json();
      if (!Array.isArray(satirlar)) throw new Error('UETS listesi beklenen biçimde değil.');
      hepsi.push(...satirlar);
      if (satirlar.length < SAYFA) return { satirlar: hepsi, eksik: false };
    }
    return { satirlar: hepsi, eksik: true };
  }

  // DİKKAT: Bu istek tebligatı UETS'de açar. Yalnız kullanıcı onayladığında çağrılır.
  const ac = async id => {
    if (!kimlikMi(id)) throw new Error('Geçersiz tebligat.');
    return (await iste(`/messages/${encodeURIComponent(id)}?eyp_details=true`)).json();
  };

  async function parca(id, parcaId) {
    if (!kimlikMi(id) || !kimlikMi(parcaId)) throw new Error('Geçersiz evrak.');
    const blob = await (await iste(`/messages/${encodeURIComponent(id)}/parts/${encodeURIComponent(parcaId)}/_download`)).blob();
    if (blob.size > AZAMI_BAYT) throw new Error('Evrak 45 MB sınırını aşıyor; UETS sayfasından indirin.');
    const adres = await new Promise((tamam, hata) => {
      const o = new FileReader();
      o.onload = () => tamam(o.result); o.onerror = () => hata(o.error);
      o.readAsDataURL(blob);
    });
    return { tur: blob.type, veri: adres.slice(adres.indexOf(',') + 1) };
  }

  chrome.runtime.onMessage.addListener((ileti, gonderen, yanitla) => {
    if (gonderen.id !== chrome.runtime.id) return;
    const is = { durum: async () => ({ oturum: !!anahtar() }), liste: () => liste(ileti.aralik),
      ac: () => ac(ileti.id), parca: () => parca(ileti.id, ileti.parca) }[ileti?.t];
    if (!is) return;
    is().then(veri => yanitla({ veri }), h => yanitla({ hata: String(h?.message || h) }));
    return true;
  });

  // UETS sayfasının sağ altındaki düğme; paneli tek tıkla açar. Gölge kökte durur, sayfanın stilini etkilemez.
  function dugmeEkle() {
    if (document.getElementById('uets-is-dagitim-dugme')) return;
    const kap = document.createElement('div'), kok = kap.attachShadow({ mode: 'closed' }), d = document.createElement('button'), stil = new CSSStyleSheet();
    kap.id = 'uets-is-dagitim-dugme';
    stil.replaceSync(`button{position:fixed;right:24px;bottom:96px;z-index:2147483000;font:600 14px "Segoe UI",system-ui,sans-serif;color:#fff;background:#17454f;border:2px solid #fff;border-radius:8px;padding:11px 18px;cursor:pointer;box-shadow:0 2px 10px #0005}
      button:hover{background:#22606e}button:focus-visible{outline:3px solid #e0a030;outline-offset:2px}@media print{button{display:none}}`);
    kok.adoptedStyleSheets = [stil];
    d.textContent = 'İş Dağıtım'; d.title = 'UETS İş Dağıtım panelini aç';
    // Eklenti güncellendiyse bu sekmedeki eski betiğin bağlantısı kopar; sayfa yenilenince düzelir.
    d.onclick = () => { try { chrome.runtime.sendMessage({ t: 'panelAc' }).catch(() => {}); } catch { location.reload(); } };
    kok.append(d); document.documentElement.append(kap);
  }
  document.getElementById('uets-is-dagitim-dugme')?.remove();
  dugmeEkle();

  // Giriş yapılınca bir kez listeye bakar (tebligat açmaz); okunmamış varsa panel sekmesini açtırır.
  let calisiyor = false;
  async function kontrol() {
    if (!anahtar()) { sessionStorage.removeItem(ISARET); return; }
    if (calisiyor || sessionStorage.getItem(ISARET)) return;
    calisiyor = true;
    try {
      const { satirlar } = await liste();
      sessionStorage.setItem(ISARET, '1');
      if (satirlar.length) await chrome.runtime.sendMessage({ t: 'yeniTebligat' });
    } catch { sessionStorage.setItem(ISARET, '1'); /* panel elle açılabilir */ }
    finally { calisiyor = false; }
  }
  const zamanlayici = setInterval(() => { if (chrome.runtime?.id) kontrol(); else clearInterval(zamanlayici); }, 2500);
  kontrol();
})();
