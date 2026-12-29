# 3drieltor

Homes for rent that you can walk through before you visit. Owners photograph a room, the site turns the photos into a 3D space in the browser, and a floor plan always shows exactly where you are standing.

**Demo:** https://ditto1101.github.io/3drieltor/ (English, Oʻzbekcha, Русский)

On GitHub Pages the site is a demo: accounts, homes and approvals work, but they live only in your own browser. For real shared accounts run the server below.

## What it does

- **Photos to a room.** Four ordinary photos, one per wall, are required; up to six more from the corners and the middle make the room better. Or one 360° photo. The site finds the wall corners itself and puts each photo on its wall; the owner checks them, drags a point where needed, and types the ceiling height. Width and length are measured from the photos. On a 360° photo the owner marks the corners. JPEG, PNG, WebP and HEIC (iPhone, Samsung and others) all work, in every browser.
- **Rooms of any floor plan.** Columns, niches, bays, L-shapes and cut-off corners are found in the photos and shown as lines over them. The owner can slide walls and corners, add a column or a niche, or go back to a plain rectangle.
- **Walk.** Arrow keys or WASD, drag to look, click the floor or the plan to go there, joystick on phones, view from above. The plan shows your position, where you look and the distance to all four walls.
- **Places from a list.** Owners choose one of the 120 cities of Uzbekistan, and in Tashkent one of its 12 districts, by typing (Latin or Cyrillic, old names and slips are understood) or from the list; nothing else can be entered. A point on the map is optional and is checked against the district.
- **Filters and the map.** City, districts, rent, rooms (2 to 10), area, flat or house, floor, comforts. They are kept in the address, so a search can be shared, and work the same in the list and on the map (`#/map`), where every home is a price tag and buildings rise in 3D when you come close.
- **Moderation.** Every proposed home waits for an administrator, who walks through it and compares it with the original photos. Any later edit goes back to the queue. An owner's phone number is shown only to people who signed in.

## The iPhone app

`ios/` is a small app around this site. On iPhones with LiDAR (the Pro models since the 12 Pro) its studio has one more way to make a room: walk around with the phone. Apple's RoomPlan measures walls, doors, windows and furniture, the app keeps sharp pictures with the exact place of the camera and the distances the laser measured, and `src/scan/lidar.js` turns all of that into the same kind of room as the photos do. No depth model is downloaded, no corners are marked, sizes are real metres. In a browser, on other iPhones and on Android nothing changes: rooms are built from photos.

- Build: open `ios/Rieltor3D.xcodeproj` in Xcode 26 or newer, choose your team, run. On the command line: `xcodebuild -project ios/Rieltor3D.xcodeproj -scheme Rieltor3D -destination id=<phone> DEVELOPMENT_TEAM=<team> build`.
- The simulator has no LiDAR. `node scripts/made-up-scan.mjs <folder>` writes a scan of a made-up room; start the app with `-recorded <folder>` (and `-site http://127.0.0.1:5190/` for a local site) and it stands in for one. The scheme `Flow` walks through everything that way, `test/browser/lidar.py` does the same in a browser.
- The phone sends its measurements as they are and the page does the thinking, so rooms get better without a new version of the app. A scan stays on the phone until its room is kept, then it is deleted.

## Run it

Needs Node 24.

```sh
npm install
npm run dev          # http://127.0.0.1:5190, demo mode
npm test             # geometry, 3D building, walking, server, dictionaries
```

With real accounts:

```sh
npm run build:server
cp .env.example .env
npm start                                  # http://127.0.0.1:8132
npm run admin -- grant you@example.com     # after registering on the site
```

Data is kept in `server/data` (SQLite and uploaded files): back up that folder. Behind nginx set `TRUST_PROXY=1` and allow request bodies up to 20 MB. To let the GitHub Pages site use your server, set the repository variable `API` to its https address and add the site to `ALLOWED_ORIGINS`.

