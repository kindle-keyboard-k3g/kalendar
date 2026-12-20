"""Verify the k4 PWA using a synthetic family, isolated SQLite and headless Chromium.

Inputs: installed Node dependencies, Python Playwright and Chromium; no production credentials.
Environment: all server credentials are generated for this run.
Outputs: outputs/pwa-verify/<timestamp>/report.json and .playwright-mcp/pwa-<timestamp>/*.png.
Example: python scripts/simulator/Verify-Pwa.py
"""

import datetime
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect


ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "server"
NODE = ["node", "--experimental-strip-types"]
USER_EMAIL = "family@example.test"


def choose_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def prepare_environment(directory):
    port = choose_port()
    endpoint = f"http://127.0.0.1:{port}"
    environment = dict(os.environ)
    environment.update(
        DATABASE_URL="file:" + (directory / "test.sqlite").as_posix(),
        BETTER_AUTH_SECRET=secrets.token_hex(48),
        PUBLIC_BASE_URL=endpoint,
        PORT=str(port), LISTEN_HOST="127.0.0.1",
        ALLOW_INSECURE_DEMO="0", ALLOW_INSECURE_HTTP="1", COOKIE_SECURE="false",
        ADMIN_EMAIL=USER_EMAIL, ADMIN_PASSWORD=secrets.token_urlsafe(32),
        ADMIN_NAME="Família Teste", FAMILY_NAME="Casa Teste",
    )
    for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMARTTHINGS_WEBHOOK_SECRET"):
        environment.pop(name, None)
    return endpoint, environment


def initialize_database(environment):
    commands = [NODE + ["src/initialize.ts"],
                ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"],
                NODE + ["src/admin.ts", "bootstrap"]]
    for command in commands:
        subprocess.run(command, cwd=SERVER, env=environment, check=True, capture_output=True)


