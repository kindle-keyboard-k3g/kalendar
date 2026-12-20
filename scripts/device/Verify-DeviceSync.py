"""Test native K4P1 HTTP transport over a private USB SSH reverse tunnel.

Input: configured SSH alias to a Kindle with /mnt/us/k4/bin/k4-kindler deployed, Node dependencies.
Credentials: generated solely for an isolated temporary SQLite server and passed via SSH stdin.
Output: outputs/device-sync/<timestamp>.json, including cache hash and applied-event count.
Example: python scripts/device/Verify-DeviceSync.py --ssh-host kindl4g
"""

import argparse
from contextlib import closing
import datetime
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "server"
NODE = ["node", "--experimental-strip-types"]


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def prepare_server(database, port):
    environment = dict(os.environ, DATABASE_URL="file:" + database.as_posix(),
                       PUBLIC_BASE_URL=f"http://127.0.0.1:{port}", PORT=str(port), LISTEN_HOST="127.0.0.1",
                       BETTER_AUTH_SECRET=secrets.token_hex(48), ALLOW_INSECURE_DEMO="1")
    for key in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMARTTHINGS_WEBHOOK_SECRET"):
        environment.pop(key, None)
    for args in [NODE + ["src/initialize.ts"], ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]]:
        subprocess.run(args, cwd=SERVER, env=environment, capture_output=True, check=True)
    device = subprocess.run(NODE + ["src/admin.ts", "demo"], cwd=SERVER, env=environment,
                            capture_output=True, check=True, text=True)
    credential = json.loads(device.stdout)["token"]
    process = subprocess.Popen(NODE + ["src/index.ts"], cwd=SERVER, env=environment,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return process, credential


def bundle_hash(port, token, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Test server exited before readiness")
        try:
            request = Request(f"http://127.0.0.1:{port}/v1/device/bundle", headers={"Authorization": "Bearer " + token})
            with urlopen(request, timeout=1) as response:
                return hashlib.sha256(response.read()).hexdigest()
        except OSError:
            time.sleep(0.2)
    raise RuntimeError("Test server readiness timed out")


def verify_native(ssh, port, token):
    cache = "/tmp/k4-sync-" + secrets.token_hex(8) + ".bundle"
    tunnel = subprocess.Popen(ssh[:-1] + ["-o", "ExitOnForwardFailure=yes", "-N", "-R", f"{port}:127.0.0.1:{port}", ssh[-1]],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1)
        if tunnel.poll() is not None:
            raise RuntimeError("USB SSH reverse forwarding is unavailable")
        command = (f"read -r K4_DEVICE_TOKEN; export K4_DEVICE_TOKEN K4_TEST_HTTP=1 K4_ENDPOINT=http://127.0.0.1:{port}; "
                   f"/mnt/us/k4/bin/k4-kindler --sync {cache} && /mnt/us/k4/bin/k4-kindler --sync {cache} && "
                   f"/mnt/us/usbnet/bin/openssl dgst -sha256 {cache} | awk '{{print tolower($NF)}}'")
        result = subprocess.run(ssh + [command], input=(token + "\n").encode("utf-8"), capture_output=True, timeout=70)
        if result.returncode:
            detail = result.stderr.decode("utf-8", errors="replace").replace(token, "[redacted]").strip()
            raise RuntimeError("Native synchronization failed: " + detail)
        lines = result.stdout.decode("utf-8").splitlines()
        assert lines[:2] == ['"1"', '"1"'], "Unexpected bundle revision"
        return lines[2].split()[0]
    finally:
        try:
            subprocess.run(ssh + [f"rm -f {cache} {cache}.tmp"], capture_output=True, timeout=10, check=True)
        finally:
            if tunnel.poll() is None:
                tunnel.terminate()
                tunnel.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ssh-host", default="kindl4g")
    args = parser.parse_args()
    ssh = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", args.ssh_host]
    directory = ROOT / "outputs" / "device-sync"
    directory.mkdir(parents=True, exist_ok=True)
    output = directory / (datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S") + ".json")
    report = {"status": "failed"}
    try:
        with tempfile.TemporaryDirectory(prefix="device-sync-", dir=ROOT / "tmp") as temporary:
            database = Path(temporary) / "sync.sqlite"
            port = free_port()
            server, token = prepare_server(database, port)
            try:
                expected = bundle_hash(port, token, server)
                actual = verify_native(ssh, port, token)
                with closing(sqlite3.connect(database)) as connection:
                    revision = connection.execute('SELECT "appliedRevision" FROM "Device"').fetchone()[0]
                    events = connection.execute('SELECT count(*) FROM "DeviceEvent" WHERE "kind" = ?', ("applied",)).fetchone()[0]
                assert expected == actual and revision == events == 1
                report.update(status="passed", cacheHash=actual, appliedRevision=revision, acceptedEvents=events)
            finally:
                server.terminate()
                server.wait(timeout=10)
    finally:
        output.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(output)


if __name__ == "__main__":
    main()
