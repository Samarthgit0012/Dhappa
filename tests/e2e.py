"""Plays a whole game in headless Chrome with three phones.

Needs: the web build served on :8099 (built with EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321)
and tests/fake-supabase.mjs running.
"""
import json
import os
import re
import sys
import urllib.request

from playwright.sync_api import sync_playwright, expect

APP = os.environ.get("APP_URL", "http://127.0.0.1:8099/")
API = "http://127.0.0.1:54321"
SHOTS = os.environ.get("SHOTS", "/tmp/shots")
PARK = (28.5933, 77.2197)
os.makedirs(SHOTS, exist_ok=True)
expect.set_options(timeout=15000)
errors = []


def at(north, east):
    return {"latitude": PARK[0] + north / 111320, "longitude": PARK[1] + east / 97750, "accuracy": 8}


def forward(code, seconds):
    req = urllib.request.Request(f"{API}/test/forward", data=json.dumps({"code": code, "seconds": seconds}).encode())
    urllib.request.urlopen(req).read()


# A plain pale tile, so the map renders without internet.
TILE = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763b8fff0310004e502727"
    "5f4f5b40000000049454e44ae426082"
)


def phone(browser, name, pos):
    ctx = browser.new_context(
        viewport={"width": 390, "height": 760}, device_scale_factor=2, is_mobile=True, has_touch=True,
        geolocation=pos, permissions=["geolocation"],
    )
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(body=TILE, content_type="image/png"))
    if name == "Charu":  # behave like an iPhone browser, which has no vibration
        ctx.add_init_script(
            "delete Navigator.prototype.vibrate; window.beeps = 0;"
            "const make = AudioContext.prototype.createOscillator;"
            "AudioContext.prototype.createOscillator = function () { window.beeps++; return make.call(this); };"
        )
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    page.on("console", lambda m: m.type == "error" and errors.append(f"{name}: {m.text}"))
    page.goto(APP)
    page.get_by_label("Birth month").fill("3")
    page.get_by_label("Birth year").fill("1998")
    page.get_by_role("button", name="Continue").click()
    page.get_by_label("Your name").fill(name)
    return ctx, page


def btn(page, name, exact=True):
    return page.get_by_role("button", name=name, exact=exact)


