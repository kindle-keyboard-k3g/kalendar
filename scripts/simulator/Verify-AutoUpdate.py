"""Verify end-to-end native self-update across server/, GitHub Releases, host-ELF execv, and ARM qemu-arm.

Inputs: built Docker images k4-client-host:local and k4-client-arm:local on context mc106475,
        Node dependencies in server/, and server/demo.bundle.
Environment: all server credentials and SQLite DB are generated per run; no secrets are logged.
Outputs: outputs/auto-update/<YYYY-MM-DD_HHMMSS>.json.
Example: python scripts/simulator/Verify-AutoUpdate.py
"""

import argparse
import datetime
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "server"
NODE = ["node", "--experimental-strip-types"]
DOCKER_CONTEXT = "mc106475"
SSH_REMOTE = "mc106475-wg"


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def docker_cmd(*args, input_bytes=None, check=True, timeout=180):
    return subprocess.run(
        ["docker", "--context", DOCKER_CONTEXT, *args],
        input=input_bytes,
        capture_output=True,
        check=check,
        timeout=timeout,
    )


def extract_image_artifacts(image, image_dir, names, destination):
    destination.mkdir(parents=True, exist_ok=True)
    container = "k4-au-extract-" + secrets.token_hex(6)
    docker_cmd("create", "--name", container, "--network", "none", "--entrypoint", "/bin/sh", image, "-c", "true")
    extracted = {}
    try:
        for name in names:
            target = destination / name
            docker_cmd("cp", f"{container}:{image_dir}/{name}", str(target))
            extracted[name] = target.read_bytes()
    finally:
        docker_cmd("rm", "-f", container, check=False)
    return extracted


def detect_host_arch():
    res = docker_cmd("run", "--rm", "--network", "none", "--entrypoint", "/release/k4-kindler", "k4-client-host:local", "--version")
    line = res.stdout.decode("utf-8", errors="replace").strip()
    if "(" not in line or ")" not in line:
        raise RuntimeError(f"Unexpected host --version output: {line!r}")
    return line.split("(")[-1].split(")")[0].strip()


def detect_arm_arch():
    script = (
        "compiler=$(find /opt/koxtoolchain -type f -name '*-g++' | head -n 1); "
        "sysroot=$(\"$compiler\" -print-sysroot); "
        "qemu-arm -cpu cortex-a8 -L \"$sysroot\" /arm/k4-kindler --version"
    )
    res = docker_cmd("run", "--rm", "--network", "none", "--entrypoint", "/bin/sh", "k4-client-arm:local", "-c", script)
    line = res.stdout.decode("utf-8", errors="replace").strip()
    if "(" not in line or ")" not in line:
        raise RuntimeError(f"Unexpected ARM --version output: {line!r}")
    return line.split("(")[-1].split(")")[0].strip()


def run_container_script(image, script_text, files, timeout=180):
    container = "k4-au-run-" + secrets.token_hex(6)
    docker_cmd("create", "--name", container, "--network", "host", "--entrypoint", "/bin/sh", image, "/test-runner.sh")
    try:
        with tempfile.TemporaryDirectory(prefix="au-stage-", dir=ROOT / "tmp") as stage:
            stage_path = Path(stage)
            runner_path = stage_path / "test-runner.sh"
            runner_path.write_bytes(script_text.replace("\r\n", "\n").encode("utf-8"))
            docker_cmd("cp", str(runner_path), f"{container}:/test-runner.sh")
            for local_path, remote_path in files:
                docker_cmd("cp", str(local_path), f"{container}:{remote_path}")
        res = docker_cmd("start", "-a", container, check=False, timeout=timeout)
        return res.returncode, res.stdout.decode("utf-8", errors="replace"), res.stderr.decode("utf-8", errors="replace")
    finally:
        docker_cmd("rm", "-f", container, check=False)


class MockGitHubState:
    def __init__(self, port, host_arch, arm_arch, host_bins, arm_bins):
        self.port = port
        self.host_arch = host_arch
        self.arm_arch = arm_arch
        self.host_bins = host_bins
        self.arm_bins = arm_bins
        self.lock = threading.Lock()
        self.auth_leaks = []
        self.seen_user_agents = []
        self.seen_accepts = []
        self.requests = []


