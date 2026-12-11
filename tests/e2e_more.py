"""Second browser run: drawn zone, invite link, late player, join-the-hunters rule, host ends the game.

Same setup as e2e.py. Also loads the map page the native app puts in its WebView.
"""
import pathlib
import re
import sys

from playwright.sync_api import sync_playwright, expect

sys.argv = sys.argv[:1]
exec(pathlib.Path(__file__).with_name("e2e.py").read_text().split("with sync_playwright() as p:")[0])

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    host_ctx, host = phone(browser, "Dev", at(0, 0))
    btn(host, "Create a game").click()
    btn(host, "I agree to all of these").click()
    code = host.get_by_text(re.compile(r"^[A-HJKMNP-Z2-9]{6}$")).first.inner_text()

    btn(host, "Zone & settings").click()
    expect(host.get_by_text("GPS")).to_have_count(0)
    btn(host, "Draw corners").click()
    host.wait_for_timeout(800)
    for x, y in ((70, 200), (320, 200), (320, 420), (70, 420)):
        host.mouse.click(x, y)
        host.wait_for_timeout(500)
    expect(btn(host, "Use this zone")).to_be_enabled()
    host.screenshot(path=f"{SHOTS}/20-polygon.png")
    btn(host, "Use this zone").click()
    btn(host, "Join hunters").click()
    btn(host, "Save").click()
    expect(host.get_by_text("Tagged hiders join the hunters", exact=False)).to_be_visible()
    btn(host, "I want to hunt").click()

    # Friends arrive by invite link; the code is already filled in.
    joined = []
    for name, pos in (("Esha", at(30, 30)), ("Farid", at(-30, -30)), ("Gita", at(10, -20))):
        ctx, page = phone(browser, name, pos)
        page.goto(f"{APP}?code={code}")
        page.get_by_label("Your name").fill(name)
        expect(page.get_by_label("Room code")).to_have_value(code)
        btn(page, "Join").click()
        joined.append((ctx, page))
    esha, farid, gita = [j[1] for j in joined]
    btn(esha, "I agree to all of these").click()
    btn(farid, "I agree to all of these").click()
    # Gita never accepts the rules.
    expect(host.get_by_role("button", name="Start game (3 ready)")).to_be_visible()
    host.get_by_role("button", name="Start game (3 ready)").click()
    expect(host.get_by_text("1 player is not ready and will be removed.")).to_be_visible()
    btn(host, "Start without them").click()
    expect(gita.get_by_label("Your name")).to_be_visible()

    for page in (host, esha, farid):
        btn(page, "Got it").click()
    host.wait_for_timeout(6000)  # one sync so every phone has reported a position
    forward(code, 181)
    expect(host.get_by_text(re.compile(r"^Esha · "))).to_be_visible()
    btn(host, "I tagged someone").click()
    btn(host, "Esha").click()
    btn(host, "Yes, I tagged Esha").click()
    btn(esha, "Yes, I'm caught").click()
    expect(esha.get_by_text("Hunter", exact=True)).to_be_visible()
    expect(btn(esha, "I tagged someone")).to_be_enabled()
    for count in ("1 hiding", "1 caught", "2 hunting"):
        expect(host.get_by_text(count, exact=True)).to_be_visible()

    btn(host, "Players").click()
    btn(host, "End game for everyone").click()
    btn(host, "Yes, end it for everyone").click()
    for page in (host, esha, farid):
        expect(page.get_by_text("Game ended")).to_be_visible()
    btn(host, "Back to home").click()
    expect(host.get_by_label("Your name")).to_be_visible()
    host.reload()
    expect(host.get_by_label("Your name")).to_be_visible()

    # The page the Android/iPhone app loads inside a WebView.
    src = pathlib.Path(__file__).parent.parent.joinpath("src/map/generated.ts").read_text()
    html = json.loads(re.search(r"export const mapHtml = (\".*\");", src).group(1))
    ctx = browser.new_context(viewport={"width": 390, "height": 500})
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(body=TILE, content_type="image/png"))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"webview: {e}"))
    page.add_init_script("window.sent = []; window.ReactNativeWebView = { postMessage: (m) => window.sent.push(JSON.parse(m)) };")
    page.route("http://webview.test/", lambda r: r.fulfill(body=html, content_type="text/html"))
    page.goto("http://webview.test/")
    page.wait_for_function("window.sent.some(m => m.type === 'ready')")
    page.evaluate(
        "window.dhappaUpdate({zone:{type:'circle',center:[28.5933,77.2197],radius:200},fitKey:'a',"
        "markers:[{id:'me',lat:28.5933,lng:77.2197,color:'#1D5FD6',kind:'me',label:'<b>You</b>'}]})"
    )
    page.wait_for_timeout(500)
    expect(page.get_by_text("<b>You</b>")).to_be_visible()  # names are text, never HTML
    page.mouse.click(100, 100)
    page.wait_for_function("window.sent.some(m => m.type === 'tap' && Math.abs(m.lat - 28.59) < 0.1)")
    page.screenshot(path=f"{SHOTS}/21-webview-map.png")
    browser.close()

real = [e for e in errors if "Failed to load resource" not in e]
if real:
    print("\n".join(real[:20]))
    sys.exit(1)
print("E2E MORE PASS")
