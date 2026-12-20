"""Plays a Scope game with three phones in headless Chrome and a pretend camera.

Needs: the web build served on :8099 (built with EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321),
tests/fake-supabase.mjs running, numpy + Pillow. Each phone's camera shows a night park; a test sets
which coloured light is in the middle of the picture.
"""
import base64
import io
import json
import re
import sys
import urllib.request

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright, expect

from e2e_common import APP, SHOTS, TILE, at, btn, sos_visible

API = "http://127.0.0.1:54321"
expect.set_options(timeout=15000)
errors = []
W, H = 1280, 720
RED, GREEN, ORANGE = (1, 0.06, 0.06), (0.08, 1, 0.12), (1, 0.6, 0.12)


def scene(lights, seed=5):
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 1, H)[:, None]
    base = (18 + 22 * y).repeat(W, 1)
    img = np.stack([base, base * 1.05, base * 0.95], -1).astype(np.float32) + rng.normal(0, 4, (H, W, 1))
    yy, xx = np.mgrid[0:H, 0:W]
    for cx, cy, sig, tint, power in lights:
        I = np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * sig * sig))
        burn = np.clip((I - 0.8) * 900, 0, None)
        for k in range(3):
            img[:, :, k] += I * power * tint[k] + burn
    buf = io.BytesIO()
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=70, subsampling=2)
    return base64.b64encode(buf.getvalue()).decode()


LAMP = (1000, 150, 40, ORANGE, 420)
SCENES = {
    "red": [(640, 302, 3.2, RED, 520), LAMP],
    "green": [(640, 302, 3.2, GREEN, 520), LAMP],
    "dark": [LAMP],
}
DATA = {k: scene(v) for k, v in SCENES.items()}

FAKE_CAMERA = """
(() => {
  const data = %s;
  const imgs = {};
  for (const k in data) { imgs[k] = new Image(); imgs[k].src = 'data:image/jpeg;base64,' + data[k]; }
  window.__scene = 'dark';
  navigator.mediaDevices.getUserMedia = async () => {
    const c = document.createElement('canvas'); c.width = %d; c.height = %d;
    const g = c.getContext('2d');
    const draw = () => { const im = imgs[window.__scene]; if (im && im.complete) g.drawImage(im, 0, 0); };
    draw();
    setInterval(draw, 66);
    return c.captureStream(15);
  };
})();
"""


def forward(code, seconds):
    req = urllib.request.Request(f"{API}/test/forward", data=json.dumps({"code": code, "seconds": seconds}).encode())
    urllib.request.urlopen(req).read()


def phone(browser, name, pos):
    ctx = browser.new_context(
        viewport={"width": 390, "height": 760}, device_scale_factor=2, is_mobile=True, has_touch=True,
        geolocation=pos, permissions=["geolocation", "camera"],
    )
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(body=TILE, content_type="image/png"))
    ctx.add_init_script(FAKE_CAMERA % (json.dumps(DATA), W, H))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    page.on("console", lambda m: m.type == "error" and errors.append(f"{name}: {m.text}"))
    page.goto(APP)
    page.get_by_label("Birth month").fill("3")
    page.get_by_label("Birth year").fill("1998")
    btn(page, "Continue").click()
    page.get_by_label("Your name").fill(name)
    return ctx, page


def light(page, colour):
    page.evaluate(f"window.__scene = '{colour}'")


