import sys

from playwright.sync_api import sync_playwright

output_dir = sys.argv[1]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 32, "height": 32}, device_scale_factor=1)
    page.goto("http://127.0.0.1:4174/help-hint-source-capture.html", wait_until="networkidle")
    page.wait_for_timeout(240)
    page.screenshot(path=f"{output_dir}/widget.png", clip={"x": 0, "y": 0, "width": 32, "height": 32}, omit_background=True)
    browser.close()
