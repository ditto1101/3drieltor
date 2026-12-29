"""The whole journey in a real browser: propose, send back, correct, approve, see it, walk in it.

python3 test/browser/journey.py <site url> [--server admin@mail password] [--webkit] [--phone] [--heic] [--shots DIR]
Needs Python Playwright. --heic uploads the photos as iPhone files. Demo mode uses the demo accounts; --server creates its own owner and renter.
"""
import argparse, asyncio, sys, time
from playwright.async_api import async_playwright

a = argparse.ArgumentParser(); a.add_argument('url'); a.add_argument('--server', nargs=2); a.add_argument('--webkit', action='store_true'); a.add_argument('--heic', action='store_true'); a.add_argument('--phone', action='store_true'); a.add_argument('--shots'); a.add_argument('--no-model', action='store_true')
o = a.parse_args(); BASE = o.url.rstrip('/') + '/'; bad = []; n = 0; stamp = str(time.time_ns() // 1000)

async def main():
    async with async_playwright() as p:
        b = await (p.webkit.launch() if o.webkit else p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu']))
        size = {'width': 390, 'height': 844} if o.phone else {'width': 1440, 'height': 860}
        ctx = await b.new_context(viewport=size, locale='en-US', has_touch=o.phone, is_mobile=o.phone and not o.webkit); pg = await ctx.new_page(); pg.set_default_timeout(15000)
        noise = ('Lit is in dev', 'GPU stall', 'responded with a status of 4') + (("Couldn't load texture blob:",) if o.webkit else ()) + (('ERR_FAILED', 'depth on', 'scan:', 'scanner on', 'net::', 'Failed to fetch', 'Load failed') if o.no_model else ())
        pg.on('console', lambda m: bad.append(f'console {m.type}: {m.text[:300]}') if m.type in ('error', 'warning') and not any(x in m.text for x in noise) else None)
        # WebKit itself reports a room download (or its pictures) cancelled by leaving the page; a download the page still needs is logged by the site as an error.
        gone = lambda e: o.webkit and 'due to access control checks' in str(e)
        pg.on('pageerror', lambda e: print('note: a download was cancelled by leaving') if gone(e) else bad.append(f'page error: {str(e)[:300]}'))
        if o.no_model: await ctx.route('**/huggingface.co/**', lambda r: r.abort())
        async def shot(name):
            if o.shots: await pg.screenshot(path=f'{o.shots}/{name}.png')
        def ok(cond, what):
            global n; n += 1; print(('ok   ' if cond else 'FAIL ') + what); cond or bad.append(what)
        async def go(path, wait=None):
            await pg.goto(BASE + '?lang=en#' + path); await pg.wait_for_selector(wait or '#main .view *')
        async def leave():
            if o.phone: await pg.click('.burger')
            await pg.click('text=Sign out'); await pg.wait_for_selector('text=You are signed out.')
        async def enter(role):
            await go('/sign-in', '.account form')
            if not o.server: await pg.click(f'text=Enter as {"an administrator" if role == "admin" else "an owner" if role == "owner" else "a renter"}')
            elif role == 'admin': await pg.fill('[name=email]', o.server[0]); await pg.fill('[name=password]', o.server[1]); await pg.click('form .btn')
            elif role in known: await pg.fill('[name=email]', f'{role}{stamp}@example.com'); await pg.fill('[name=password]', 'long enough 1'); await pg.click('form .btn')
            else:
                known.add(role); await pg.click('form .text'); await pg.fill('[name=name]', f'Test {role}'); await pg.fill('[name=email]', f'{role}{stamp}@example.com'); await pg.fill('[name=password]', 'long enough 1'); await pg.click('form .btn')
            await pg.wait_for_selector('.account', state='detached')
        known = set(); title = f'Test flat {stamp}'

        await go('/propose'); await pg.wait_for_selector('.account'); ok('next=/propose' in pg.url, 'a guest is asked to sign in before proposing')
        await enter('owner'); await go('/propose', '.propose')
        await pg.click('button.btn:has-text("Send"):visible'); ok(await pg.locator('.err:not(:empty)').count() >= 8, 'an empty form names every missing detail'); ok(await pg.evaluate("document.activeElement.matches('[name=city] input')"), 'and leads to the first of them'); await shot('form-errors')
        await pg.click('text=Build the first room'); own = o.server or o.heic; await pg.click('text=Try with sample photos') if not own else None
        if own:
            # One by one, the way people do it: every new photo starts the search again, the last one counts.
            disk = lambda k: f'test/fixtures/{k}.heic' if o.heic else f'public/demo/photos/{k}.jpg'
            for k in 'abcd':
                if k == 'd': said = await pg.locator('.note:not(.scan)').all_inner_texts(); go_on = pg.locator('.studio footer .btn:last-child'); ok(any('Still missing: D' in x for x in said) and (await go_on.is_disabled() or 'Build' not in await go_on.inner_text()), 'three walls are not enough, and the missing one is named')
                await pg.set_input_files(f'.slot[style*="grid-area:{k}"] input', disk(k)); await pg.wait_for_selector(f'.slot[style*="grid-area:{k}"] .pic')
            ok(await pg.locator('.slot .pic').count() == 4, 'four photos from disk are in their places'); t = time.time()
            await pg.wait_for_selector('.note.scan:not(.busy)', timeout=200000); said = await pg.inner_text('.note.scan'); print(f'     scan: {said} ({time.time() - t:.0f} s)')
            import json; corners = json.load(open('public/demo/photos/photos.json'))['corners']
            if o.no_model: ok('Mark them yourself' in said, 'without the model the owner is told to mark the corners'); await pg.click('.slot .pic >> nth=0')
            else:
                ok(said.startswith('The corners were found') and (await pg.locator('.fit').all_inner_texts()).count('Corners found') == 4, 'the corners of all four walls are found without marking')
                got = [[[float(v) for v in c.split(',')] for c in s.split()] for s in await pg.locator('.net .pic polygon').evaluate_all('(l) => l.map((e) => e.getAttribute("points"))')]
                order = [s[s.index('grid-area:') + 10:].strip()[0] for s in await pg.locator('.net .slot').evaluate_all('(l) => l.map((e) => e.getAttribute("style"))')]
                sure = dict(a=(1, 2), b=(0, 1, 2, 3), c=(0, 3)) # the others are behind a column or outside the photo
                off = [max(((g[i][0] - corners[k][i][0]) ** 2 + ((g[i][1] - corners[k][i][1]) * .75) ** 2) ** .5 for i in sure[k]) for k, g in zip(order, got) if k in sure]; ok(max(off) < .06, f'they are where they belong, worst {max(off) * 100:.1f}% of the photo width ({", ".join(f"{k} {v * 100:.1f}" for k, v in zip(order, off))})')
                await shot('found'); await pg.set_input_files('.more .empty input', disk('a')); await pg.wait_for_selector('.strip .pic'); await pg.wait_for_selector('.note.scan:not(.busy)', timeout=200000)
                ok(await pg.locator('.strip .fit').all_inner_texts() == ['In use'] and (await pg.locator('.net .fit').all_inner_texts()).count('Corners found') == 4, 'a fifth photo finds its place and helps'); await pg.locator('.more').scroll_into_view_if_needed(); await shot('extra'); await pg.click('.strip .x'); await pg.wait_for_selector('.strip .pic', state='detached')
                await pg.wait_for_selector('.note.scan:not(.busy)', timeout=200000); await pg.click('.slot .pic >> nth=0')
            lens = await pg.inner_text('.lens output'); ok(lens == '14 mm, from the photo', f'the lens is read from the files: {lens}'); await shot('mark-found'); await pg.click('.studio footer .btn.ghost')
            # The owner can still put every corner where it belongs by dragging.
            spec = json.load(open('public/demo/photos/photos.json')); await pg.fill('.size input >> nth=0', str(spec['height'])); await pg.keyboard.press('Tab')
            still = True; read = lambda s: [[float(v) for v in c.split(',')] for c in s.split()]
            at = dict(zip([s[s.index('grid-area:') + 10:].strip()[0] for s in await pg.locator('.net .slot').evaluate_all('(l) => l.map((e) => e.getAttribute("style"))')], [read(s) for s in await pg.locator('.net .pic polygon').evaluate_all('(l) => l.map((e) => e.getAttribute("points"))')]))
            for k in 'abcd':
                await pg.click(f'.slot[style*="grid-area:{k}"] .pic') if await pg.locator('.setup').count() else None; await pg.wait_for_selector(f'h2:has-text("wall {k.upper()}")'); await pg.wait_for_timeout(250)
                box = await pg.locator('.marker').bounding_box(); mid = lambda b: (b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); p, q = [mid(await pg.locator('.knob').nth(i).bounding_box()) for i in (0, 2)]; u, v = at[k][0], at[k][2]; sx, sy = (q[0] - p[0]) / (v[0] - u[0]), (q[1] - p[1]) / (v[1] - u[1])
                ok(all(box['x'] <= x <= box['x'] + box['width'] and box['y'] <= y <= box['y'] + box['height'] for x, y in [mid(await pg.locator('.knob').nth(i).bounding_box()) for i in range(4)]), f'every point of wall {k.upper()} can be reached')
                for i, (x, y) in enumerate(spec['corners'][k]):
                    kb = await pg.locator('.knob').nth(i).bounding_box(); await pg.mouse.move(kb['x'] + kb['width'] / 2, kb['y'] + kb['height'] / 2); await pg.mouse.down()
                    await pg.mouse.move(p[0] + (x - u[0]) * sx, p[1] + (y - u[1]) * sy, steps=5); await pg.mouse.up()
                await pg.wait_for_timeout(120); now = await pg.locator('.marker').bounding_box(); still = still and abs(now['y'] - box['y']) + abs(now['x'] - box['x']) < 1; await shot(f'mark-{k}'); await pg.click('.studio footer .btn:last-child')
        if own: ok(still, 'the photo stays in place while its corners are dragged')
        await pg.wait_for_selector('.setup .fit'); fits = await pg.locator('.fit').all_inner_texts(); ok(fits.count('Fits') == 4, f'all four walls fit: {fits}')
        # A room with a step: the plan can be changed by hand, refused shapes stay refused, and the plain rectangle comes back.
        await shot('studio'); await pg.click('text=Shape of the room'); await pg.wait_for_selector('.shaper .corner'); area = lambda: pg.evaluate("parseFloat(document.querySelector('.size-line').textContent.split(',').pop())"); corners_ = pg.locator('.shaper .corner'); await pg.click('text=Plain rectangle'); full = await area(); ok(await corners_.count() == 4, f'a plain room has four corners: {full} m²')
        cb = await corners_.nth(1).bounding_box(); await pg.mouse.click(cb['x'] + cb['width'] / 2, cb['y'] + cb['height'] / 2); await pg.click('text=Step in this corner'); less = await area(); ok(await corners_.count() == 6 and less < full, f'a step takes a piece away: {less} m²'); await shot('shape')
        lines = await pg.locator('.shape .shots path, .shape figure path, .shape .pic path').count(); ok(lines >= 1, 'the lines over the photos show the new shape'); await pg.click('.studio footer >> text=Done'); await pg.wait_for_selector('.setup'); ok(f'{less}' in await pg.inner_text('.mid .num, .pano-slot'), 'the new shape is kept')
        await pg.click('text=Shape of the room'); await pg.wait_for_selector('.shaper .corner'); await pg.click('text=Plain rectangle'); await pg.click('.studio footer >> text=Done'); await pg.wait_for_selector('.setup')
        t = time.time(); await pg.click('text=Build the room'); await pg.wait_for_selector('.studio .result, .studio .note.bad', timeout=200000)
        ok(await pg.locator('.studio .result').count() == 1, f'the room is built ({time.time() - t:.0f} s)')
        ok((await pg.locator('.result .note').count() == 1) == o.no_model, 'the studio is honest about missing furniture' if o.no_model else 'furniture was found by the depth model')
        await pg.wait_for_selector('.shot img'); await shot('result'); await pg.click('text=Keep this room'); ok(await pg.locator('.field.bad [name=room]').count() == 1, 'a room needs a name')
        await pg.fill('[name=room]', 'Living room'); await pg.click('text=Keep this room'); await pg.wait_for_selector('.room-cards li .pic img'); await pg.wait_for_selector('.add button:not([disabled])')
        await pg.reload(); await pg.wait_for_selector('.room-cards li .pic img'); ok(True, 'the draft survives a reload')
        # The place: only what is on the lists, typed in any script, or chosen; then a point on the map.
        city, part = pg.locator('[name=city] input'), pg.locator('[name=district] input'); await city.click(); ok(await pg.locator('[name=city] [role=option]').count() == 120, 'all 120 cities are on the list')
        await pg.keyboard.type('Atlantis'); await pg.keyboard.press('Tab'); ok(await city.input_value() == '', 'a city that does not exist cannot be entered')
        await city.click(); await pg.keyboard.type('Тошкент'); await pg.keyboard.press('Enter'); ok(await city.input_value() == 'Tashkent', 'a city is found in another script'); await part.click(); ok(await pg.locator('[name=district] [role=option]').count() == 12, 'Tashkent has its 12 districts')
        await pg.keyboard.type('yunusobot'); await pg.keyboard.press('Enter'); ok(await part.input_value() == 'Yunusabad', 'a slip of the finger does not matter')
        await pg.wait_for_selector('.point-map[data-ready]', timeout=30000); mp = pg.locator('.point-map'); await mp.scroll_into_view_if_needed(); await pg.wait_for_timeout(1700); bx = await mp.bounding_box(); await pg.mouse.click(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2); await pg.wait_for_selector('text=The point is on the map'); ok(await pg.locator('.point-box .note').count() == 0, 'the point lies in the chosen district')
        ok(await pg.locator('[name=roomCount]').evaluate_all('(l) => l.map((e) => +e.value).join()') == '2,3,4,5,6,7,8,9,10', 'rooms go from 2 to 10'); await pg.locator('.chip:has([name=roomCount][value="3"])').click(); await pg.locator('.chip:has-text("Air conditioner")').click()
        for k, v in dict(price='410', area='54', floor='3', floors='5', about='Two rooms, a kitchen and a balcony. Close to the metro and the park.').items(): await pg.fill(f'[name={k}]', v)
        await pg.click('.idea'); ok(await pg.input_value('[name=title]') == '3-room flat, Yunusabad, Tashkent, 54 m²', 'a title is suggested from the details'); await pg.fill('[name=title]', title)
        await pg.fill('[name=phone]', '90123456'); await pg.locator('[name=about]').focus(); await pg.click('button.btn:has-text("Send"):visible'); ok('at least 9 digits' in await pg.inner_text('.propose'), 'a number of eight digits is refused')
        await pg.fill('[name=phone]', '901234567'); await pg.locator('[name=about]').focus(); ok(await pg.input_value('[name=phone]') == '+998 90 123 45 67', 'the phone number is tidied up'); ok(await pg.locator('.done').count() == 5, 'every part of the page is ready')
        await shot('form'); await pg.click('button.btn:has-text("Send"):visible'); await pg.wait_for_selector(f'.home-rows li:has-text("{title}")')
        row = pg.locator(f'.home-rows li:has-text("{title}")'); ok('Waiting for review' in await row.inner_text(), 'the owner sees it waiting'); await shot('mine')
        link = (await row.locator('a:has-text("View")').get_attribute('href'))[1:]
        await leave(); await go('/homes', '.page.homes .card, .page.homes .blank'); await pg.wait_for_selector('.hero', state='detached'); ok(await pg.locator(f'text={title}').count() == 0, 'visitors do not see it before approval')
        await go(link, '.blank h1'); ok('not on the site' in await pg.inner_text('.blank'), 'its address is closed to visitors too')

        await enter('admin'); await go('/desk', '.desk'); await pg.click(f'.queue button:has-text("{title}")'); await pg.wait_for_selector('.case .poster.gone, .case .poster[hidden]', state='attached'); await pg.wait_for_timeout(600)
        ok(await pg.locator('.orig img').count() == 4, 'the administrator can compare with the original photos'); await shot('desk')
        await pg.click('text=Send back with a reason'); await pg.click('.verdict .btn.danger'); await pg.wait_for_selector('.verdict .err:not(:empty)'); ok(True, 'sending back needs a reason')
        await pg.fill('[name=reason]', 'Please add the name of the metro station.'); await pg.click('.verdict .btn.danger'); await pg.wait_for_selector('text=Sent back to the owner.'); await leave()
        await enter('owner'); await go('/mine', '.home-rows'); ok('metro station' in await row.inner_text(), 'the owner reads the reason')
        await row.locator('text=Edit').click(); await pg.wait_for_selector('.propose'); await pg.fill('[name=about]', 'Two rooms, a kitchen and a balcony. Three minutes from Chilanzar metro station.'); await pg.click('button.btn:has-text("Send"):visible'); await pg.wait_for_selector('.home-rows'); await leave()
        await enter('admin'); await go('/desk', '.desk'); await pg.click(f'.queue button:has-text("{title}")'); await pg.click('.verdict .btn:has-text("Approve")'); await pg.wait_for_selector('text=Approved. The home is on the site.'); await leave()

        await go('/homes', '.page.homes .card'); await pg.wait_for_selector('.hero', state='detached'); ok(await pg.locator(f'.page.homes .card:has-text("{title}")').count() == 1, 'after approval everyone sees it'); await shot('homes')
        # Filters narrow the list, are kept in the address and go with you to the map.
        if o.phone: ok(await pg.evaluate("(() => { dispatchEvent(new Event('resize')); return getComputedStyle(document.querySelector('#nav')).visibility + getComputedStyle(document.querySelector('#nav')).opacity })()") == 'hidden0', 'the folded menu does not flash')
        cards = pg.locator('.page.homes .card'); every = await cards.count(); await pg.click('.filters .all'); sheet = pg.locator('dialog.sheet'); await sheet.locator('.chip:text-is("3")').click(); await sheet.locator('.chip:has-text("Air conditioner")').click(); await sheet.locator('input').nth(1).fill('450'); ok(await cards.count() == 1, f'filters narrow {every} homes to 1'); await shot('filters')
        await sheet.locator('footer .btn:last-child').click(); ok(await pg.locator('.found .tag').count() == 3, 'every filter in use is shown'); ok('rooms=3' in pg.url and 'max=450' in pg.url and 'has=air' in pg.url, 'and is in the address')
        await pg.click('.ways a:has-text("Map")'); await pg.wait_for_selector('.map[data-ready]', timeout=30000); await pg.wait_for_selector('.pin'); await pg.wait_for_timeout(1500); ok(await pg.locator('.pin').all_inner_texts() == ['$410'], 'the map shows the same homes'); pin = pg.locator('.pin'); a0 = await pin.bounding_box(); await pin.hover(); await pg.wait_for_timeout(400); a1 = await pin.bounding_box(); ok(abs(a1['x'] + a1['width'] / 2 - a0['x'] - a0['width'] / 2) < 2, 'a tag stays in its place under the pointer')
        await pin.click(); await pg.wait_for_selector('.picked'); ok(title in await pg.inner_text('.picked'), 'a tag opens its home'); await shot('map'); await pg.click('.found .tag >> nth=0'); ok(await pg.locator('.found .tag').count() == 2, 'a filter can be taken off'); await go('/homes', '.page.homes .card')
        await pg.click(f'.card:has-text("{title}")'); await pg.wait_for_selector('.stage-3d .poster.gone, .stage-3d .poster[hidden]', state='attached'); await pg.wait_for_timeout(2600)
        dark = await pg.evaluate('''() => { let n = 0, d = 0; for (const c of document.querySelectorAll('.plan canvas, canvas.plan')) { const p = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? []; for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 250) { n++; d += Math.max(p[i], p[i + 1], p[i + 2]) < 14; } } return n > 500 ? d / n : 1; }''')
        ok(dark < .03, f'no part of the floor is black ({dark * 100:.0f}%)')
        spot = lambda: pg.get_attribute('.spot', 'data-at'); s0 = await spot(); await shot('home')
        view = await pg.locator('.scene').bounding_box(); cx, cy = view['x'] + view['width'] / 2, view['y'] + view['height'] / 2
        if o.phone:
            await pg.touchscreen.tap(cx, view['y'] + view['height'] * .72); await pg.wait_for_timeout(1500); ok(await spot() != s0, f'a tap on the floor walks there: {s0} -> {await spot()}')
            st = await pg.locator('.stick').bounding_box(); ok(st is not None, 'phones get a joystick')
        else:
            await pg.mouse.click(cx, view['y'] + view['height'] * .86); await pg.wait_for_timeout(1500); s0b = await spot(); ok(s0b != s0, f'a click on the floor walks there: {s0} -> {s0b}'); s0 = s0b
            await pg.focus('.scene'); await pg.keyboard.down('KeyE'); await pg.wait_for_timeout(700); await pg.keyboard.up('KeyE'); await pg.wait_for_timeout(200); s1 = await spot()
            await pg.keyboard.down('ArrowDown'); await pg.wait_for_timeout(700); await pg.keyboard.up('ArrowDown'); await pg.wait_for_timeout(200); s2 = await spot(); ok(s2 != s1 or s1 != s0, f'keys move you: {s0} -> {s1} -> {s2}')
            await pg.mouse.move(cx + 480, cy); await pg.mouse.down(); await pg.mouse.move(cx - 560, cy, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(300); s3 = await spot(); ok(s3.split(',')[2] != s2.split(',')[2], f'dragging turns the view: {s2} -> {s3}')
        pl = await pg.locator('.plan').bounding_box(); await pg.mouse.click(pl['x'] + pl['width'] * .3, pl['y'] + pl['height'] * .3); await pg.wait_for_timeout(2600); s5 = await spot(); ok(s5 != s0, f'a click on the plan walks there: {s5}')
        await pg.click('.seg button >> nth=1'); await pg.wait_for_timeout(1500); ok(await pg.locator('.stage-3d[data-mode=above]').count() == 1, 'the view from above opens'); await shot('above'); await pg.click('.seg button >> nth=0')
        ok('+998 90' not in await pg.inner_text('body'), 'the phone number is hidden from guests'); await pg.click('text=Show the phone number'); await pg.wait_for_selector('.account'); ok(True, 'asking for the number leads to sign-in')
        await enter('renter'); await go(link, '.owner'); await pg.click('text=Show the phone number'); await pg.wait_for_selector('.owner a'); ok('+998 90 123 45 67' in await pg.inner_text('.owner'), 'a signed-in renter gets the number')
        ok(await pg.locator('#nav a:has-text("Review desk")').count() == 0, 'a renter has no review desk'); await go('/desk', '.blank h1'); text = await pg.inner_text('.blank'); ok('Only administrators' in text, f'the desk refuses a renter: {text[:60]!r}')
        await leave(); await enter('owner'); await go('/mine', '.home-rows'); await row.locator('text=Delete').click(); await pg.click('dialog.ask .danger'); await pg.wait_for_selector('text=The home is deleted.'); await go(link, '.blank h1'); ok(True, 'deleting removes the page')
        await b.close()
    print(f'\n{n} checks, {len(bad)} problems'); [print(' -', x) for x in dict.fromkeys(bad)]; sys.exit(bool(bad))
asyncio.run(main())
