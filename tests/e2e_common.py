"""Helpers shared by the browser tests."""
import os

from playwright.sync_api import expect

APP = os.environ.get("APP_URL", "http://127.0.0.1:8099/")
SHOTS = os.environ.get("SHOTS", "/tmp/shots")
PARK = (28.5933, 77.2197)
os.makedirs(SHOTS, exist_ok=True)


def at(north, east):
    return {"latitude": PARK[0] + north / 111320, "longitude": PARK[1] + east / 97750, "accuracy": 8}


# A plain pale tile, so the map renders without internet.
TILE = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763b8fff0310004e502727"
    "5f4f5b40000000049454e44ae426082"
)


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
