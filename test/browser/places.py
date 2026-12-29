"""Places and the map in unusual situations. python3 test/browser/places.py <url> (demo mode)"""
import asyncio, sys
from playwright.async_api import async_playwright
B=sys.argv[1]; n=[0,0]
def ok(c,t): n[0]+=1; n[1]+=not c; print('ok  ' if c else 'FAIL',t)
async def owner(g):
    await g.goto(B+'?lang=en#/sign-in?next=/propose'); await g.wait_for_selector('.account'); await g.click('text=Enter as an owner'); await g.wait_for_selector('.propose')
async def new(b,**k):
    c=await b.new_context(viewport={'width':1280,'height':860},**k); g=await c.new_page(); g.set_default_timeout(15000); g.on('pageerror',lambda e:ok(False,'page error '+str(e)[:200])); return c,g
async def geo(b):
    c,g=await new(b,geolocation={'latitude':41.2856,'longitude':69.2035},permissions=['geolocation']); await owner(g); await g.click('text=I am in the home now'); await g.wait_for_selector('text=The point is on the map')
    ok(await g.input_value('[name=city] input')=='Tashkent' and await g.input_value('[name=district] input')=='Chilanzar','the location fills in the city and the district: '+await g.input_value('[name=district] input'))
    await g.click('[name=district] input'); await g.keyboard.type('Sergeli'); await g.keyboard.press('Enter'); await g.wait_for_timeout(500); note=await g.inner_text('.point-box .note'); ok('Chilanzar' in note,'a point in another district is pointed out: '+note.replace('\n',' | ')); await g.click('.point-box .note button'); ok(await g.input_value('[name=district] input')=='Chilanzar','one tap puts it right')
    await g.click('text=Remove the point'); ok(await g.locator('text=Show the home on the map').count()==1,'the point can be removed')
    await g.click('.chip:has-text("House")'); ok(await g.locator('text=Floors in the house').count()==1 and await g.locator('[name=floor]').count()==0,'a house has no floor of its own')
    await g.click('[name=city] input'); await g.keyboard.press('ArrowDown'); await g.keyboard.press('Escape'); ok(await g.input_value('[name=city] input')=='Tashkent','Escape changes nothing'); await g.click('[name=city] input'); await g.wait_for_timeout(60); await g.keyboard.type('sam'); await g.keyboard.press('ArrowDown'); await g.keyboard.press('ArrowUp'); await g.keyboard.press('Enter'); ok(await g.input_value('[name=city] input')=='Samarkand','arrows and Enter choose'); ok(await g.locator('[name=district]').count()==0,'Samarkand has no districts to choose')
    await g.wait_for_timeout(900); await g.reload(); await g.wait_for_selector('.propose'); ok(await g.input_value('[name=city] input')=='Samarkand','the draft survives a reload'); await c.close()
async def nogeo(b):
    c,g=await new(b); await owner(g); await g.click('text=I am in the home now'); await g.wait_for_selector('text=Your location is not available',timeout=12000); ok(True,'a refused location is explained')
    await c.close()
async def far(b):
    c,g=await new(b,geolocation={'latitude':52.52,'longitude':13.4},permissions=['geolocation']); await owner(g); await g.click('text=I am in the home now'); await g.wait_for_selector('text=No city near you'); ok(await g.input_value('[name=city] input')=='','a place abroad fills in nothing'); await c.close()
async def nomap(b):
    c,g=await new(b); await c.route('**/tiles.openfreemap.org/**',lambda r:r.abort()); await g.goto(B+'?lang=en#/map'); await g.wait_for_selector('text=The map did not load',timeout=25000); ok(await g.locator('.row-home').count()==5,'without tiles the list of homes still works'); await owner(g); await g.click('.chip:has-text("Bukhara")'); await g.wait_for_selector('text=You can send the home without a point'); ok(True,'without tiles a home can still be sent'); await c.close()
async def link(b):
    c,g=await new(b); await g.goto(B+'?lang=en#/home/sample2'); await g.click('text=See it on the map'); await g.wait_for_selector('.map[data-ready]'); await g.wait_for_selector('.picked'); await g.wait_for_timeout(3600); ok('sample2' in g.url,'a home leads to its place on the map'); await g.click('.picked button[aria-label*="3D"], .picked .row-home button'); await g.wait_for_timeout(4200)
    await g.goto(B+'?lang=en#/map?city=Tashkent&in=Mirabad,Chilanzar&rooms=2'); await g.wait_for_selector('.map[data-ready]'); await g.wait_for_timeout(2500); ok(await g.locator('.pin').count()==2,'a shared address opens with its filters')
    await g.goto(B+'?lang=en#/homes?city=Atlantis&rooms=99&min=abc'); await g.wait_for_selector('.card'); ok(await g.locator('.card').count()==5,'a broken address is ignored'); await g.goto(B+'?lang=en#/homes?rooms=9'); await g.wait_for_selector('text=Clear all'); ok(await g.locator('.card').count()==0,'nothing fits: a way out is offered'); await c.close()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'])
        for r in await asyncio.gather(*(f(b) for f in(geo,nogeo,far,nomap,link)),return_exceptions=True):
            if r: ok(False,str(r)[:400])
        await b.close()
    print(n[0],'checks,',n[1],'problems'); sys.exit(n[1] > 0)
asyncio.run(main())