def team_button(page, colour):
    return page.get_by_role("button", name=re.compile(rf"^(✓ )?{colour} \(\d+\)$"))


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    host_ctx, host = phone(browser, "Asha", at(0, 0))
    b_ctx, bilal = phone(browser, "Bilal", at(10, 5))
    c_ctx, charu = phone(browser, "Charu", at(-90, 40))

    btn(host, "Create a game").click()
    btn(host, "I agree to all of these").click()
    expect(host.get_by_text("Waiting room")).to_be_visible()
    code = host.get_by_text(re.compile(r"^[A-HJKMNP-Z2-9]{6}$")).first.inner_text()
    print("code", code)

    # Host settings: Scope, a short get-ready time and a 5 second respawn.
    btn(host, "Zone & settings").click()
    expect(host.get_by_text("Tap the centre of the zone")).to_be_visible()
    host.wait_for_timeout(600)
    btn(host, "Use this zone").click()
    btn(host, "Scope").click()
    expect(host.get_by_text("Two teams wear coloured lights")).to_be_visible()
    for _ in range(2):
        btn(host, "Less Get-ready time").click()
    for _ in range(3):
        btn(host, "Less Back in after a hit").click()
    expect(host.get_by_text("5 s", exact=True)).to_be_visible()
    host.screenshot(path=f"{SHOTS}/s1-settings.png", full_page=True)
    btn(host, "Save").click()

    for page in (bilal, charu):
        page.get_by_label("Room code").fill(code.lower())
        btn(page, "Join").click()
        btn(page, "I agree to all of these").click()
        expect(page.get_by_text("Waiting room")).to_be_visible()

    # Teams.
    expect(team_button(host, "Red")).to_be_visible()
    team_button(host, "Red").click()
    team_button(bilal, "Green").click()
    team_button(charu, "Green").click()
    expect(host.get_by_role("button", name="Start game (3 ready)")).to_be_visible()
    expect(host.get_by_role("button", name=re.compile(r"^✓ Red \(1\)$"))).to_be_visible()
    expect(host.get_by_role("button", name=re.compile(r"^Green \(2\)$"))).to_be_visible()
    expect(host.get_by_text("Scope game")).to_be_visible()
    sos_visible(host, "scope lobby")
    host.screenshot(path=f"{SHOTS}/s2-lobby.png", full_page=True)
    btn(host, "Start game (3 ready)").click()

    expect(host.get_by_text("You are Red")).to_be_visible()
    expect(bilal.get_by_text("You are Green")).to_be_visible()
    sos_visible(host, "scope reveal")
    host.screenshot(path=f"{SHOTS}/s3-reveal.png")
    for page in (host, bilal, charu):
        btn(page, "Got it").click()
    expect(btn(host, "Shooting opens soon")).to_be_disabled()
    expect(host.get_by_text("Get ready", exact=True)).to_be_visible()
    sos_visible(host, "get ready")

    forward(code, 61)
    expect(btn(host, "FIRE")).to_be_enabled()
    expect(btn(bilal, "FIRE")).to_be_enabled()
    sos_visible(host, "scope camera")

    # A miss: nothing in the box, then the right colour of light from the wrong team.
    light(host, "dark")
    expect(host.get_by_text("Looking for a green light")).to_be_visible()
    btn(host, "FIRE").click()
    expect(host.get_by_text("Miss. No green light in the box.")).to_be_visible()
    host.wait_for_timeout(1800)
    light(host, "red")  # an own-team light does not count
    host.wait_for_timeout(800)
    btn(host, "FIRE").click()
    expect(host.get_by_text("Miss. No green light in the box.")).to_be_visible()
    host.wait_for_timeout(1800)

    # A hit: Bilal's green light is 11 m away by GPS.
    light(host, "green")
    expect(host.get_by_text("Green light in the box")).to_be_visible()
    host.screenshot(path=f"{SHOTS}/s4-aim.png")
    host.wait_for_timeout(500)  # the light has to stay in the box for a couple of frames
    btn(host, "FIRE").click()
    expect(host.get_by_text("Hit sent. Waiting for Bilal to confirm.")).to_be_visible()
    expect(bilal.get_by_text("Asha says they hit you")).to_be_visible()
    sos_visible(bilal, "incoming hit")
    bilal.screenshot(path=f"{SHOTS}/s5-incoming.png")
    btn(bilal, "Yes, I'm hit").click()
    expect(bilal.get_by_text("You are down")).to_be_visible()
    sos_visible(bilal, "down")
    bilal.screenshot(path=f"{SHOTS}/s6-down.png")
    expect(host.get_by_text("Hit!", exact=True)).to_be_visible()
    host.screenshot(path=f"{SHOTS}/s7-hit.png")
    expect(host.get_by_label(re.compile(r"^Score: Red 1, Green 0"))).to_be_visible()
    # Back in after the respawn.
    expect(bilal.get_by_text("You are down")).to_be_hidden()
    expect(btn(bilal, "FIRE")).to_be_visible()

    # Charu is far away: a light is seen but nobody is in range.
    host.wait_for_timeout(1800)
    b_ctx.set_geolocation(at(150, 0))
    host.wait_for_timeout(9000)  # long enough for fresh fixes and the faster Scope sync
    btn(host, "FIRE").click()
    expect(host.get_by_text(re.compile(r"no enemy is close by GPS"))).to_be_visible()
    host.screenshot(path=f"{SHOTS}/s8-no-target.png")

    # Map tab: teammates only, SOS still on top.
    btn(host, "Map").click()
    sos_visible(host, "scope map")
    host.wait_for_timeout(800)
    host.screenshot(path=f"{SHOTS}/s9-map.png")
    btn(host, "Players").click()
    expect(host.get_by_text("Red (your team)")).to_be_visible()
    expect(host.get_by_text(re.compile(r"1 hit · 0 down"))).to_be_visible()
    sos_visible(host, "scope players")
    host.screenshot(path=f"{SHOTS}/s10-players.png")
    btn(host, "Close").click()

    # Run out the clock: red leads 1 to 0.
    forward(code, 1900)
    expect(host.get_by_text("Red wins")).to_be_visible()
    expect(host.get_by_text(re.compile(r"Red 1 – 0 Green"))).to_be_visible()
    expect(host.get_by_text("Time ran out.", exact=True)).to_be_visible()
    sos_visible(host, "scope results")
    host.screenshot(path=f"{SHOTS}/s11-results.png", full_page=True)

    browser.close()

real = [e for e in errors if "Failed to load resource" not in e]
if real:
    print("\n".join(real[:20]))
    sys.exit(1)
print("SCOPE E2E PASS")
