"""Cover pictures for the sample homes. Needs `npm run dev` running and Python Playwright: python3 scripts/covers.py"""
import asyncio, base64, json, pathlib
from playwright.async_api import async_playwright
demo = pathlib.Path(__file__).parent.parent / 'public/demo'
async def main():
    homes = json.loads((demo / 'homes.json').read_text())['homes']
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'])
        pg = await b.new_page(); pg.on('pageerror', lambda e: print('ERR', e))
        await pg.goto('http://127.0.0.1:5190/scripts/covers.html'); await pg.wait_for_function('window.ready')
        for h in homes:
            color, depth = await pg.evaluate('([m, s]) => cover(m, s)', [h['rooms'][0]['model'], h['rooms'][0]['start']])
            (demo.parent / h['cover']).write_bytes(base64.b64decode(color)); (demo.parent / h['coverDepth']).write_bytes(base64.b64decode(depth))
        og, _ = await pg.evaluate('([m, s]) => cover(m, s, [1200, 630])', [homes[0]['rooms'][0]['model'], homes[0]['rooms'][0]['start']])
        (demo / 'og.jpg').write_bytes(base64.b64decode(og)); await b.close()
asyncio.run(main())
