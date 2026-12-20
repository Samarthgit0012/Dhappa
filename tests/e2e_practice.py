"""One phone plays a practice round. Nothing may reach the game server.

Needs only the web build served on :8099.
"""
import os

from playwright.sync_api import sync_playwright, expect

from e2e_common import APP, SHOTS, TILE, at, btn, sos_visible

expect.set_options(timeout=15000)
errors, server_calls = [], []


def phone(browser, allow_location):
    ctx = browser.new_context(
        viewport={"width": 390, "height": 760}, device_scale_factor=2, is_mobile=True, has_touch=True,
        geolocation=at(0, 0), permissions=["geolocation"] if allow_location else [],
    )
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(body=TILE, content_type="image/png"))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("request", lambda r: ("/rest/v1/" in r.url or "/auth/v1/" in r.url) and server_calls.append(r.url))
    page.goto(APP)
    page.get_by_label("Birth month").fill("3")
    page.get_by_label("Birth year").fill("1998")
    btn(page, "Continue").click()
    btn(page, "Practice alone (computer players)").click()
    expect(page.get_by_text("Your location is not sent anywhere", exact=False)).to_be_visible()
    btn(page, "I agree to all of these").click()
    btn(page, "Got it").click()
    return ctx, page


def tag(page, who):
    expect(btn(page, "I tagged someone")).to_be_enabled(timeout=30000)
    btn(page, "I tagged someone").click()
    btn(page, who).click()
    btn(page, f"Yes, I tagged {who}").click()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    ctx, page = phone(browser, allow_location=True)
    for label in ("Practice, time left", "2 hiding", "0 caught", "2 hunting"):
        expect(page.get_by_text(label, exact=True)).to_be_visible(timeout=30000)
    sos_visible(page, "practice game")
    expect(page.get_by_text("Next ping in", exact=False)).to_be_visible(timeout=30000)
    expect(page.get_by_text("Luna (computer) ·", exact=False)).to_be_visible()
    page.screenshot(path=f"{SHOTS}/practice-game.png")
    tag(page, "Luna (computer)")
    expect(page.get_by_text("Gotcha! You caught Luna (computer).")).to_be_visible()
    tag(page, "Pip (computer)")
    expect(page.get_by_text("Hunters win")).to_be_visible()
    expect(page.get_by_text("That was practice.", exact=False)).to_be_visible()
    expect(btn(page, "Play")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/practice-results.png", full_page=True)
    btn(page, "Back to home").click()
    expect(btn(page, "Practice alone (computer players)")).to_be_visible()
    ctx.close()

    # With location refused the round still works, and SOS can end it.
    ctx, page = phone(browser, allow_location=False)
    expect(page.get_by_text("Location is blocked", exact=False)).to_be_visible()
    tag(page, "Luna (computer)")
    expect(page.get_by_text("Gotcha! You caught Luna (computer).")).to_be_visible()
    btn(page, "SOS or end game for me").click()
    expect(page.get_by_text("nobody is alerted", exact=False)).to_be_visible()
    btn(page, "End practice").click()
    expect(btn(page, "Practice alone (computer players)")).to_be_visible()
    ctx.close()
    browser.close()

assert not server_calls, f"practice contacted the server: {server_calls[:3]}"
real = [e for e in errors if "geolocation" not in e.lower()]
assert not real, real
print("PASS: practice round")
