# v1.1 checks on the demo chat: no false health alarm, an alarm when the action rows go away,
# Alt+T opens the todo review, the usage warning shows once; then the side panel's checklist
# copy, health note and backup dot.
import asyncio, json, sys, tempfile
sys.argv = [sys.argv[0], "C:/wamp64/www/claude-ext/dist", "out"]
import record, demo, panel
from playwright.async_api import async_playwright
D = "C:/wamp64/www/claude-ext/dist"
EXE = r"C:\Users\prana\AppData\Local\ms-playwright\chromium-1254\chrome-win64\chrome.exe"

async def toast(page):
    cdp = await page.context.new_cdp_session(page)
    doc = await cdp.send("DOM.getDocument", {"depth": -1, "pierce": True})
    await cdp.detach()
    out = []
    def walk(n):
        d = dict(zip(n.get("attributes", [])[::2], n.get("attributes", [])[1::2]))
        if "toast" in d.get("class", "").split() and "show" in d.get("class", "").split():
            out.append("".join(c.get("nodeValue", "") for c in n.get("children", [])))
        for k in ("children", "shadowRoots"):
            for c in n.get(k, []): walk(c)
    walk(doc["root"])
    return out[0] if out else None

async def main():
    demo.USAGE["five_hour"]["utilization"] = 93
    demo.USAGE["five_hour"]["resets_at"] = "2027-01-01T00:00:00Z"
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=EXE, headless=True, accept_downloads=True,
            viewport={"width": 1280, "height": 800}, args=["--headless=new", f"--disable-extensions-except={D}", f"--load-extension={D}"])
        await ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        await ctx.route("https://claude.ai/**", record.route)
        await ctx.add_cookies([{"name": "lastActiveOrg", "value": demo.ORG, "url": "https://claude.ai"}])
        page = await ctx.new_page()
        logs = []
        page.on("console", lambda m: logs.append(m.text))
        await page.goto(record.CHAT_URL)
        await page.wait_for_selector("[data-claude-pins-action]", timeout=15000)
        await asyncio.sleep(1.5)
        print("usage toast:", await toast(page))
        await page.reload(); await page.wait_for_selector("[data-claude-pins-action]", timeout=15000); await asyncio.sleep(1.5)
        print("usage toast after reload (want none):", await toast(page))

        await asyncio.sleep(11)
        print("health warnings on a healthy page (want 0):", sum("page changed" in l for l in logs))

        # Alt+T on the answer in the middle of the screen
        await page.mouse.move(700, 400)
        await page.keyboard.press("Alt+t"); await asyncio.sleep(0.6)
        print("review open after Alt+T:", bool(await record.shadow_box(page, "review")))
        await page.screenshot(path="out/v11-altt.png")
        await page.keyboard.press("Escape"); await asyncio.sleep(0.3)

        # claude.ai "changes": action rows disappear for good
        await page.evaluate("""() => {
          const kill = () => document.querySelectorAll('[data-testid="message-actions"]').forEach(e => e.remove());
          kill(); new MutationObserver(kill).observe(document.body, {childList: true, subtree: true});
          window.scrollBy(0, 1);
        }""")
        await asyncio.sleep(12)
        print("health warnings after rows vanish:", [l for l in logs if "page changed" in l])

        ext = (ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")).url.split('/')[2]
        rep = await ctx.service_workers[0].evaluate("""() => chrome.tabs.query({url: 'https://claude.ai/*'}).then(t => chrome.tabs.sendMessage(t[0].id, {type: 'get-pin-status'}))""")
        print("reported to panel:", rep.get("health"))

        # side panel: seeded data, old enough for the backup dot
        sp = await ctx.new_page()
        await sp.set_viewport_size({"width": 400, "height": 720})
        await sp.add_init_script(panel.FAKE_TAB)
        await sp.goto(f"chrome-extension://{ext}/sidepanel/index.html")
        seed = panel.seed()
        for k, v in seed.items():
            if isinstance(v, list):
                for it in v: it["createdAt"] = it.get("createdAt", 0) - 40 * 86_400_000
        await sp.evaluate("(d) => chrome.storage.local.clear().then(() => chrome.storage.local.set(d))", seed)
        await sp.reload(); await sp.wait_for_selector("details.group")
        print("gear dot:", await sp.evaluate("document.getElementById('tab-settings').classList.contains('nudge')"))
        await sp.click("#tab-todos"); await asyncio.sleep(0.3)
        btns = await sp.locator(".link-btn").all_text_contents()
        print("todo buttons:", btns)
        await sp.locator(".link-btn", has_text="Copy all").click(); await asyncio.sleep(0.3)
        print("status:", await sp.text_content("#status"))
        print("clipboard:\n" + (await sp.evaluate("navigator.clipboard.readText()"))[:400])
        await sp.screenshot(path="out/v11-todos.png")
        await sp.click("#tab-settings"); await asyncio.sleep(0.2)
        print("backup hint:", await sp.locator(".backup .hint.due").text_content())
        await sp.screenshot(path="out/v11-settings.png")
        async with sp.expect_download():
            await sp.click(".backup button.btn >> text=Export")
        await asyncio.sleep(0.5)
        print("gear dot after export:", await sp.evaluate("document.getElementById('tab-settings').classList.contains('nudge')"),
              "|", await sp.locator(".backup .hint").nth(1).text_content())
        await ctx.close()
asyncio.run(main())
