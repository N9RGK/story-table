import sys, asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--allow-file-access-from-files','--disable-web-security'])
        for name, q, w, h in [(a.split('|')[0], a.split('|')[1], int(a.split('|')[2]), int(a.split('|')[3])) for a in sys.argv[1:]]:
            pg = await b.new_page(viewport={'width': w, 'height': h})
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            await pg.goto(f'http://127.0.0.1:8099/harness.html?{q}')
            await pg.wait_for_timeout(1800)
            await pg.screenshot(path=f'test/.out/shot/{name}.png')
            print(name, 'errors:', errs[:3])
        await b.close()
asyncio.run(main())
