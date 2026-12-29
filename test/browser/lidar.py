# The studio inside the iPhone app, with a recorded scan in place of a phone:
# python3 test/browser/lidar.py <url> <scan folder> [--webkit] [--shots <folder>]
import asyncio, base64, json, sys
from pathlib import Path
from playwright.async_api import async_playwright

args = sys.argv[1:]; url, scan = args[0], Path(args[1]); shots = Path(args[args.index('--shots') + 1]) if '--shots' in args else None
BRIDGE = """Object.defineProperty(window, 'phoneScanner', { value: { version: 1, lidar: true } });
const h = { scanner: { postMessage: (m) => window.phone(m) } }; if (window.webkit) Object.defineProperty(window.webkit, 'messageHandlers', { value: h, configurable: true }); else window.webkit = { messageHandlers: h };"""
good = bad = 0
def ok(cond, what):
    global good, bad
    good, bad = good + bool(cond), bad + (not cond); print('ok  ' if cond else 'FAIL', what)

async def main():
    asked, answers, left = [], ['cancelled', 'failed', 'done'], [False]
    async def phone(m):
        asked.append(m)
        if m['do'] == 'scan':
            a = answers.pop(0); left[0] = a == 'done'; return {'state': a, 'why': 'Too hot.'} if a != 'done' else {'state': 'done', 'scan': (scan / 'scan.json').read_text()}
        if m['do'] == 'last': return {'state': 'done', 'scan': '' if m.get('look') else (scan / 'scan.json').read_text()} if left[0] else {'state': 'none'}
        if m['do'] == 'forget': left[0] = False; return True
        return base64.b64encode((scan / f"{m['at']}.{'jpg' if m['do'] == 'photo' else 'depth'}").read_bytes()).decode()
    async with async_playwright() as p:
        b = await (p.webkit.launch() if '--webkit' in args else p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']))
        c = await b.new_context(viewport={'width': 393, 'height': 760}, device_scale_factor=2, has_touch=True, is_mobile='--webkit' not in args); pg = await c.new_page(); errors = []
        pg.on('pageerror', lambda e: errors.append(str(e))); sent = []; pg.on('request', lambda r: sent.append(r.url) if r.method != 'GET' else None)
        async def shot(n):
            if shots: shots.mkdir(parents=True, exist_ok=True); await pg.screenshot(path=str(shots / f'{n}.png'))
        await pg.expose_function('phone', phone); await pg.add_init_script(BRIDGE)
        await pg.goto(url + '?lang=en#/sign-in'); await pg.click('text=Enter as an owner'); await pg.wait_for_selector('.account', state='detached')
        await pg.goto(url + '?lang=en#/propose'); await pg.click('text=Build the first room'); await pg.locator('.studio').wait_for()
        start = pg.locator('.studio footer .btn').last; ok(await pg.locator('.seg-big.three button[aria-pressed=true]').count() == 1, 'the scan comes first in the app'); await shot('1-setup')
        ok(await pg.evaluate('document.documentElement.scrollWidth<=innerWidth && document.querySelector(".studio").scrollWidth<=innerWidth'), 'it fits the phone')
        await start.click(); await pg.wait_for_timeout(400); ok(await pg.locator('.studio .setup.lidar').count() == 1 and not await pg.locator('.note.bad').count(), 'closing the scanner leads back')
        await start.click(); await pg.locator('.note.bad').wait_for(); ok('Too hot.' in await pg.locator('.note.bad').inner_text(), 'what went wrong is said')
        t = asyncio.get_event_loop().time(); await start.click(); await pg.locator('.studio .steps').wait_for(); await shot('2-build')
        await pg.locator('.studio .result').wait_for(timeout=90000); ok(True, f"the room is built, {asyncio.get_event_loop().time() - t:.1f} s"); await pg.wait_for_timeout(3500); await shot('3-result')
        text = await pg.locator('.result .muted.num').inner_text(); print('     ', text); ok('5.0' in text and '6.0' in text and '2.7' in text and '26.2' in text, 'its size is right')
        ok(sum(m['do'] == 'depth' for m in asked) == 28 and 10 <= sum(m['do'] == 'photo' for m in asked) < 28 and not any(m['do'] == 'forget' for m in asked), 'only the pictures that are used were fetched')
        await pg.locator('.studio footer .btn').first.click(); again = pg.get_by_text('Use the last scan'); await again.wait_for(); await shot('5-again'); await again.click(); await pg.locator('.studio .result').wait_for(timeout=90000); ok(True, 'a room can be built again from the last scan'); await pg.locator('.shot img').wait_for(timeout=30000)
        await pg.fill('[name=room]', 'Scanned room'); await pg.locator('.studio footer .btn').last.click(); await pg.locator('.room-cards img').first.wait_for(timeout=30000)
        ok(asked[-1]['do'] == 'forget', 'the phone forgets the scan once the room is safe'); draft = await pg.evaluate("(async()=>{const v=Object.values(localStorage).map(s=>{try{return JSON.parse(s)}catch{return null}}).find(o=>o?.v?.rooms?.length||o?.rooms?.length);return (v?.v??v)?.rooms?.[0]??null})()")
        ok(draft is None or (draft['method'] == 'lidar' and 4 <= len(draft['photos']) <= 10 and len(draft['dims']['outline']) == 6), f"it is kept as a scanned room {draft and (draft['method'], len(draft['photos']))}"); await shot('4-kept')
        ok(not errors, f'no errors {errors[:3]}'); ok(not sent or '--server' in args, f'nothing was sent anywhere {sent[:2]}'); await b.close()
    print(f'{good} ok, {bad} failed'); sys.exit(bad > 0)
asyncio.run(main())
