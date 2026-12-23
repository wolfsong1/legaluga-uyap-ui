import test from 'node:test'; import assert from 'node:assert/strict';
import { zipYap, guvenliAd } from '../lib/zip.js'; import { emlYap, epostaMi, govde } from '../lib/eml.js'; import { ayikla, parcalar } from '../lib/ayikla.js';
const o = (str, x, y, w = str.length * 5) => ({ str, x, y, w, h: 10 });
test('iki sütunlu çağrı kâğıdı', () => assert.deepEqual(ayikla([[o('T.C.', 190, 500, 20), o('ÇAĞRI KAĞIDI', 480, 500), o('Örnek Cumhuriyet', 160, 488, 80), o('Fikri Haklar Bürosu', 150, 476, 100), o('Başka sütun', 480, 476), o('Dosya No:', 30, 460), o('2026/12 Soruşturma', 130, 460), o('Duruşma Günü', 30, 440), o('25/02/2027', 130, 440), o('Duruşma Saati', 30, 430), o('11:30', 130, 430)]]),
  { birim: 'Örnek Cumhuriyet Fikri Haklar Bürosu', dosyaNo: '2026/12 Soruşturma', kararNo: '', durusma: '25.02.2027 11:30' }));
test('parçalar: üst yazı, ekler, fiziki ek, tekrar', () => assert.deepEqual(parcalar({ eyp_details: { BelgeId: 'a', DosyaAdi: 'u.pdf', Ekler: [{ Tur: 'DED', Id: 'b', DosyaAdi: 'k.pdf' }, { Tur: 'HRF', Ad: 'CD' }, { Tur: 'DED', Id: 'a' }] } }),
  { dosyalar: [{ id: 'a', ad: 'u.pdf', tur: '' }, { id: 'b', ad: 'k.pdf', tur: '' }], harici: ['CD'], bos: [] }));
test('güvenli ad', () => { assert.equal(guvenliAd('../a:b?.pdf'), '-a-b-.pdf'); assert.equal(guvenliAd('  '), 'evrak'); });
test('zip aynı adları ayırır', () => { const s = new TextDecoder().decode(zipYap([{ ad: 'İ.pdf', veri: new Uint8Array(2) }, { ad: 'İ.pdf', veri: new Uint8Array(1) }])); assert.match(s, /İ \(2\)\.pdf/); });
test('mail metni kaçışlanır, başlığa satır eklenemez', async () => {
  const isler = [{ no: 1, avukatlar: [{ ad: 'A', eposta: 'a@b.co' }, { ad: 'C', eposta: 'c@b.co' }], sonGun: '2026-12-15', not: '<img src=x>', birim: 'B', dosyaNo: '2026/1' }], ayarlar = { selam: 's', imza: '' };
  assert.ok(!govde({ isler, ayarlar }).html.includes('<img'));
  assert.match(govde({ isler, ayarlar }).duz, /1\. İş - @A, @C - .*\nB \| Dosya No: 2026\/1\nSon gün: 15\.12\.2026/);
  assert.ok(!/^Bcc:/m.test(await emlYap({ konu: 'x\r\nBcc: k@k.co', kime: isler[0].avukatlar, isler, ayarlar, ekler: [] }).text()));
  assert.ok(!epostaMi('a@b.co\r\nBcc:x@y.z')); });
import { kunyeSec } from '../lib/ayikla.js';
test('karar satırı dosya numarasına karışmaz; künye tek evraktan', () => {
  const b = ayikla([[o('T.C.', 290, 700, 20), o('ÖRNEK', 285, 688, 30), o('GENEL SORUŞTURMA BÜROSU', 240, 676, 120), o('Soruşturma No : 2026/5', 60, 650), o('Karar No : 2026/7', 60, 638)]]);
  assert.deepEqual(b, { birim: 'Örnek Genel Soruşturma Bürosu', dosyaNo: '2026/5 Soruşturma', kararNo: '2026/7', durusma: '' });
  assert.equal(kunyeSec([{ birim: 'x', dosyaNo: '' }, b]), b); });
import { konudan, kunyeBirlestir } from '../lib/ayikla.js';
test('UETS konusundan birim ve dosya no', () => {
  assert.deepEqual(konudan('Örnek 1. Ceza Mahkemesi [2026/8] [Örnek 1. Ceza Mahkemesi-500-0-2026/8]'), { birim: 'Örnek 1. Ceza Mahkemesi', dosyaNo: '2026/8' });
  assert.deepEqual(konudan('Serbest konu'), { birim: '', dosyaNo: '' }); });
test('başka dosyanın karar numarası alınmaz', () => {
  const b = [{ birim: 'S', dosyaNo: '2025/1 Soruşturma', kararNo: '2025/9', durusma: '' }, { birim: 'M', dosyaNo: '2026/8 Esas', kararNo: '', durusma: '01.02.2027 10:00' }];
  assert.deepEqual(kunyeBirlestir('M [2026/8] [x]', b), { birim: 'M', dosyaNo: '2026/8 Esas', kararNo: '', durusma: '01.02.2027 10:00' }); });
test('adı ya da kimliği olmayan ek bildirilir', () => {
  const p = parcalar({ eyp_details: { BelgeId: 'a', DosyaAdi: 'u.pdf', Ekler: [{ Tur: 'DED', Id: 'b' }, { Tur: 'DED' }] } });
  assert.equal(p.dosyalar[1].adsiz, true); assert.deepEqual(p.bos, ['2. ek']); });
