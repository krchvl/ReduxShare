import sys

from playwright.sync_api import sync_playwright

output_dir = sys.argv[1]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1000, "height": 700}, device_scale_factor=2)
    page.goto("http://127.0.0.1:4174/attempt-status-panel-capture.html", wait_until="networkidle")
    page.wait_for_function("document.documentElement.dataset.captureReady === 'true'")
    page.wait_for_timeout(400)
    bounds = page.locator("#reduxshare-attempt-status-panel").bounding_box()
    if not bounds:
        raise RuntimeError("Production attempt status panel is not visible")
    for index in range(120):
        answered = round(index / 119 * 8)
        page.evaluate("answered => window.captureAttemptStatusPanel(answered)", answered)
        page.wait_for_timeout(8)
        page.screenshot(
            path=f"{output_dir}/panel-{index:03d}.png",
            clip={key: round(value) for key, value in bounds.items()},
            omit_background=True,
        )
    browser.close()