Browser test of the whole journey (needs Python Playwright): `python3 test/browser/journey.py http://127.0.0.1:5190`, add `--phone`, `--webkit`, `--heic` (upload iPhone-style files), `--no-model`, or `--server <admin email> <password>` for a real server. `test/browser/places.py <url>` checks the place fields and the map in unusual situations (no tiles, no location, a broken address).

## How a photo becomes a room

1. `src/recon/scan.js`, `align.js`, `edges.js`: [Depth Anything 3](https://huggingface.co/onnx-community/depth-anything-v3-small) looks at all photos together in the browser (WebGPU, otherwise WebAssembly). Straight lines in each photo give the direction of its camera, one box is fitted to all photos at once, and its edges are pulled onto the real edges in the pictures. That gives the corners.
2. `src/recon/tie.js`: what two photos both show on a wall must be in one place, so the cameras are moved until they agree (in a real office from 20 cm apart to about 3 cm). `shape.js` then asks for every step, column, niche, bay and cut-off corner whether the photos agree with it better than with a plain box.
3. `src/recon/views.js`: the four corners of a wall give the camera position, and with the ceiling height the size of the room. `depth.js` pins the depth to metres, surface by surface. A 360° photo goes through [Depth Anything V2](https://huggingface.co/onnx-community/depth-anything-v2-small) instead, window by window.
4. `src/recon/light.js`: photos exposed differently, and those taken against a window, are brought to one light. `bake.js`, `relief.js`: walls, floor and ceiling are painted from the photos without the furniture; furniture becomes its own mesh. `behind.js`: a table goes on behind the laptop that stands on it, so there is no hole when you walk around.
5. `src/recon/glb.js`: everything is packed into one GLB of 1 to 4 MB with the floor map for walking; pictures are WebP where the browser can write it.
6. `src/walk/layers.js`: a room made of several photos is shown in layers. The photo that suits your view best is shown whole, the others fill in what it could not see, and one gives way to the next as you walk.

## Good to know

- HEIC photos are opened by the browser itself where it can (Safari); elsewhere a decoder of about 0.5 MB is downloaded the first time one is chosen. The photo is still not sent anywhere for that.
- Measuring accuracy in simulation: with corners marked within 0.5% of the photo width, half of the rooms are measured within about 1% and nine in ten within 3% (6% when the lens is unknown). It has not been compared with a tape measure in real homes yet.
- Walls are upright and the ceiling is flat: sloping ceilings and stairs come out simplified. Steps in a wall smaller than about 20 cm are not looked for, and the slant of a bay is sometimes missed; both can be set by hand.
- At the small picture size used on phones the corners of a difficult room are now and then off and have to be dragged.
- Furniture is seen only from where the photos were taken. From those spots a room looks like the photos; in between, things close to you can look bent or cut off. More photos of an emptier room look better.
- The map needs the internet: its tiles come from OpenFreeMap, which therefore sees which part of the map a visitor looks at. Without it the list and the proposal form still work. A point an owner puts on the map is visible to everyone; without one the home stands in the middle of its district or city and is marked as approximate.
- What no photo shows is filled with similar colours; the share seen in photos is shown on every home.
- The depth model (105 MB for photos, about 50 MB for a 360° photo) is downloaded once from Hugging Face and kept by the browser. If it cannot run, the owner marks the corners by hand, the room is built without separate furniture and the owner is told so. The scan needs about 1 GB of memory; a phone that runs out of it marks by hand on the next try.

## Credits

Sample rooms are made from panoramas by [Poly Haven](https://polyhaven.com) (CC0). Sample listings and their places are invented. Map: [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org), data from [OpenStreetMap](https://www.openstreetmap.org/copyright), drawn by [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause). The places and district borders in `src/shared/places.js` and `borders.js` are taken from OpenStreetMap (ODbL) and checked against the lists of cities in Wikipedia and Wikidata. Fonts: Geologica and Golos Text (OFL). HEIC decoder: [libheif](https://github.com/strukturag/libheif) and libde265 (LGPL-3.0), from the unmodified package [libheif-js](https://github.com/catdad-experiments/libheif-js), served as separate files.
