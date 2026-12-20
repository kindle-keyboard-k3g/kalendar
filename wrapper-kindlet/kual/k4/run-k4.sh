#!/bin/sh
# @file run-k4.sh
# @purpose Minimal rollback-guard launcher for k4-kindler (runtime env/dirs/framework live in C++).
# @author Kalendar contributors
# @date 2026-12-20
# @version 2.0.0

K4_DIR="${K4_DIR:-/mnt/us/k4}"
BIN="${K4_DIR}/bin/k4-kindler"
BUNDLE="${K4_DIR}/cache/current.bundle"
STATE_FILE="${BIN}.state"
BAK_FILE="${BIN}.bak"

[ "${K4_E2E:-0}" = "1" ] && BUNDLE="${K4_DIR}/cache/demo.bundle"

trap '' HUP
"${BIN}" "${BUNDLE}" </dev/null
RC=$?

if [ "${RC}" -ne 0 ] && [ -f "${STATE_FILE}" ] && grep -q '^status=pending$' "${STATE_FILE}" 2>/dev/null && [ -x "${BAK_FILE}" ]; then
    if mv -f "${BAK_FILE}" "${BIN}"; then
        chmod 0755 "${BIN}" 2>/dev/null || true
        printf 'status=rolled_back\n' > "${STATE_FILE}"
        exec "${BIN}" "${BUNDLE}" </dev/null
    fi
fi
exit "${RC}"
