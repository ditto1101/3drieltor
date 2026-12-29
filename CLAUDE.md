# 3drieltor

Ijara uylari sayti: suratlardan brauzerda 3D xona yigʻiladi, ichida yuriladi, rejada turgan joy koʻrinadi. Foydalanuvchi taklif qiladi → administrator tasdiqlaydi → saytda koʻrinadi.

- Repo: `ditto1101/3drieltor` (public), sayt: https://ditto1101.github.io/3drieltor/ — `main` ga push = Pages deploy (Actions). `gh` faol akkaunti boshqa: `export GH_TOKEN=$(gh auth token -u ditto1101)`.
- Ikki rejim, bitta kod: Pages = **demo** (maʼlumot tashrif buyuruvchining brauzerida, IndexedDB); haqiqiy hisoblar = `npm run build:server && npm start` (Node + SQLite, port 8132). Server hali hech qayerga qoʻyilmagan.
- Qoidalar va moderatsiya `src/shared/` da, ikkala rejim ham shuni ishlatadi. Oʻzgartirsang `test/server.test.js`.
- 3D quvur `src/recon/` (sof JS, Node'da ham ishlaydi). Oʻlchov birligi metr; burchak (0,0,0) — D va A devor orasi, pol; A=-z, B=+x, C=+z, D=-x.
- Suratlar: 4 devor majburiy + 6 tagacha qoʻshimcha (`rules.js`, `studio/assemble.js` qaysi surat qaysi devorniki ekanini taqsimlaydi).
- Xona shakli: `dims.outline` (pol burchaklari; boʻlmasa oddiy quti), `shape.js` topadi, `studio/shaper.js` da qoʻlda tuzatiladi. Har nomzod shaklga surat masshtabi qayta oʻlchanishi shart, aks holda erker topilmaydi.
- Burchaklarni sayt oʻzi topadi: `scan.js` (DA3, hamma surat birga) → `align.js` (xona qutisi) → `edges.js` (toʻgʻri chiziqlar) → `tie.js` (suratlarni bir-biriga bogʻlash) → `shape.js` → yana `tie.js`. 360° surat eski yoʻlda (DA2). Koʻp suratli xona `src/walk/layers.js` da qatlamlab koʻrsatiladi (`extras.layered`), shuning uchun har surat GLB ichida butun turishi shart.
- Sinov uchun mijoz suratlarini repoga qoʻyma: `test/made-up-room.js`, `test/shape-room.js` (sunʼiy xonalar) va `public/demo/photos` bor.
- Surat ochish `src/studio/photo.js`: avval brauzerning oʻzi, boʻlmasa HEIC uchun `heic.worker.js` (libheif, faqat kerakda yuklanadi). Linza (EXIF) `lens.js` da, JPEG va HEIC uchun bitta.
- Sariq rang (`--you`) faqat «siz shu yerdasiz» degani, bezak uchun ishlatilmaydi.
- Matnlar inglizcha kalit; yangi matn qoʻshilsa `src/i18n/uz.js` va `ru.js` ga ham (npm test tekshiradi).
- Namuna uylar: `scripts/build-room.mjs` (panorama → glb), `homes.mjs` (homes.json), `covers.py` (muqovalar), `sample-photos.mjs`.
- Toʻliq brauzer sinovi: `python3 test/browser/journey.py <url>` (`--phone`, `--webkit`, `--heic`, `--no-model`, `--server email parol`).
