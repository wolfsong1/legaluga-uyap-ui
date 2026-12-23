# UETS İş Dağıtım

Okunmamış UETS tebligatlarını evraklarıyla ayrı bir sekmede gösterir. Not ve sorumlu avukat eklenince, her iş için bir ZIP içeren Outlook mail taslağı hazırlar. Legaluga UYAP Asistanı ile aynı Chrome'da yan yana çalışır; onun dosyalarını değiştirmez ve kodunu içermez.

## Kurulum
1. ZIP'i kalıcı bir klasöre çıkarın.
2. Chrome'da `chrome://extensions` adresini açın, **Geliştirici modu**'nu açın.
3. **Paketlenmemiş öğe yükle** ile içinde `manifest.json` olan klasörü seçin.
4. Açık UETS sekmesi varsa F5 ile yenileyin.

## Kullanım
1. UETS'ye her zamanki gibi girin. Okunmamış tebligat varsa panel açılır; eklenti simgesiyle de açabilirsiniz.
2. İlk kullanımda **Avukatlar** ve **Ayarlar** ekranlarını doldurun.
3. **Gün seç**: günleri belirleyin, tebligatları tek tek ya da gün gün işaretleyin, evrakları getirin.
4. **İşler ve mail**: avukatı seçin, notu yazın, birim ve dosya numarasını kontrol edin.
5. **Mail taslağı oluştur** ile inen `.eml` dosyasını Outlook'ta açın ve gönderin.
6. **Maili gönderdim, işleri tamamla** deyin.

## Bilinmesi gerekenler
- Listeyi okumak tebligatı açmaz. "İzleyen 5. gün" takvim hesabıdır; süre tespiti değildir.
- **5 günü dolmuş** etiketi, UETS'nin okundu saydığı ama açılmamış olabilecek tebligatı gösterir.
- Yalnız UETS'nin "Tebligatlarım" klasörü okunur; arşive ya da başka klasöre taşınanlar listelenmez.
- Oturum anahtarı UETS sekmesinden çıkmaz. Evrak ve notlar bu Chrome profilinde şifreli durur; indirilen `.eml` şifresizdir.
- Tamamlanan işlerin yerel evrakı 30 gün sonra silinir. Eklentiyi kaldırmak bütün yerel kaydı siler.
- Birim ve dosya no tebligat konusundan; karar no ve duruşma, metin katmanı olan ve aynı dosya numarasını taşıyan PDF'lerden okunur.
- UETS'nin belgelenmiş bir herkese açık API'si değildir; site değişirse eklenti güncelleme ister.

## Test
`npm test` (Node 22+). PDF okuma: `pdfjs-dist` (Apache 2.0, `vendor/PDFJS.LICENSE`).