def wait_until_ready(endpoint, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Synthetic server stopped before readiness")
        try:
            with urlopen(endpoint, timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError("Synthetic server readiness timed out")


def login(page, endpoint, password, screenshots):
    page.goto(endpoint + "/login")
    page.screenshot(path=screenshots / "login-desktop.png")
    page.locator("#email").fill(USER_EMAIL)
    page.locator("#password").fill(password)
    page.locator("#login-form button[type=submit]").click()
    expect(page.locator("#app-shell")).to_be_visible()


def pair_device(page, endpoint):
    page.locator(".app-sidebar [data-tab=devices]").click()
    client = {"client_id": "k4-kindler"}
    grant = page.request.post(endpoint + "/v1/pairing/code", data=client).json()
    page.locator("#pair-code").fill(grant["user_code"])
    page.locator("#pair-name").fill("Kindle Teste")
    page.locator("#pair-approve").click()
    expect(page.locator("#pair-status")).to_contain_text("Código aprovado")
    request = dict(client, grant_type="urn:ietf:params:oauth:grant-type:device_code", device_code=grant["device_code"])
    issued = page.request.post(endpoint + "/v1/pairing/token", data=request).json()
    headers = {"Authorization": "Bearer " + issued["access_token"]}
    bundle = page.request.get(endpoint + "/v1/device/bundle", headers=headers)
    assert bundle.ok and bundle.body().startswith(b"K4P1")
    applied = {"kind": "applied", "revision": 1, "id": "verify-pwa", "occurredAt": int(time.time())}
    assert page.request.post(endpoint + "/v1/device/events", data={"version": 1, "events": [applied]}, headers=headers).ok
    expect(page.locator("#pair-status")).to_contain_text("vinculado e sincronizado", timeout=15000)
    expect(page.locator("#token-reveal-banner")).to_be_hidden()


def populate(page):
    page.locator(".app-sidebar [data-tab=editor]").click()
    page.locator("#widget-title").fill("09:30")
    page.locator("#widget-lines").fill("Dentista\nHoje • Centro")
    page.locator("#widget-submit-btn").click()
    expect(page.locator("#widgets-list")).to_contain_text("09:30")
    page.locator("#widgets-list").get_by_role("button", name="Editar").click()
    page.locator("[data-tile='2x2']").click()
    expect(page.locator("#widget-type")).to_have_value("birthday")
    page.locator("[data-tile='2x1']").click()
    expect(page.locator("#widget-type")).to_have_value("agenda")
    page.locator("#widget-submit-btn").click()
    page.locator(".app-sidebar [data-tab=photos]").click()
    page.locator("#photo-file-input").set_input_files(SERVER / "demo" / "01-familia.jpg")
    expect(page.locator("#photos-count-badge")).to_contain_text("1 / 8")
    page.locator(".app-sidebar [data-tab=editor]").click()
    page.wait_for_function("document.querySelector('#preview-img').naturalWidth === 600")


def capture_layouts(page, screenshots):
    measurements = []
    contrast_script = Path(__file__).with_name("pwa-contrast.js").read_text(encoding="utf-8")
    for width, height in [(1440, 900), (390, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        for tab in ("editor", "photos", "energy", "devices"):
            page.locator(f"[data-tab={tab}]:visible").first.click()
            expect(page.locator(f"#tab-{tab}")).to_be_visible()
            page.screenshot(path=screenshots / f"{tab}-{width}.png", full_page=True)
            actual = page.evaluate("document.documentElement.scrollWidth")
            contrast = page.evaluate(contrast_script)
            measurements.append({"tab": tab, "viewport": width, "pageWidth": actual, "contrast": contrast})
            assert actual <= width, f"Horizontal overflow in {tab}: {actual} > {width}"
            assert not contrast["failures"], f"Contrast violations in {tab}: {contrast['failures']}"
    return measurements


def verify_offline(page, context):
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    context.set_offline(True)
    expect(page.locator("#offline-banner")).to_be_visible()
    response = page.evaluate("fetch('/v1/admin/me').then(response => response.json())")
    assert response.get("offline") is True
    page.reload(wait_until="domcontentloaded")
    expect(page.locator("#boot-offline")).to_be_visible()
    expect(page.locator("#app-shell")).to_be_hidden()
    context.set_offline(False)
    page.reload()
    expect(page.locator("#app-shell")).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("#mobile-nav [data-tab=devices]").click()
    page.locator("#mobile-logout-btn").click()
    expect(page.locator("#login-form")).to_be_visible()


def verify_browser(endpoint, password, screenshots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        login(page, endpoint, password, screenshots)
        pair_device(page, endpoint)
        populate(page)
        measurements = capture_layouts(page, screenshots)
        page.set_viewport_size({"width": 1440, "height": 900})
        verify_offline(page, context)
        assert not errors, f"Uncaught page errors: {len(errors)}"
        browser.close()
        return {"layouts": measurements, "privateOfflineData": "blocked", "pageErrors": len(errors)}


def main():
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    output = ROOT / "outputs" / "pwa-verify" / stamp
    screenshots = ROOT / ".playwright-mcp" / ("pwa-" + stamp)
    output.mkdir(parents=True)
    screenshots.mkdir(parents=True)
    report = {"screenshots": str(screenshots), "status": "failed"}
    try:
        with tempfile.TemporaryDirectory(prefix="pwa-audit-", dir=ROOT / "tmp") as temporary:
            endpoint, environment = prepare_environment(Path(temporary))
            initialize_database(environment)
            process = subprocess.Popen(NODE + ["src/index.ts"], cwd=SERVER, env=environment,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                wait_until_ready(endpoint, process)
                report.update(verify_browser(endpoint, environment["ADMIN_PASSWORD"], screenshots))
                report["status"] = "passed"
            finally:
                process.terminate()
                process.wait(timeout=10)
    finally:
        destination = output / "report.json"
        destination.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(destination)


if __name__ == "__main__":
    main()
