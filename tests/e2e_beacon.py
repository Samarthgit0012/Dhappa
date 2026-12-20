"""The light test page, run against a pretend camera that shows a night park.

Needs public/ served on :8101 (python3 -m http.server 8101 --directory public) and numpy + Pillow.
The scenes are JPEG-compressed with 4:2:0 colour, like a phone camera does to a small coloured light.
"""
import base64
import io
import os
import re
import sys

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright, expect

URL = os.environ.get("BEACON_URL", "http://127.0.0.1:8101/beacon.html")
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


LAMP = (1000, 150, 40, ORANGE, 420)  # an orange street lamp off to the side
SCENES = {
    "red": [(640, 302, 3.2, RED, 520), LAMP],
    "green": [(640, 302, 3.2, GREEN, 520), LAMP],
    "far_red": [(640, 302, 1.4, RED, 520), LAMP],
    "none": [LAMP],
}

FAKE_CAMERA = """
(() => {
  const img = new Image();
  img.src = 'data:image/jpeg;base64,%s';
  navigator.mediaDevices.getUserMedia = async () => {
    await img.decode();
    const c = document.createElement('canvas'); c.width = %d; c.height = %d;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    setInterval(() => g.drawImage(img, 0, 0), 66);
    return c.captureStream(15);
  };
})();
"""


def run(p, name, steps):
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 390, "height": 760}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.add_init_script(FAKE_CAMERA % (SCENE_DATA[name], W, H))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.get_by_role("button", name="Aim and fire").click()
    expect(page.locator("#cam")).to_be_visible()
    page.wait_for_timeout(1000)
    out = steps(page)
    ctx.close(); browser.close()
    return out


def shot(page, colour, dist="10"):
    page.locator(f'[data-c="{colour}"]').click()
    page.locator(f'[data-d="{dist}"]').click()
    page.wait_for_timeout(900)
    page.locator("#fire").click()
    page.wait_for_timeout(150)
    return page.locator("#msg").inner_text()


SCENE_DATA = {k: scene(v) for k, v in SCENES.items()}


def main():
    with sync_playwright() as p:
        t = run(p, "red", lambda pg: (shot(pg, "red", "10"), shot(pg, "green", "10")))
        assert t[0].startswith("HIT"), t
        assert t[1].startswith("MISS"), t
        print("red light:", t[0].replace("\n", " | "), "||", t[1].replace("\n", " | "))

        t = run(p, "green", lambda pg: (shot(pg, "green", "5"), shot(pg, "red", "5")))
        assert t[0].startswith("HIT") and t[1].startswith("MISS"), t
        print("green light OK")

        t = run(p, "far_red", lambda pg: shot(pg, "red", "30"))
        assert t.startswith("HIT"), t
        print("small far red light:", t.replace("\n", " | "))

        def none_steps(pg):
            r = [shot(pg, c, "none") for c in ("red", "green", "blue")]
            pg.get_by_role("button", name="Results").click()
            expect(pg.locator("#tbl")).to_contain_text("No light")
            return r, pg.locator("#raw").input_value()
        t, raw = run(p, "none", none_steps)
        assert all(x.startswith("MISS") for x in t), t
        assert "red No light: 0 of 1" in raw, raw
        print("no light: no false hits")

        def results_steps(pg):
            shot(pg, "red", "10"); shot(pg, "red", "10")
            pg.get_by_role("button", name="Results").click()
            expect(pg.locator("#tbl")).to_contain_text("2 of 2")
            return pg.locator("#raw").input_value()
        raw = run(p, "red", results_steps)
        assert re.search(r"red 10 m: 2 of 2", raw), raw
        print("results tally OK")
    assert not errors, errors
    print("beacon e2e passed")


if __name__ == "__main__":
    sys.exit(main())
