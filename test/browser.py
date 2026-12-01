"""Browser checks: loads the extension in Chromium against stand-in sites. Run: python3 test/browser.py"""
import asyncio, os, sys, tempfile, time
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEND = "([p,m])=>fetch(p,{method:m}).then(r=>r.text()).catch(()=>0)"
GPT, GEM = '/backend-api/f/conversation', '/_/BardChatUi/data/batchexecute?rpcids=PCck7e'
results = []


def check(name, ok, detail=''):
    results.append(ok)
    print('PASS' if ok else 'FAIL', name, '' if ok else detail, flush=True)


async def main():
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(
            tempfile.mkdtemp(), headless=True, channel='chromium',
            args=[f'--disable-extensions-except={ROOT}', f'--load-extension={ROOT}'])
        async def stub(route):
            await route.fulfill(body='<!doctype html><title>stub</title>x', content_type='text/html')
        for host in ('chatgpt.com', 'gemini.google.com', 'claude.ai', 'devadd2105-max.github.io'):
            await ctx.route(f'https://{host}/**', stub)
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
        eid = sw.url.split('/')[2]
        await asyncio.sleep(1)
        errors = []

        async def page(url=None):
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            if url:
                await pg.goto(url)
                await pg.wait_for_timeout(500)
            return pg
        get = lambda: sw.evaluate('()=>chrome.storage.local.get(null)')
        put = lambda d: sw.evaluate('d=>chrome.storage.local.set(d)', d)
        clear = lambda: sw.evaluate('()=>chrome.storage.local.clear()')
        popup = lambda: page(f'chrome-extension://{eid}/popup.html')
        focus = "()=>{const a=document.activeElement;return a.getAttribute('aria-label')||a.id||a.textContent.trim().slice(0,20)||a.parentElement.textContent.trim()}"

        c, g = await page('https://chatgpt.com/'), await page('https://gemini.google.com/')
        await c.evaluate(SEND, [GPT, 'POST']); await g.evaluate(SEND, [GEM, 'POST']); await asyncio.sleep(.7)
        m = (await get()).get('messages', {})
        check('one ChatGPT and one Gemini send counted', [len(m.get(k, [])) for k in ('chatgpt', 'gemini')] == [1, 1], m)

        pop = await popup()
        order = []
        for _ in range(14):
            await pop.keyboard.press('Tab'); order.append(await pop.evaluate(focus))
        wanted = ['Limit for ChatGPT', 'per hours for ChatGPT', 'I just hit it, ChatGPT', 'Limit for Gemini',
                  'per hours for Gemini', 'I just hit it, Gemini', 'chats-on', 'clear-chats', 'Open dashboard', 'clear']
        check('Tab reaches every control with data', all(w in order for w in wanted), order)
        back = []
        for _ in range(14):
            await pop.keyboard.press('Shift+Tab'); back.append(await pop.evaluate(focus))
        check('Shift+Tab reaches every control', all(w in back for w in wanted), back)

        limit = pop.get_by_label('Limit for ChatGPT', exact=True)
        hours = pop.get_by_label('per hours for ChatGPT', exact=True)
        await hours.click()
        box = await pop.get_by_role('button', name='I just hit it, ChatGPT').bounding_box()
        await pop.mouse.move(box['x'] + 8, box['y'] + 8); await pop.mouse.down(); await pop.wait_for_timeout(150); await pop.mouse.up()
        await pop.wait_for_timeout(500)
        check('one click works while a box has focus', (await get()).get('config', {}).get('chatgpt', {}).get('limit') == 1, await get())

        for bad in ('0', '-5'):
            await limit.fill(bad); await limit.press('Tab'); await pop.wait_for_timeout(300)
            check(f'limit {bad} keeps the old value and explains',
                  (await get())['config']['chatgpt']['limit'] == 1 and await limit.input_value() == '1'
                  and await pop.locator('[role=alert]:visible').count() == 1)
        await limit.fill('2.6'); await limit.press('Enter'); await pop.wait_for_timeout(300)
        check('decimal is rounded', await limit.input_value() == '3' and (await get())['config']['chatgpt']['limit'] == 3)
        await limit.fill(''); await limit.press('Tab'); await pop.wait_for_timeout(300)
        check('empty box removes the limit', (await get())['config']['chatgpt']['limit'] is None)

        await limit.click(); await limit.press_sequentially('25'); await c.evaluate(SEND, [GPT, 'POST']); await pop.wait_for_timeout(700)
        check('typing survives a new message', await limit.input_value() == '25')
        await pop.locator('h1').click(); await pop.wait_for_timeout(300)

        other = await popup()
        js = "([n,v])=>{const x=document.querySelector(`[aria-label=\"${n}\"]`);x.value=v;x.onchange()}"
        await asyncio.gather(pop.evaluate(js, ['Limit for ChatGPT', '11']), other.evaluate(js, ['Limit for Gemini', '22']))
        await pop.wait_for_timeout(600)
        cfg = (await get())['config']
        check('two popups saving at once keep both', (cfg['chatgpt']['limit'], cfg['gemini']['limit']) == (11, 22), cfg)

        dialogs = []
        async def dismiss(d):
            dialogs.append(d.message); await d.dismiss()
        pop.on('dialog', dismiss)
        await pop.click('#clear'); await pop.wait_for_timeout(300)
        check('delete message names the chat list', dialogs and 'chat list' in dialogs[0], dialogs)

        async with ctx.expect_page() as opened:
            await pop.get_by_text('Open dashboard').click()
        dash = await opened.value
        dash.on('pageerror', lambda e: errors.append(str(e)))
        await dash.wait_for_timeout(700)
        check('dashboard opens inside the extension', dash.url == f'chrome-extension://{eid}/dashboard.html', dash.url)
        check('dashboard shows counts', 'about 9 left' in await dash.inner_text('main'), await dash.inner_text('main'))
        await dash.hover('#counters section >> nth=1')
        await c.evaluate(SEND, [GPT, 'POST']); await dash.wait_for_timeout(800)
        check('dashboard updates while the pointer rests on it', 'about 8 left' in await dash.inner_text('main'))

        web = await page('https://devadd2105-max.github.io/Headroom/')
        got = await web.evaluate("id=>new Promise(r=>{if(!window.chrome?.runtime?.sendMessage)return r('blocked');chrome.runtime.sendMessage(id,{type:'get'},d=>r(chrome.runtime.lastError||!d?'blocked':'answered'))})", eid)
        check('the website cannot reach the extension', got == 'blocked', got)

        await clear(); await put({'chatsOn': True})
        t = await page()
        async def visit(url, title):
            await t.goto(url); await t.evaluate('x=>{document.title=x}', title); await t.wait_for_timeout(2100)
        titles = lambda d: {x['url'][-3:]: x['title'] for x in d.get('chats', {}).get('chatgpt', [])}
        await visit('https://chatgpt.com/c/aaa', 'Chat A - ChatGPT')
        await t.evaluate("()=>{document.title='Chat B - ChatGPT'}"); await t.wait_for_timeout(300)
        await t.evaluate("()=>history.pushState({},'', '/c/bbb')"); await t.wait_for_timeout(2100)
        got = titles(await get())
        check('title before address: each chat keeps its own name', got == {'aaa': 'Chat A', 'bbb': 'Chat B'}, got)
        await t.evaluate("()=>history.pushState({},'', '/c/ccc')"); await t.wait_for_timeout(2100)
        got = titles(await get())
        check('address before title: old name is not copied', got.get('ccc') == '', got)
        await t.evaluate("()=>{document.title='Chat C - ChatGPT'}"); await t.wait_for_timeout(2100)
        check('late title is saved', titles(await get()).get('ccc') == 'Chat C', titles(await get()))

        for bad in ({'messages': None}, {'chats': None, 'chatsOn': True}, {'config': 5}):
            await clear(); await put(bad)
            await c.evaluate(SEND, [GPT, 'POST']); await visit('https://chatgpt.com/c/q1x', 'Q - ChatGPT')
            d = await get()
            check(f'recovers from {bad}', len((d.get('messages') or {}).get('chatgpt', [])) == 1 and titles(d).get('q1x', 'Q') == 'Q', d)

        now = int(time.time() * 1000)
        await clear(); await put({'messages': {'chatgpt': [now - 90 * 86400000, now]}})
        await popup(); await asyncio.sleep(.5)
        check('old times removed when a page opens', len((await get())['messages']['chatgpt']) == 1, await get())

        await clear()
        await sw.evaluate("""async()=>{const now=Date.now();const set=n=>chrome.storage.local.set({messages:{chatgpt:Array.from({length:n},(_,i)=>now-i)}}).then(()=>true,()=>false);
            let lo=500000,hi=600000;while(hi-lo>1){const m=(lo+hi)>>1;if(await set(m))lo=m;else hi=m}await set(lo)}""")
        for _ in range(3):
            await c.evaluate(SEND, [GPT, 'POST'])
        pop2 = await popup()
        shown = False
        for _ in range(60):
            await pop2.wait_for_timeout(500)
            if await pop2.is_visible('#full'):
                shown = True
                break
        badge = await sw.evaluate('()=>chrome.action.getBadgeText({})')
        check('full storage is reported', shown and badge == '!', (shown, badge))
        pop2.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pop2.click('#clear'); await pop2.wait_for_timeout(1500)
        check('delete clears data and the warning', await get() == {} and not await pop2.is_visible('#full'), await get())

        check('no page errors', not errors, errors)
        await ctx.close()
    print(f'{sum(results)}/{len(results)} passed')
    sys.exit(0 if all(results) else 1)


asyncio.run(main())
