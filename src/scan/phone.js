// Talks to the scanner of the iPhone app. The page asks for a scan and gets the measurements; then it fetches the distances, and only those pictures it really uses.
import { roomOfPhone } from './lidar.js';
import { bridge } from './can.js';

const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const PAINT = 800; // longest side of the photos that only help to paint the walls

const ask = (what, more) => bridge().postMessage({ do: what, ...more });
/** Is there a scan of which no room was made, because the page was closed in between or the owner wants to try again? */
export const hasScan = async () => { try { return (await ask('last', { look: true })).state === 'done'; } catch { return false; } };
/** The room is safe: the phone may forget the scan. */
export const forgetScan = () => { ask('forget').catch(() => {}); };

/** Opens the scanner, or takes the last scan again. Resolves with { dims, shots: [{ canvas, view, seen, extra }], openings, things }, with null if the owner closed it, or throws a text for the screen. */
export async function takeScan({ lang, onStep = () => {}, most, again }) {
  const r = await ask(again ? 'last' : 'scan', { lang });
  if (r.state === 'cancelled') return null; if (r.state !== 'done') throw new Error(r.why || 'The scan did not work out. Try again.');
  const raw = JSON.parse(r.scan); onStep(0.02);
  for (const [at, s] of raw.shots.entries()) { const b = s.dw ? bytes(await ask('depth', { at })) : null; s.depth = b?.length === s.dw * s.dh * 2 ? { mm: new Uint16Array(b.buffer), w: s.dw, h: s.dh } : null; onStep(0.02 + (0.4 * (at + 1)) / raw.shots.length); }
  const room = roomOfPhone(raw, most); if (!room) throw new Error('The scanner did not see enough of the room. Walk along all the walls and try again.');
  onStep(0.55); const shots = [];
  for (const { at, turn, keep, ...s } of room.shots) { shots.push({ ...s, canvas: await upright(new Blob([bytes(await ask('photo', { at }))], { type: 'image/jpeg' }), turn, keep, s.extra ? PAINT : Infinity) }); onStep(0.55 + (0.45 * shots.length) / room.shots.length); }
  return { ...room, shots };
}

// The camera lies on its side in the phone: turns the picture upright and cuts it so that the camera looks through its middle.
async function upright(blob, turn, [x, y, w, h], longest) {
  const im = await createImageBitmap(blob), [W, H] = turn % 2 ? [im.height, im.width] : [im.width, im.height], k = Math.min(1, longest / Math.max(W * w, H * h)), c = Object.assign(document.createElement('canvas'), { width: Math.round(W * w * k), height: Math.round(H * h * k) }), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.scale(c.width / (W * w), c.height / (H * h)); g.translate(-x * W, -y * H); g.translate(W / 2, H / 2); g.rotate((turn * Math.PI) / 2); g.drawImage(im, -im.width / 2, -im.height / 2); im.close(); return c;
}