def make_github_handler(state):
    class GitHubHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            return

        def send_bytes(self, status, content_type, body, extra_headers=None):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            if extra_headers:
                for key, value in extra_headers.items():
                    self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)

        def send_json(self, status, payload):
            self.send_bytes(status, "application/json", json.dumps(payload).encode("utf-8"))

        def asset_url(self, tag, filename):
            return f"http://127.0.0.1:{state.port}/redirect/{tag}/{filename}"

        def build_sums(self, items):
            return "".join(f"{sha256_bytes(data)}  {name}\n" for name, data in items).encode("utf-8")

        def do_GET(self):
            header_names = {k.lower() for k in self.headers.keys()}
            with state.lock:
                state.requests.append(self.path)
                if "authorization" in header_names:
                    state.auth_leaks.append(self.path)
                    self.send_json(403, {"message": "Authorization header leaked to GitHub"})
                    return
                if self.path.startswith("/repos/"):
                    state.seen_user_agents.append(self.headers.get("User-Agent", ""))
                    state.seen_accepts.append(self.headers.get("Accept", ""))

            path = urlsplit(self.path).path
            if path.startswith("/redirect/"):
                rest = path[len("/redirect/"):]
                self.send_response(302)
                self.send_header("Location", f"http://127.0.0.1:{state.port}/cdn/{rest}")
                self.send_header("Content-Length", "0")
                self.send_header("Connection", "close")
                self.end_headers()
                return

            if path.startswith("/cdn/"):
                parts = path[len("/cdn/"):].split("/", 1)
                if len(parts) != 2:
                    self.send_json(404, {"message": "Not found"})
                    return
                tag, filename = parts
                host_name = f"k4-kindler-{state.host_arch}"
                arm_name = f"k4-kindler-{state.arm_arch}"
                if tag == "v1.1.0":
                    mapping = {
                        host_name: state.host_bins["k4-fixture-v2"],
                        arm_name: state.arm_bins["k4-fixture-v2"],
                        "SHA256SUMS": self.build_sums([
                            (host_name, state.host_bins["k4-fixture-v2"]),
                            (arm_name, state.arm_bins["k4-fixture-v2"]),
                        ]),
                    }
                elif tag in ("v1.0.0", "v0.9.0"):
                    mapping = {
                        host_name: state.host_bins["k4-kindler"],
                        arm_name: state.arm_bins["k4-kindler"],
                    }
                elif tag == "badelf":
                    mapping = {host_name: state.arm_bins["k4-fixture-v2"]}
                elif tag == "badselftest":
                    mapping = {host_name: state.host_bins["k4-fixture-bad-selftest"]}
                elif tag == "crash":
                    mapping = {host_name: state.host_bins["k4-fixture-crash"]}
                else:
                    mapping = {}

                blob = mapping.get(filename)
                if blob is None:
                    self.send_json(404, {"message": "Asset not found"})
                    return
                self.send_bytes(200, "application/octet-stream", blob)
                return

            if not path.startswith("/repos/k4test/") or not path.endswith("/releases/latest"):
                self.send_json(404, {"message": "Not found"})
                return

            scenario = path.split("/")[3]
            host_name = f"k4-kindler-{state.host_arch}"
            arm_name = f"k4-kindler-{state.arm_arch}"
            host_v2 = state.host_bins["k4-fixture-v2"]
            arm_v2 = state.arm_bins["k4-fixture-v2"]
            host_v1 = state.host_bins["k4-kindler"]
            arm_v1 = state.arm_bins["k4-kindler"]

            if scenario == "err500":
                self.send_json(500, {"message": "Internal Server Error"})
                return
            if scenario == "badjson":
                self.send_bytes(200, "application/json", b"{not-valid-json")
                return
            if scenario == "sha256sums":
                sums = self.build_sums([(host_name, host_v2), (arm_name, arm_v2)])
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [
                        {"name": host_name, "size": len(host_v2), "browser_download_url": self.asset_url("v1.1.0", host_name)},
                        {"name": arm_name, "size": len(arm_v2), "browser_download_url": self.asset_url("v1.1.0", arm_name)},
                        {"name": "SHA256SUMS", "size": len(sums), "browser_download_url": self.asset_url("v1.1.0", "SHA256SUMS")},
                    ],
                })
                return
            if scenario == "digest":
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [
                        {
                            "name": host_name,
                            "size": len(host_v2),
                            "digest": f"sha256:{sha256_bytes(host_v2)}",
                            "browser_download_url": self.asset_url("v1.1.0", host_name),
                        },
                        {
                            "name": arm_name,
                            "size": len(arm_v2),
                            "digest": f"sha256:{sha256_bytes(arm_v2)}",
                            "browser_download_url": self.asset_url("v1.1.0", arm_name),
                        },
                    ],
                })
                return
            if scenario in ("v100", "v090"):
                tag = "v1.0.0" if scenario == "v100" else "v0.9.0"
                self.send_json(200, {
                    "tag_name": tag,
                    "draft": False,
                    "prerelease": False,
                    "assets": [
                        {
                            "name": host_name,
                            "size": len(host_v1),
                            "digest": f"sha256:{sha256_bytes(host_v1)}",
                            "browser_download_url": self.asset_url(tag, host_name),
                        },
                        {
                            "name": arm_name,
                            "size": len(arm_v1),
                            "digest": f"sha256:{sha256_bytes(arm_v1)}",
                            "browser_download_url": self.asset_url(tag, arm_name),
                        },
                    ],
                })
                return
            if scenario == "badsha":
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [{
                        "name": host_name,
                        "size": len(host_v2),
                        "digest": "sha256:" + ("0" * 64),
                        "browser_download_url": self.asset_url("v1.1.0", host_name),
                    }],
                })
                return
            if scenario == "nochecksum":
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [{
                        "name": host_name,
                        "size": len(host_v2),
                        "browser_download_url": self.asset_url("v1.1.0", host_name),
                    }],
                })
                return
            if scenario == "badelf":
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [{
                        "name": host_name,
                        "size": len(arm_v2),
                        "digest": f"sha256:{sha256_bytes(arm_v2)}",
                        "browser_download_url": self.asset_url("badelf", host_name),
                    }],
                })
                return
            if scenario == "badselftest":
                blob = state.host_bins["k4-fixture-bad-selftest"]
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [{
                        "name": host_name,
                        "size": len(blob),
                        "digest": f"sha256:{sha256_bytes(blob)}",
                        "browser_download_url": self.asset_url("badselftest", host_name),
                    }],
                })
                return
            if scenario == "crash":
                blob = state.host_bins["k4-fixture-crash"]
                self.send_json(200, {
                    "tag_name": "v1.1.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [{
                        "name": host_name,
                        "size": len(blob),
                        "digest": f"sha256:{sha256_bytes(blob)}",
                        "browser_download_url": self.asset_url("crash", host_name),
                    }],
                })
                return

            self.send_json(404, {"message": "Unknown scenario"})

    return GitHubHandler


