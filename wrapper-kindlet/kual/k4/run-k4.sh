#!/bin/sh
# @file run-k4.sh
# @purpose Launch native k4-kindler cleanly from Kindlet or KUAL and restore Kindle UI on exit.
# @author k4 contributors
# @date 2026-12-19
# @version 1.0.0

K4_DIR="${K4_DIR:-/mnt/us/k4}"
BIN="${K4_DIR}/bin/k4-kindler"
BUNDLE="${K4_DIR}/cache/current.bundle"
LOG_DIR="${K4_DIR}/logs"
LOG_FILE="${LOG_DIR}/kindler.log"

mkdir -p "${LOG_DIR}" "${K4_DIR}/cache" "${K4_DIR}/bin"

if [ "${K4_E2E:-0}" = "1" ]; then
    BUNDLE="${K4_DIR}/cache/demo.bundle"
    LOG_FILE="${LOG_DIR}/e2e.log"
    unset K4_ENDPOINT K4_DEVICE_TOKEN K4_MANAGE_WIFI K4_GITHUB_REPO K4_GITHUB_API_URL
    export K4_AUTO_UPDATE=0
    export K4_UPDATE_SOURCE=off
elif [ -f "${K4_DIR}/env.sh" ]; then
    . "${K4_DIR}/env.sh"
fi

MODE="kindlet"
FRAMEWORK_STOPPED=0
CVM_STOPPED=0
CHILD_PID=""

for arg in "$@"; do
    case "$arg" in
        --framework-stop) MODE="framework-stop" ;;
        --kual) MODE="kual" ;;
        --kindlet) MODE="kindlet" ;;
    esac
done

log_msg() {
    echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null || echo 'k4')] $1" >> "${LOG_FILE}"
}

cleanup() {
    trap - EXIT INT TERM
    if [ -n "${CHILD_PID}" ] && kill -0 "${CHILD_PID}" 2>/dev/null; then
        log_msg "Stopping k4-kindler (pid=${CHILD_PID})"
        kill -TERM "${CHILD_PID}" 2>/dev/null || true
        WAIT_COUNT=0
        while [ "${WAIT_COUNT}" -lt 5 ] && kill -0 "${CHILD_PID}" 2>/dev/null; do
            sleep 1
            WAIT_COUNT=$((WAIT_COUNT + 1))
        done
        if kill -0 "${CHILD_PID}" 2>/dev/null; then
            kill -KILL "${CHILD_PID}" 2>/dev/null || true
        fi
        wait "${CHILD_PID}" 2>/dev/null || true
        CHILD_PID=""
    fi
    if [ -x /usr/bin/lipc-set-prop ]; then
        /usr/bin/lipc-set-prop com.lab126.powerd preventScreenSaver 0 >/dev/null 2>&1 || true
    fi
    if [ "${CVM_STOPPED}" -eq 1 ]; then
        log_msg "Resuming cvm"
        killall -CONT cvm >/dev/null 2>&1 || true
    fi
    if [ "${FRAMEWORK_STOPPED}" -eq 1 ] && [ -x /etc/init.d/framework ]; then
        log_msg "Starting framework"
        /etc/init.d/framework start >> "${LOG_FILE}" 2>&1 || true
    fi
    if [ -w /proc/keypad ]; then
        echo "send 139" > /proc/keypad 2>/dev/null || true
        if [ "${MODE}" = "kindlet" ]; then
            # The native client consumes Home while CVM is paused. Forward it once CVM has resumed.
            (sleep 1; echo "send 102" > /proc/keypad 2>/dev/null || true) </dev/null >/dev/null 2>&1 &
        fi
    fi
    log_msg "k4 wrapper exited cleanly"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [ ! -x "${BIN}" ]; then
    log_msg "Missing native binary: ${BIN}"
    exit 1
fi

if [ ! -f "${BUNDLE}" ] && [ -z "${K4_ENDPOINT}" ]; then
    log_msg "Missing bundle (${BUNDLE}) and K4_ENDPOINT is unset"
    exit 1
fi

if [ -w /proc/keypad ]; then
    echo "unlock" > /proc/keypad 2>/dev/null || true
fi
if [ -w /proc/fiveway ]; then
    echo "unlock" > /proc/fiveway 2>/dev/null || true
fi

if [ "${MODE}" = "framework-stop" ] && [ -x /etc/init.d/framework ]; then
    log_msg "Stopping framework"
    /etc/init.d/framework stop >> "${LOG_FILE}" 2>&1 || true
    FRAMEWORK_STOPPED=1
elif [ "${K4_STOP_CVM:-1}" = "1" ]; then
    log_msg "Pausing cvm"
    killall -STOP cvm >/dev/null 2>&1 || true
    CVM_STOPPED=1
fi

mark_rolled_back() {
    STATE_TMP="${STATE_FILE}.tmp.$$"
    if [ -f "${STATE_FILE}" ] && grep -q '^status=' "${STATE_FILE}" 2>/dev/null; then
        sed 's/^status=.*/status=rolled_back/' "${STATE_FILE}" > "${STATE_TMP}" 2>/dev/null || printf 'status=rolled_back\n' > "${STATE_TMP}"
    else
        printf 'status=rolled_back\n' > "${STATE_TMP}"
    fi
    mv -f "${STATE_TMP}" "${STATE_FILE}"
}

launch_native() {
    log_msg "Launching ${BIN} (mode=${MODE})"
    "${BIN}" "${BUNDLE}" </dev/null >> "${LOG_FILE}" 2>&1 &
    CHILD_PID=$!
    wait "${CHILD_PID}"
    RC=$?
    CHILD_PID=""
    log_msg "k4-kindler exited with code ${RC}"
    return "${RC}"
}

STATE_FILE="${BIN}.state"
BAK_FILE="${BIN}.bak"

launch_native
RC=$?
if [ "${RC}" -ne 0 ] && [ -f "${STATE_FILE}" ] && grep -q '^status=pending$' "${STATE_FILE}" 2>/dev/null && [ -x "${BAK_FILE}" ]; then
    log_msg "Pending update failed (exit=${RC}); restoring backup ${BAK_FILE} -> ${BIN}"
    if mv -f "${BAK_FILE}" "${BIN}"; then
        chmod 0755 "${BIN}" 2>/dev/null || true
        mark_rolled_back
        log_msg "Rollback guard applied (status=rolled_back); re-launching ${BIN}"
        launch_native
        RC=$?
    else
        log_msg "Rollback guard failed: unable to restore ${BAK_FILE}"
    fi
fi
exit "${RC}"
