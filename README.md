# 3drieltor

Homes for rent that you can walk through before you visit. Owners photograph a room, the site turns the photos into a 3D space in the browser, and a floor plan always shows exactly where you are standing.

**Demo:** https://ditto1101.github.io/3drieltor/ (English, Oʻzbekcha, Русский)

On GitHub Pages the site is a demo: accounts, homes and approvals work, but they live only in your own browser. For real shared accounts run the server below.

## What it does

- **Photos to a room.** Four ordinary photos (one per wall) or one 360° photo. The owner drags points onto the wall corners and types the ceiling height; width and length are measured from the photos. JPEG, PNG, WebP and HEIC (iPhone, Samsung and others) all work, in every browser.
- **Walk.** Arrow keys or WASD, drag to look, click the floor or the plan to go there, joystick on phones, view from above. The plan shows your position, where you look and the distance to all four walls.
- **Moderation.** Every proposed home waits for an administrator, who walks through it and compares it with the original photos. Any later edit goes back to the queue. An owner's phone number is shown only to people who signed in.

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

Browser test of the whole journey (needs Python Playwright): `python3 test/browser/journey.py http://127.0.0.1:5190`, add `--phone`, `--webkit`, `--heic` (upload iPhone-style files), `--no-model`, or `--server <admin email> <password>` for a real server.

## How a photo becomes a room

1. `src/recon/views.js`: the four corners of a wall give the camera position, and with the ceiling height the size of the room.
2. `src/recon/depth.js`: [Depth Anything V2](https://huggingface.co/onnx-community/depth-anything-v2-small) runs in the browser (WebGPU, otherwise WebAssembly). Its relative depth is pinned to metres by the known walls.
3. `src/recon/bake.js`, `relief.js`: walls, floor and ceiling are painted from the photos without the furniture; furniture becomes its own mesh.
4. `src/recon/glb.js`: everything is packed into one GLB of about 1 MB with the floor map for walking.

## Good to know

- HEIC photos are opened by the browser itself where it can (Safari); elsewhere a decoder of about 0.5 MB is downloaded the first time one is chosen. The photo is still not sent anywhere for that.
- Measuring accuracy in simulation: with corners marked within 0.5% of the photo width, half of the rooms are measured within about 1% and nine in ten within 3% (6% when the lens is unknown). It has not been compared with a tape measure in real homes yet.
- The room is modelled as a box. L-shaped rooms and sloping ceilings come out simplified.
- What no photo shows is filled with similar colours; the share seen in photos is shown on every home.
- The depth model (about 50 MB) is downloaded once from Hugging Face. If it cannot run, the room is built without separate furniture and the owner is told so.

## Credits

Sample rooms are made from panoramas by [Poly Haven](https://polyhaven.com) (CC0). Sample listings are invented. Fonts: Geologica and Golos Text (OFL). HEIC decoder: [libheif](https://github.com/strukturag/libheif) and libde265 (LGPL-3.0), from the unmodified package [libheif-js](https://github.com/catdad-experiments/libheif-js), served as separate files.