def make_fault_server_handler():
    class FaultHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            return

        def do_GET(self):
            body = json.dumps({"error": "No release available"}).encode("utf-8")
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(body)

    return FaultHandler


def prepare_server_env(database, port):
    env = dict(
        os.environ,
        DATABASE_URL="file:" + database.as_posix(),
        PUBLIC_BASE_URL=f"http://127.0.0.1:{port}",
        PORT=str(port),
        LISTEN_HOST="127.0.0.1",
        BETTER_AUTH_SECRET=secrets.token_hex(48),
        ALLOW_INSECURE_DEMO="1",
        ALLOW_INSECURE_HTTP="1",
        COOKIE_SECURE="false",
    )
    for key in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMARTTHINGS_WEBHOOK_SECRET"):
        env.pop(key, None)
    return env


def initialize_server(env):
    for args in (NODE + ["src/initialize.ts"], ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]):
        subprocess.run(args, cwd=SERVER, env=env, capture_output=True, check=True)
    device = subprocess.run(NODE + ["src/admin.ts", "demo"], cwd=SERVER, env=env, capture_output=True, check=True, text=True)
    return json.loads(device.stdout)["token"]


def publish_release(env, arch, version, file_path, notes=""):
    pub_env = dict(env, UPDATE_ARCH=arch, UPDATE_VERSION=version, UPDATE_FILE=str(file_path), UPDATE_NOTES=notes)
    res = subprocess.run(NODE + ["src/admin.ts", "publish-update"], cwd=SERVER, env=pub_env, capture_output=True, check=True, text=True)
    return json.loads(res.stdout)


def wait_server_ready(port, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Local Node server exited before readiness")
        try:
            with urlopen(f"http://127.0.0.1:{port}/health", timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError("Local Node server readiness timed out")


def wait_remote_ports(ports, tunnel_process):
    probe = "; ".join(
        f"s = socket.socket(); s.settimeout(1); s.connect(('127.0.0.1', {port})); s.close()"
        for port in ports
    )
    for _ in range(30):
        if tunnel_process.poll() is not None:
            err = tunnel_process.stderr.read().decode("utf-8", errors="replace").strip()
            raise RuntimeError(f"SSH reverse tunnel failed: {err}")
        res = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", SSH_REMOTE, f"python3 -c \"import socket; {probe}\""],
            capture_output=True,
        )
        if res.returncode == 0:
            return
        time.sleep(0.2)
    raise RuntimeError("Timed out waiting for SSH reverse tunnel ports on remote host")


def host_uptodate_server_script(server_port, token):
    return f"""#!/bin/sh
set -eu
export K4_UPDATE_SOURCE=server
export K4_ENDPOINT="http://127.0.0.1:{server_port}"
export K4_DEVICE_TOKEN="{token}"
export K4_TEST_HTTP=1

mkdir -p /tmp/ut
cp /release/k4-kindler /tmp/ut/k4-kindler
chmod 0755 /tmp/ut/k4-kindler
BEFORE=$(stat -c '%i:%Y' /tmp/ut/k4-kindler)
BEFORE_SHA=$(sha256sum /tmp/ut/k4-kindler | awk '{{print $1}}')

OUT=$(/tmp/ut/k4-kindler --check-update)
echo "$OUT" | grep -q '^up-to-date '
/tmp/ut/k4-kindler --self-update

AFTER=$(stat -c '%i:%Y' /tmp/ut/k4-kindler)
AFTER_SHA=$(sha256sum /tmp/ut/k4-kindler | awk '{{print $1}}')
[ "$BEFORE" = "$AFTER" ]
[ "$BEFORE_SHA" = "$AFTER_SHA" ]
echo "HOST_UPTODATE_SERVER_OK"
"""