def sos_visible(page, where):
    """The SOS button must be on top of whatever is showing."""
    b = btn(page, "SOS or end game for me")
    expect(b).to_be_visible()
    box = b.bounding_box()
    top = page.evaluate(
        "([x, y]) => document.elementFromPoint(x, y)?.closest('[aria-label]')?.getAttribute('aria-label')",
        [box["x"] + box["width"] / 2, box["y"] + box["height"] / 2],
    )
    assert top == "SOS or end game for me", f"SOS covered on {where}: {top}"


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    host_ctx, host = phone(browser, "Asha", at(0, 0))
    b_ctx, bilal = phone(browser, "Bilal", at(80, 60))
    c_ctx, charu = phone(browser, "Charu", at(-90, 40))
    sos_visible(host, "home")
    host.screenshot(path=f"{SHOTS}/01-home.png")

    btn(host, "Create a game").click()
    sos_visible(host, "rules")
    btn(host, "I agree to all of these").click()
    expect(host.get_by_text("Waiting room")).to_be_visible()
    code = host.get_by_text(re.compile(r"^[A-HJKMNP-Z2-9]{6}$")).first.inner_text()
    print("code", code)

    btn(host, "Zone & settings").click()
    expect(host.get_by_text("Tap the centre of the zone")).to_be_visible()
    sos_visible(host, "zone editor")
    host.wait_for_timeout(800)
    host.screenshot(path=f"{SHOTS}/02-zone.png")
    expect(btn(host, "Use this zone")).to_be_enabled()
    btn(host, "Use this zone").click()
    for _ in range(2):
        btn(host, "Less Head start").click()
    btn(host, "More Hunters").click()
    host.screenshot(path=f"{SHOTS}/03-settings.png")
    btn(host, "Save").click()
    btn(host, "I want to hunt").click()

    for page in (bilal, charu):
        page.get_by_label("Room code").fill(code.lower())
        btn(page, "Join").click()
        btn(page, "I agree to all of these").click()
        expect(page.get_by_text("Waiting room")).to_be_visible()

    expect(host.get_by_role("button", name="Start game (3 ready)")).to_be_visible()
    sos_visible(host, "lobby")
    host.screenshot(path=f"{SHOTS}/04-lobby.png")
    host.get_by_role("button", name="Start game (3 ready)").click()

    expect(host.get_by_text("You are a HUNTER")).to_be_visible()
    expect(bilal.get_by_text("You are a HIDER")).to_be_visible()
    sos_visible(bilal, "role reveal")
    for page in (host, bilal, charu):
        btn(page, "Got it").click()
    bilal.wait_for_timeout(5000)
    bilal.screenshot(path=f"{SHOTS}/05-hider-headstart.png")
    expect(host.get_by_text("Wait here. Hiders are getting away.")).to_be_visible()
    expect(btn(host, "I tagged someone")).to_be_disabled()

    forward(code, 61)
    expect(host.get_by_text(re.compile(r"^Bilal · \d+s ago$"))).to_be_visible()
    expect(host.get_by_text(re.compile(r"^Charu · \d+s ago$"))).to_be_visible()
    expect(bilal.get_by_text("Hunters saw you here")).to_be_visible()
    host.wait_for_timeout(1000)
    host.screenshot(path=f"{SHOTS}/06-hunter-pings.png")
    bilal.screenshot(path=f"{SHOTS}/07-hider-hunting.png")

    # Zone warning with countdown, then back inside.
    c_ctx.set_geolocation(at(-420, 40))
    expect(charu.get_by_text(re.compile(r"OUTSIDE THE ZONE .* Get back in 0:\d\d"))).to_be_visible()
    sos_visible(charu, "zone warning")
    charu.screenshot(path=f"{SHOTS}/08-outside.png")
    c_ctx.set_geolocation(at(-90, 40))
    expect(charu.get_by_text(re.compile("OUTSIDE THE ZONE"))).to_be_hidden()

    # Pocket mode keeps the SOS button.
    btn(charu, "Pocket mode").click()
    sos_visible(charu, "pocket mode")
    charu.screenshot(path=f"{SHOTS}/09-pocket.png")
    beeps = charu.evaluate("window.beeps")

    # Tag.
    btn(host, "I tagged someone").click()
    sos_visible(host, "tag picker")
    btn(host, "Bilal").click()
    btn(host, "Yes, I tagged Bilal").click()
    expect(bilal.get_by_text("Asha says they tagged you")).to_be_visible()
    sos_visible(bilal, "tag prompt")
    bilal.screenshot(path=f"{SHOTS}/10-tag-prompt.png")
    btn(bilal, "Yes, I'm caught").click()
    expect(bilal.get_by_text("WATCHING")).to_be_visible()
    expect(host.get_by_text("Dhappa! You caught Bilal.")).to_be_visible()

    # SOS reaches everyone, even before the sender's phone has a location.
    b_ctx.set_geolocation(None)
    btn(bilal, "SOS or end game for me").click()
    bilal.screenshot(path=f"{SHOTS}/11-sos-sheet.png")
    btn(bilal, "Alert my group").click()
    expect(host.get_by_text(re.compile("SOS: Bilal needs help. Their location is not available"))).to_be_visible()
    expect(charu.get_by_text(re.compile("SOS: Bilal needs help"))).to_be_visible()
    expect(charu.get_by_text("Press and hold to unlock")).to_be_hidden()
    assert charu.evaluate("window.beeps") >= beeps + 3, "no alarm sound without vibration"
    b_ctx.set_geolocation(at(80, 60))
    expect(host.get_by_text(re.compile(r"SOS: Bilal needs help, \d+ m away"))).to_be_visible()
    host.screenshot(path=f"{SHOTS}/12-sos-seen.png")
    btn(bilal, "I'm OK now").click()
    expect(host.get_by_text(re.compile("SOS: Bilal needs help"))).to_be_hidden()

    # A refresh brings the player back into the running game.
    charu.reload()
    expect(charu.get_by_text("HIDER")).to_be_visible()

    # Let a few track points build up while people move, then run out the clock.
    for step in range(1, 5):
        host_ctx.set_geolocation(at(-20 * step, 10 * step))
        c_ctx.set_geolocation(at(-90 - 25 * step, 40 + 15 * step))
        host.wait_for_timeout(5000)
        forward(code, 10)
    forward(code, 1900)
    expect(host.get_by_text("Hiders win")).to_be_visible()
    expect(host.get_by_text("30:00 · survived")).to_be_visible()
    expect(host.get_by_label("Replay position")).to_be_visible()
    sos_visible(host, "results")
    host.screenshot(path=f"{SHOTS}/13-results.png", full_page=True)
    host.get_by_label("Replay position").scroll_into_view_if_needed()
    btn(host, "Play").click()
    host.wait_for_timeout(1500)
    host.screenshot(path=f"{SHOTS}/14-replay.png")

    # End game for me.
    btn(charu, "SOS or end game for me").click()
    btn(charu, "End game for me").click()
    btn(charu, "Yes, end game for me").click()
    expect(charu.get_by_label("Your name")).to_be_visible()

    # Delete my data.
    btn(charu, "Privacy & my data").click()
    btn(charu, "Delete my data").click()
    btn(charu, "Yes, delete my data").click()
    expect(charu.get_by_text("Your data has been deleted.")).to_be_visible()

    browser.close()

real = [e for e in errors if "Failed to load resource" not in e]
if real:
    print("\n".join(real[:20]))
    sys.exit(1)
print("E2E PASS")
