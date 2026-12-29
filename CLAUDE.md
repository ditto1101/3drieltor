# 3drieltor

Ijara uylari sayti: suratlardan brauzerda 3D xona yigʻiladi, ichida yuriladi, rejada turgan joy koʻrinadi. Foydalanuvchi taklif qiladi → administrator tasdiqlaydi → saytda koʻrinadi.

- Repo: `ditto1101/3drieltor` (public), sayt: https://ditto1101.github.io/3drieltor/ — `main` ga push = Pages deploy (Actions). `gh` faol akkaunti boshqa: `export GH_TOKEN=$(gh auth token -u ditto1101)`.
- Ikki rejim, bitta kod: Pages = **demo** (maʼlumot tashrif buyuruvchining brauzerida, IndexedDB); haqiqiy hisoblar = `npm run build:server && npm start` (Node + SQLite, port 8132). Server hali hech qayerga qoʻyilmagan.
- Qoidalar va moderatsiya `src/shared/` da, ikkala rejim ham shuni ishlatadi. Oʻzgartirsang `test/server.test.js`.
- 3D quvur `src/recon/` (sof JS, Node'da ham ishlaydi). Oʻlchov birligi metr; burchak (0,0,0) — D va A devor orasi, pol; A=-z, B=+x, C=+z, D=-x.
- Suratlar: 4 devor majburiy + 6 tagacha qoʻshimcha (`rules.js`, `studio/assemble.js` qaysi surat qaysi devorniki ekanini taqsimlaydi).
- Xona shakli: `dims.outline` (pol burchaklari; boʻlmasa oddiy quti), `shape.js` topadi, `studio/shaper.js` da qoʻlda tuzatiladi. Har nomzod shaklga surat masshtabi qayta oʻlchanishi shart, aks holda erker topilmaydi.
- Burchaklarni sayt oʻzi topadi: `scan.js` (DA3, hamma surat birga) → `align.js` (xona qutisi) → `edges.js` (toʻgʻri chiziqlar) → `tie.js` (suratlarni bir-biriga bogʻlash) → `shape.js` → yana `tie.js`. 360° surat eski yoʻlda (DA2). Koʻp suratli xona `src/walk/layers.js` da qatlamlab koʻrsatiladi (`extras.layered`), shuning uchun har surat GLB ichida butun turishi shart.
- **Yorugʻlik** `src/recon/light.js`: hamma surat bitta yorugʻlikka keltiriladi (oynaga qaragan qorongʻi surat ham). **Toʻsilgan joy** `behind.js`: buyumning oldidagi narsa ortida qolgan qismi toʻldiriladi — faqat gorizontal yuzalar (stol, karavot): tik yuzada taxmin koʻp adashdi. GLB'da `behind_k` (koʻruvchida `furniture_k` bilan birga koʻrinib-yoʻqoladi, eski fayllarda yoʻq — bu normal).
- Suratlar GLB ichida WebP (`picture.worker.js`, 2 yordamchi oqim); Safari yozolmaydi → JPEG. `encodePicture` ikkalasini ham qaytarishi mumkin, turini `glb.js` baytlardan biladi.
- Sekin qurilmada yurganda tiniqlik oʻzi pasayadi, toʻxtaganda qaytadi: `src/walk/pace.js`.
- Sinab koʻrilib, rad etilgan (qayta urinma): chuqurlik chetini surat rangiga moslash (parcha-parcha qiladi), pol/devorda suratlar «ovoz berishi» (shkaf va quyosh nurini buzadi), mayda parchalarni yashirish va devordagi buyum chetini yana kengaytirish (oʻlchovda foyda yoʻq, ikkinchisi yangi dogʻ qoʻshadi).
- Telefon raqami: kamida 9 ta oʻz raqami (`digitsLeft`, `rules.js`; 998 kodi hisobga kirmaydi).
- **Joylar** `src/shared/places.js` (120 shahar = rasmiy son, Toshkentning 12 tumani, koordinata + qidiruv) va `borders.js` (tuman chegaralari). Roʻyxatda yoʻq joy kiritilmaydi, server ham tekshiradi. «Yangi Toshkent» hali yoʻq (2026-11 da hokimlik tuzilgan, hudud birligi emas) — rasmiylashsa `places.js` ga qoʻshiladi.
- Uy maydonlari: `city, district, near, at [lat,lon]|null, kind, roomCount 2–10, amenities[]`; eski yozuvlar oʻqilganda `modernHome()` (`rules.js`) oʻgiradi. 1 xonali uy hozir mumkin emas (Dostonning 2026-12-29 dagi soʻrovi: 2 dan 10 gacha).
- **Filtrlar** `src/filters.js` — roʻyxat va xarita uchun bitta, manzilda saqlanadi. Tanlash maydoni `src/combo.js` (`<x-combo>`).
- **Xarita** `src/map/` (MapLibre + OpenFreeMap, kalitsiz), sahifa `#/map`, `?home=id`. Narx belgisi `.pin` `.pin-at` ichida: MapLibre `.pin-at` ni siljitadi, unga CSS transform/position qoʻyma. Xarita worker'i build'da `.js` nomi bilan chiqadi (`vite.config.js`).
- Menyu enga sigʻmasa oʻzi yigʻiladi (`foldMenu`, `main.js`) — yangi havola qoʻshsa ham media-soʻrov tuzatish shart emas.
- Sinov uchun mijoz suratlarini repoga qoʻyma: `test/made-up-room.js`, `test/shape-room.js` (sunʼiy xonalar) va `public/demo/photos` bor.
- Surat ochish `src/studio/photo.js`: avval brauzerning oʻzi, boʻlmasa HEIC uchun `heic.worker.js` (libheif, faqat kerakda yuklanadi). Linza (EXIF) `lens.js` da, JPEG va HEIC uchun bitta.
- Sariq rang (`--you`) faqat «siz shu yerdasiz» degani, bezak uchun ishlatilmaydi.
- Matnlar inglizcha kalit; yangi matn qoʻshilsa `src/i18n/uz.js` va `ru.js` ga ham (npm test tekshiradi).
- Namuna uylar: `scripts/build-room.mjs` (panorama → glb), `homes.mjs` (homes.json), `covers.py` (muqovalar), `sample-photos.mjs`.
- Toʻliq brauzer sinovi: `python3 test/browser/journey.py <url>` (`--phone`, `--webkit`, `--heic`, `--no-model`, `--server email parol`); joy/xarita chekka holatlari: `test/browser/places.py <url>`.
- **iPhone ilovasi** `ios/` (SwiftUI, iOS 17+, xcodegen'siz qoʻlda yozilgan loyiha, papkalar avto-sinxron): sayt WKWebView'da + LiDAR skaner (RoomPlan). LiDAR faqat iPhone Pro'da; Android, boshqa iPhone va brauzer suratdan ishlaydi (Dostonning qarori 2026-12-29). Jamoa raqami repoda yoʻq: `DEVELOPMENT_TEAM=…` buyruqda beriladi (imzo — xotiradagi `reference_codesign_sertifikat.md`).
- Skaner quvuri: `ios/App/Scanner.swift` (RoomPlan + kadrlar, poza ARAnchor bilan tuzatiladi, chuqurlik mm) → koʻprik `src/scan/phone.js` (`scan/last/depth/photo/forget`) → `src/scan/lidar.js` (`roomOfPhone`: pol shakli, kamera, siljishni devorlarga moslash, eng yaxshi 10 surat + 20 tagacha faqat boʻyash uchun `extra`) → `measuredRatio` (`depth.js`) → odatdagi `buildRoom`. Hisob-kitobning hammasi JS'da: yaxshilash uchun ilovani qayta oʻrnatish shart emas, faqat sayt deploy.
- RoomPlan ishga tushganda kadrlardan `sceneDepth` yoʻqolishi mumkin — `askForDepth()` qayta yoqadi; baribir boʻlmasa mebel RoomPlan qutilaridan olinadi (`imagined`).
- Skanersiz sinash: `node scripts/made-up-scan.mjs <papka>` → simulyatorda `-recorded <papka> -site <url> -fresh YES`; toʻliq yoʻl: `Flow` sxemasi (`TEST_RUNNER_SITE`, `TEST_RUNNER_SCAN`), brauzerda `test/browser/lidar.py <url> <papka>`. Debug build ishlatilgan skanerni `Caches/used-scan` da qoldiradi (Mac'ga olib sozlash uchun). Haqiqiy xona skanerlari shaxsiy: repoga qoʻyma.