def host_full_e2e_script(server_port, github_port, fault_port, unused_port, token, host_arch):
    return f"""#!/bin/sh
set -eu
SERVER_URL="http://127.0.0.1:{server_port}"
GITHUB_URL="http://127.0.0.1:{github_port}"
FAULT_URL="http://127.0.0.1:{fault_port}"
UNUSED_URL="http://127.0.0.1:{unused_port}"
TOKEN="{token}"
HOST_ARCH="{host_arch}"
ORIG_SHA=$(sha256sum /release/k4-kindler | awk '{{print $1}}')

# 1. Baseline --version and --self-test
/release/k4-kindler --version | grep -q "1.0.0 ($HOST_ARCH)"
/release/k4-kindler --self-test
echo "PASS:host_version_selftest"

# 2. Server --check-update and --self-update -> 1.1.0
mkdir -p /tmp/t_srv
cp /release/k4-kindler /tmp/t_srv/k4-kindler
chmod 0755 /tmp/t_srv/k4-kindler
K4_UPDATE_SOURCE=server K4_ENDPOINT="$SERVER_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_srv/k4-kindler --check-update | grep -q '^update-available 1.1.0 '
K4_UPDATE_SOURCE=server K4_ENDPOINT="$SERVER_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_srv/k4-kindler --self-update
/tmp/t_srv/k4-kindler --version | grep -q '1.1.0'
grep -q '^status=committed$' /tmp/t_srv/k4-kindler.state
[ "$(sha256sum /tmp/t_srv/k4-kindler.bak | awk '{{print $1}}')" = "$ORIG_SHA" ]
echo "PASS:host_server_self_update"

# 3. GitHub Releases SHA256SUMS + 302 redirect (with K4_DEVICE_TOKEN set to verify zero leakage)
mkdir -p /tmp/t_gh_sums
cp /release/k4-kindler /tmp/t_gh_sums/k4-kindler
chmod 0755 /tmp/t_gh_sums/k4-kindler
K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/sha256sums K4_GITHUB_API_URL="$GITHUB_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_gh_sums/k4-kindler --self-update
/tmp/t_gh_sums/k4-kindler --version | grep -q '1.1.0'
grep -q '^status=committed$' /tmp/t_gh_sums/k4-kindler.state
echo "PASS:host_github_sha256sums"

# 4. GitHub Releases digest + 302 redirect
mkdir -p /tmp/t_gh_digest
cp /release/k4-kindler /tmp/t_gh_digest/k4-kindler
chmod 0755 /tmp/t_gh_digest/k4-kindler
K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/digest K4_GITHUB_API_URL="$GITHUB_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_gh_digest/k4-kindler --self-update
/tmp/t_gh_digest/k4-kindler --version | grep -q '1.1.0'
grep -q '^status=committed$' /tmp/t_gh_digest/k4-kindler.state
echo "PASS:host_github_digest"

# 5. K4_UPDATE_SOURCE=auto fallback from server 404 to GitHub
mkdir -p /tmp/t_auto_fb
cp /release/k4-kindler /tmp/t_auto_fb/k4-kindler
chmod 0755 /tmp/t_auto_fb/k4-kindler
K4_UPDATE_SOURCE=auto K4_ENDPOINT="$FAULT_URL" K4_GITHUB_REPO=k4test/digest K4_GITHUB_API_URL="$GITHUB_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_auto_fb/k4-kindler --self-update
/tmp/t_auto_fb/k4-kindler --version | grep -q '1.1.0'
grep -q '^status=committed$' /tmp/t_auto_fb/k4-kindler.state
echo "PASS:host_auto_fallback"

# 6. GitHub up-to-date no-op (1.0.0 and 0.9.0 leave inode/mtime/SHA-256 untouched)
for repo in k4test/v100 k4test/v090; do
    d="/tmp/t_ut_${{repo##*/}}"
    mkdir -p "$d"
    cp /release/k4-kindler "$d/k4-kindler"
    chmod 0755 "$d/k4-kindler"
    BEFORE=$(stat -c '%i:%Y' "$d/k4-kindler")
    BEFORE_SHA=$(sha256sum "$d/k4-kindler" | awk '{{print $1}}')
    K4_UPDATE_SOURCE=github K4_GITHUB_REPO="$repo" K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 "$d/k4-kindler" --check-update | grep -q '^up-to-date '
    K4_UPDATE_SOURCE=github K4_GITHUB_REPO="$repo" K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 "$d/k4-kindler" --self-update
    [ "$(stat -c '%i:%Y' "$d/k4-kindler")" = "$BEFORE" ]
    [ "$(sha256sum "$d/k4-kindler" | awk '{{print $1}}')" = "$BEFORE_SHA" ]
done
echo "PASS:host_github_uptodate"

# 7. Daemon automatic mode with K4_UPDATE_AUTO_REEXEC=1 (auto-updates and execvs 1.1.0)
mkdir -p /tmp/t_daemon
cp /release/k4-kindler /tmp/t_daemon/k4-kindler
chmod 0755 /tmp/t_daemon/k4-kindler
cp /demo.bundle /tmp/t_daemon/cache.bundle
K4_HEADLESS=1 K4_AUTO_UPDATE=1 K4_UPDATE_ON_STARTUP=1 K4_UPDATE_INTERVAL_SECONDS=60 K4_UPDATE_AUTO_REEXEC=1 K4_UPDATE_SOURCE=server K4_ENDPOINT="$SERVER_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_daemon/k4-kindler /tmp/t_daemon/cache.bundle >/tmp/t_daemon/daemon.log 2>&1 &
DPID=$!
READY=0
for _i in $(seq 1 60); do
    if [ -f /tmp/t_daemon/k4-kindler.state ] && grep -q '^status=committed$' /tmp/t_daemon/k4-kindler.state && /tmp/t_daemon/k4-kindler --version | grep -q '1.1.0' && grep -q 'fixture-v2-running 1.1.0' /tmp/t_daemon/daemon.log; then
        READY=1
        break
    fi
    sleep 0.25
done
kill -TERM "$DPID" 2>/dev/null || true
wait "$DPID" 2>/dev/null || true
[ "$READY" -eq 1 ]
echo "PASS:host_daemon_auto_reexec"

# 8. Daemon automatic mode with K4_UPDATE_AUTO_REEXEC=0 (stays on old process, status=committed, no dangling pending)
mkdir -p /tmp/t_noreexec
cp /release/k4-kindler /tmp/t_noreexec/k4-kindler
chmod 0755 /tmp/t_noreexec/k4-kindler
cp /demo.bundle /tmp/t_noreexec/cache.bundle
K4_HEADLESS=1 K4_AUTO_UPDATE=1 K4_UPDATE_ON_STARTUP=1 K4_UPDATE_INTERVAL_SECONDS=60 K4_UPDATE_AUTO_REEXEC=0 K4_UPDATE_SOURCE=server K4_ENDPOINT="$SERVER_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 /tmp/t_noreexec/k4-kindler /tmp/t_noreexec/cache.bundle >/tmp/t_noreexec/daemon.log 2>&1 &
NPID=$!
READY=0
for _i in $(seq 1 60); do
    if [ -f /tmp/t_noreexec/k4-kindler.state ] && grep -q '^status=committed$' /tmp/t_noreexec/k4-kindler.state && /tmp/t_noreexec/k4-kindler --version | grep -q '1.1.0'; then
        READY=1
        break
    fi
    sleep 0.25
done
kill -0 "$NPID"
kill -TERM "$NPID" 2>/dev/null || true
wait "$NPID" 2>/dev/null || true
[ "$READY" -eq 1 ]
! grep -q '^status=pending$' /tmp/t_noreexec/k4-kindler.state
echo "PASS:host_daemon_no_reexec"

# 9. Failure cases preserving 1.0.0
for repo in err500 badjson badsha nochecksum badelf badselftest; do
    d="/tmp/t_fail_$repo"
    mkdir -p "$d"
    cp /release/k4-kindler "$d/k4-kindler"
    chmod 0755 "$d/k4-kindler"
    if K4_UPDATE_SOURCE=github K4_GITHUB_REPO="k4test/$repo" K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 "$d/k4-kindler" --self-update >/dev/null 2>&1; then
        echo "Expected failure for $repo" >&2
        exit 1
    fi
    [ "$(sha256sum "$d/k4-kindler" | awk '{{print $1}}')" = "$ORIG_SHA" ]
    "$d/k4-kindler" --version | grep -q '1.0.0'
    [ ! -e "$d/k4-kindler.tmp" ]
done
echo "PASS:host_failure_matrix"

# 10. Unreachable endpoint preserves 1.0.0
mkdir -p /tmp/t_fail_unreach
cp /release/k4-kindler /tmp/t_fail_unreach/k4-kindler
chmod 0755 /tmp/t_fail_unreach/k4-kindler
if K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/digest K4_GITHUB_API_URL="$UNUSED_URL" K4_TEST_HTTP=1 /tmp/t_fail_unreach/k4-kindler --self-update >/dev/null 2>&1; then
    echo "Expected failure for unreachable endpoint" >&2
    exit 1
fi
[ "$(sha256sum /tmp/t_fail_unreach/k4-kindler | awk '{{print $1}}')" = "$ORIG_SHA" ]
echo "PASS:host_unreachable_rejected"

# 11. k4-fixture-crash fails --verify-startup and rolls back .bak -> <bin> (1.0.0 preserved, status=rolled_back)
mkdir -p /tmp/t_crash
cp /release/k4-kindler /tmp/t_crash/k4-kindler
chmod 0755 /tmp/t_crash/k4-kindler
if K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/crash K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 /tmp/t_crash/k4-kindler --self-update >/dev/null 2>&1; then
    echo "Expected --self-update rollback failure for crash fixture" >&2
    exit 1
fi
[ "$(sha256sum /tmp/t_crash/k4-kindler | awk '{{print $1}}')" = "$ORIG_SHA" ]
/tmp/t_crash/k4-kindler --version | grep -q '1.0.0'
grep -q '^status=rolled_back$' /tmp/t_crash/k4-kindler.state
echo "PASS:host_verify_startup_rollback"

# 12. run-k4.sh rollback guard on status=pending + crashing binary
mkdir -p /tmp/t_runk4/bin /tmp/t_runk4/cache /tmp/t_runk4/logs
cp /release/k4-fixture-crash /tmp/t_runk4/bin/k4-kindler
cp /release/k4-kindler /tmp/t_runk4/bin/k4-kindler.bak
chmod 0755 /tmp/t_runk4/bin/k4-kindler /tmp/t_runk4/bin/k4-kindler.bak
cp /demo.bundle /tmp/t_runk4/cache/current.bundle
printf 'status=pending\ntarget_version=1.1.0\nprevious_version=1.0.0\nattempts=0\nupdated_at=0\nlast_error=none\n' > /tmp/t_runk4/bin/k4-kindler.state
K4_DIR=/tmp/t_runk4 K4_STOP_CVM=0 K4_HEADLESS=1 sh /run-k4.sh >/tmp/t_runk4/wrapper.out 2>&1 &
WPID=$!
RESTORED=0
for _i in $(seq 1 40); do
    if grep -q '^status=rolled_back$' /tmp/t_runk4/bin/k4-kindler.state && [ "$(sha256sum /tmp/t_runk4/bin/k4-kindler | awk '{{print $1}}')" = "$ORIG_SHA" ]; then
        RESTORED=1
        break
    fi
    sleep 0.25
done
kill -TERM "$WPID" 2>/dev/null || true
wait "$WPID" 2>/dev/null || true
[ "$RESTORED" -eq 1 ]
/tmp/t_runk4/bin/k4-kindler --version | grep -q '1.0.0'
grep -q 'Rollback guard applied' /tmp/t_runk4/logs/kindler.log
grep -q 'k4 wrapper exited cleanly' /tmp/t_runk4/logs/kindler.log
echo "PASS:host_runk4_rollback_guard"
"""


def arm_e2e_script(server_port, github_port, token, arm_arch):
    return f"""#!/bin/sh
set -eu
compiler=$(find /opt/koxtoolchain -type f -name '*-g++' | head -n 1)
sysroot=$("$compiler" -print-sysroot)
SERVER_URL="http://127.0.0.1:{server_port}"
GITHUB_URL="http://127.0.0.1:{github_port}"
TOKEN="{token}"
ARM_ARCH="{arm_arch}"
ARM_ORIG_SHA=$(sha256sum /arm/k4-kindler | awk '{{print $1}}')

# 1. ARM unit tests
qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-tests
echo "PASS:arm_k4_tests"

# 2. ARM --version and --self-test
qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --version | grep -q "1.0.0 ($ARM_ARCH)"
qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --self-test
echo "PASS:arm_version_selftest"

# 3. ARM --check-update against live Windows server/
K4_UPDATE_SOURCE=server K4_ENDPOINT="$SERVER_URL" K4_DEVICE_TOKEN="$TOKEN" K4_TEST_HTTP=1 qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --check-update | grep -q '^update-available 1.1.0 '
echo "PASS:arm_check_update_server"

# 4. ARM --check-update against live GitHub Releases fixture (SHA256SUMS, digest, up-to-date)
K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/sha256sums K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --check-update | grep -q '^update-available 1.1.0 '
K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/digest K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --check-update | grep -q '^update-available 1.1.0 '
K4_UPDATE_SOURCE=github K4_GITHUB_REPO=k4test/v100 K4_GITHUB_API_URL="$GITHUB_URL" K4_TEST_HTTP=1 qemu-arm -cpu cortex-a8 -L "$sysroot" /arm/k4-kindler --check-update | grep -q '^up-to-date 1.0.0'
echo "PASS:arm_check_update_github"

# 5. ARM --verify-startup commit (pending -> committed)
mkdir -p /tmp/arm_commit
cp /arm/k4-fixture-v2 /tmp/arm_commit/k4-kindler
chmod 0755 /tmp/arm_commit/k4-kindler
printf 'status=pending\ntarget_version=1.1.0\nprevious_version=1.0.0\nattempts=0\nupdated_at=0\nlast_error=none\n' > /tmp/arm_commit/k4-kindler.state
qemu-arm -cpu cortex-a8 -L "$sysroot" /tmp/arm_commit/k4-kindler --verify-startup /demo.bundle
grep -q '^status=committed$' /tmp/arm_commit/k4-kindler.state
echo "PASS:arm_verify_startup_commit"

# 6. ARM --verify-startup crash fixture failure + crash-before-commit rollback (attempts >= 1 -> rolled_back + .bak restored)
mkdir -p /tmp/arm_crash
cp /arm/k4-fixture-crash /tmp/arm_crash/k4-kindler
chmod 0755 /tmp/arm_crash/k4-kindler
printf 'status=pending\ntarget_version=1.1.0\nprevious_version=1.0.0\nattempts=0\nupdated_at=0\nlast_error=none\n' > /tmp/arm_crash/k4-kindler.state
if qemu-arm -cpu cortex-a8 -L "$sysroot" /tmp/arm_crash/k4-kindler --verify-startup /demo.bundle >/dev/null 2>&1; then
    echo "Expected ARM k4-fixture-crash --verify-startup to fail" >&2
    exit 1
fi

mkdir -p /tmp/arm_rb
cp /arm/k4-fixture-v2 /tmp/arm_rb/k4-kindler.bak
ARM_BAK_SHA=$(sha256sum /tmp/arm_rb/k4-kindler.bak | awk '{{print $1}}')
cp /arm/k4-kindler /tmp/arm_rb/k4-kindler
chmod 0755 /tmp/arm_rb/k4-kindler /tmp/arm_rb/k4-kindler.bak
printf 'status=pending\ntarget_version=1.1.0\nprevious_version=1.0.0\nattempts=1\nupdated_at=0\nlast_error=none\n' > /tmp/arm_rb/k4-kindler.state
K4_HEADLESS=1 K4_TEST_INJECT_KEYS=exit timeout 15 qemu-arm -cpu cortex-a8 -L "$sysroot" /tmp/arm_rb/k4-kindler /demo.bundle >/tmp/arm_rb/rb.log 2>&1 || true
[ "$(sha256sum /tmp/arm_rb/k4-kindler | awk '{{print $1}}')" = "$ARM_BAK_SHA" ]
grep -q '^status=rolled_back$' /tmp/arm_rb/k4-kindler.state
echo "PASS:arm_crash_before_commit_rollback"
"""


def parse_passes(stdout):
    return [line.split("PASS:", 1)[1].strip() for line in stdout.splitlines() if line.startswith("PASS:")]


def redact(text, token):
    return text.replace(token, "[redacted]") if token else text


def run_suite(timeout):
    (ROOT / "tmp").mkdir(parents=True, exist_ok=True)
    demo_bundle = ROOT / "server" / "demo.bundle"
    run_k4_sh = ROOT / "wrapper-kindlet" / "kual" / "k4" / "run-k4.sh"
    if not demo_bundle.exists():
        raise FileNotFoundError(f"Missing demo bundle: {demo_bundle}")
    if not run_k4_sh.exists():
        raise FileNotFoundError(f"Missing wrapper script: {run_k4_sh}")

    host_arch = detect_host_arch()
    arm_arch = detect_arm_arch()
    names = ("k4-kindler", "k4-fixture-v2", "k4-fixture-crash", "k4-fixture-bad-selftest")

    with tempfile.TemporaryDirectory(prefix="auto-update-", dir=ROOT / "tmp") as temporary:
        temp_dir = Path(temporary)
        host_bins = extract_image_artifacts("k4-client-host:local", "/release", names, temp_dir / "host-bins")
        arm_bins = extract_image_artifacts("k4-client-arm:local", "/arm", names, temp_dir / "arm-bins")

        run_k4_lf = temp_dir / "run-k4.sh"
        run_k4_lf.write_bytes(run_k4_sh.read_bytes().replace(b"\r\n", b"\n"))

        server_port = free_port()
        github_port = free_port()
        fault_port = free_port()
        unused_port = free_port()

        github_state = MockGitHubState(github_port, host_arch, arm_arch, host_bins, arm_bins)
        github_server = ThreadingHTTPServer(("127.0.0.1", github_port), make_github_handler(github_state))
        fault_server = ThreadingHTTPServer(("127.0.0.1", fault_port), make_fault_server_handler())
        github_thread = threading.Thread(target=github_server.serve_forever, daemon=True)
        fault_thread = threading.Thread(target=fault_server.serve_forever, daemon=True)
        github_thread.start()
        fault_thread.start()

        database = temp_dir / "auto-update.sqlite"
        env = prepare_server_env(database, server_port)
        token = initialize_server(env)
        publish_release(env, host_arch, "0.9.0", temp_dir / "host-bins" / "k4-kindler", "Initial 0.9.0")
        publish_release(env, arm_arch, "0.9.0", temp_dir / "arm-bins" / "k4-kindler", "Initial 0.9.0")

        node_server = subprocess.Popen(NODE + ["src/index.ts"], cwd=SERVER, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        tunnel = None
        try:
            wait_server_ready(server_port, node_server)
            tunnel = subprocess.Popen(
                [
                    "ssh", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
                    "-N",
                    "-R", f"{server_port}:127.0.0.1:{server_port}",
                    "-R", f"{github_port}:127.0.0.1:{github_port}",
                    "-R", f"{fault_port}:127.0.0.1:{fault_port}",
                    SSH_REMOTE,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
            wait_remote_ports((server_port, github_port, fault_port), tunnel)

            # Up-to-date server check with 0.9.0 (older than 1.0.0)
            rc, out, err = run_container_script(
                "k4-client-host:local",
                host_uptodate_server_script(server_port, token),
                [],
                timeout=timeout,
            )
            if rc != 0 or "HOST_UPTODATE_SERVER_OK" not in out:
                raise RuntimeError(f"Host up-to-date (0.9.0) check failed: {redact(out + err, token)}")

            # Up-to-date server check with 1.0.0 (equal to 1.0.0)
            publish_release(env, host_arch, "1.0.0", temp_dir / "host-bins" / "k4-kindler", "Current 1.0.0")
            publish_release(env, arm_arch, "1.0.0", temp_dir / "arm-bins" / "k4-kindler", "Current 1.0.0")
            rc, out, err = run_container_script(
                "k4-client-host:local",
                host_uptodate_server_script(server_port, token),
                [],
                timeout=timeout,
            )
            if rc != 0 or "HOST_UPTODATE_SERVER_OK" not in out:
                raise RuntimeError(f"Host up-to-date (1.0.0) check failed: {redact(out + err, token)}")

            # Publish 1.1.0 releases for both host and ARM
            publish_release(env, host_arch, "1.1.0", temp_dir / "host-bins" / "k4-fixture-v2", "Release 1.1.0")
            publish_release(env, arm_arch, "1.1.0", temp_dir / "arm-bins" / "k4-fixture-v2", "Release 1.1.0")

            # Run full Host-ELF E2E suite
            host_rc, host_out, host_err = run_container_script(
                "k4-client-host:local",
                host_full_e2e_script(server_port, github_port, fault_port, unused_port, token, host_arch),
                [(demo_bundle, "/demo.bundle"), (run_k4_lf, "/run-k4.sh")],
                timeout=timeout,
            )
            if host_rc != 0:
                raise RuntimeError(f"Host E2E suite failed (rc={host_rc}): {redact(host_out + host_err, token)}")

            # Run ARM-ELF qemu-arm E2E suite
            arm_rc, arm_out, arm_err = run_container_script(
                "k4-client-arm:local",
                arm_e2e_script(server_port, github_port, token, arm_arch),
                [(demo_bundle, "/demo.bundle")],
                timeout=timeout,
            )
            if arm_rc != 0:
                raise RuntimeError(f"ARM E2E suite failed (rc={arm_rc}): {redact(arm_out + arm_err, token)}")

            with github_state.lock:
                auth_leaks = list(github_state.auth_leaks)
                ua_ok = all(ua.startswith("k4-kindler/") for ua in github_state.seen_user_agents) and bool(github_state.seen_user_agents)
                accept_ok = all("application/vnd.github+json" in ac for ac in github_state.seen_accepts) and bool(github_state.seen_accepts)
                redirect_hit = any(p.startswith("/cdn/") for p in github_state.requests)

            if auth_leaks:
                raise RuntimeError(f"Authorization header leaked to GitHub mock on paths: {auth_leaks}")
            if not ua_ok or not accept_ok or not redirect_hit:
                raise RuntimeError(f"GitHub protocol invariants failed (ua_ok={ua_ok}, accept_ok={accept_ok}, redirect_hit={redirect_hit})")

            return {
                "status": "passed",
                "hostArch": host_arch,
                "armArch": arm_arch,
                "hostUpToDateChecks": ["0.9.0", "1.0.0"],
                "hostChecks": parse_passes(host_out),
                "armChecks": parse_passes(arm_out),
                "githubSecurity": {
                    "authorizationLeaks": len(auth_leaks),
                    "userAgentVerified": ua_ok,
                    "acceptHeaderVerified": accept_ok,
                    "redirectVerified": redirect_hit,
                },
            }
        finally:
            if tunnel is not None and tunnel.poll() is None:
                tunnel.terminate()
                tunnel.wait(timeout=10)
            if node_server.poll() is None:
                node_server.terminate()
                node_server.wait(timeout=10)
            github_server.shutdown()
            github_server.server_close()
            fault_server.shutdown()
            fault_server.server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timeout", type=int, default=180, help="Timeout in seconds per container test suite.")
    args = parser.parse_args()

    directory = ROOT / "outputs" / "auto-update"
    directory.mkdir(parents=True, exist_ok=True)
    output = directory / (datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S") + ".json")
    report = {"status": "failed"}
    try:
        report = run_suite(args.timeout)
    except Exception as error:
        report["error"] = str(error)
        sys.stderr.write(f"Verify-AutoUpdate failed: {error}\n")
    finally:
        output.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(output)

    if report.get("status") != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
