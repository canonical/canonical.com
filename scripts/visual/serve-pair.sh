#!/usr/bin/env bash
#
# Prepares and starts the base and PR servers for the visual regression
# comparison: installs Python and Node dependencies, builds both checkouts,
# starts both servers and waits until they answer.
#
# Two servers means a PR that changes requirements.txt or package.json is
# compared correctly: each side gets the dependencies its own lockfile
# describes. When the lockfiles are unchanged the install is shared.
#
# Expected environment:
#   BASE_DIR    Base checkout (a git worktree next to the PR checkout)
#   PR_DIR      PR checkout
#   LOG_DIR     Directory for logs and virtualenvs ($RUNNER_TEMP)
#   BASE_PORT   (default 8002)
#   PR_PORT     (default 8003)
#   PYTHON      (default python3)
#
# See .github/VISUAL-REGRESSION.md.

set -euo pipefail

BASE_DIR="${BASE_DIR:?BASE_DIR is required}"
PR_DIR="${PR_DIR:?PR_DIR is required}"
LOG_DIR="${LOG_DIR:?LOG_DIR is required}"
BASE_PORT="${BASE_PORT:-8002}"
PR_PORT="${PR_PORT:-8003}"
PYTHON="${PYTHON:-python3}"

# Placeholder configuration, matching .github/workflows/pr.yaml. No real
# service credentials are needed to render the pages this job captures.
export FLASK_DEBUG=false
export DEVEL=false
export SECRET_KEY=insecure_test_key
export HARVEST_V3_CLIENT_ID="${HARVEST_V3_CLIENT_ID:-local_development_fake_client_id}"
export HARVEST_V3_CLIENT_SECRET="${HARVEST_V3_CLIENT_SECRET:-local_development_fake_client_secret}"
export APPLICATION_CRYPTO_SECRET_KEY="${APPLICATION_CRYPTO_SECRET_KEY:-insecure_test_key}"
export SERVICE_ACCOUNT_EMAIL="${SERVICE_ACCOUNT_EMAIL:-test_email@email.com}"
export SERVICE_ACCOUNT_PRIVATE_KEY="${SERVICE_ACCOUNT_PRIVATE_KEY:-test_private_key}"
export RECAPTCHA_ENABLED=false

log() {
  printf '%s\n' "$*"
}

base_python_path=""
pr_python_path=""
if cmp -s "${BASE_DIR}/requirements.txt" "${PR_DIR}/requirements.txt"; then
  log "requirements.txt is unchanged; installing Python dependencies once"
  "${PYTHON}" -m pip install --disable-pip-version-check --quiet -r "${PR_DIR}/requirements.txt"
else
  log "requirements.txt differs; installing Python dependencies per checkout"
  "${PYTHON}" -m venv "${LOG_DIR}/venv-base"
  "${PYTHON}" -m venv "${LOG_DIR}/venv-pr"
  "${LOG_DIR}/venv-base/bin/pip" install --disable-pip-version-check --quiet -r "${BASE_DIR}/requirements.txt"
  "${LOG_DIR}/venv-pr/bin/pip" install --disable-pip-version-check --quiet -r "${PR_DIR}/requirements.txt"
  base_python_path="${LOG_DIR}/venv-base/bin"
  pr_python_path="${LOG_DIR}/venv-pr/bin"
fi

if cmp -s "${BASE_DIR}/package.json" "${PR_DIR}/package.json" \
  && cmp -s "${BASE_DIR}/yarn.lock" "${PR_DIR}/yarn.lock"; then
  log "package.json and yarn.lock are unchanged; installing Node dependencies once"
  (cd "${PR_DIR}" && yarn install --frozen-lockfile --ignore-scripts)
  if [ ! -e "${BASE_DIR}/node_modules" ]; then
    ln -s "${PR_DIR}/node_modules" "${BASE_DIR}/node_modules"
  fi
else
  log "Node dependencies differ; installing both checkouts"
  (cd "${BASE_DIR}" && yarn install --ignore-scripts)
  (cd "${PR_DIR}" && yarn install --ignore-scripts)
fi

log "Building both checkouts"
base_build_status=0
pr_build_status=0
(cd "${BASE_DIR}" && yarn build > "${LOG_DIR}/build-base.log" 2>&1) || base_build_status=$?
(cd "${PR_DIR}" && yarn build > "${LOG_DIR}/build-pr.log" 2>&1) || pr_build_status=$?
if [ "${base_build_status}" != "0" ] || [ "${pr_build_status}" != "0" ]; then
  log "Build failed (base=${base_build_status}, pr=${pr_build_status}); last log lines:"
  tail -n 30 "${LOG_DIR}/build-base.log" 2>/dev/null || true
  tail -n 30 "${LOG_DIR}/build-pr.log" 2>/dev/null || true
  exit 1
fi

log "Starting the base server on :${BASE_PORT} and the PR server on :${PR_PORT}"
(
  cd "${BASE_DIR}"
  if [ -n "${base_python_path}" ]; then
    PATH="${base_python_path}:${PATH}" ./entrypoint "0.0.0.0:${BASE_PORT}" > "${LOG_DIR}/server-base.log" 2>&1
  else
    ./entrypoint "0.0.0.0:${BASE_PORT}" > "${LOG_DIR}/server-base.log" 2>&1
  fi
) &
(
  cd "${PR_DIR}"
  if [ -n "${pr_python_path}" ]; then
    PATH="${pr_python_path}:${PATH}" ./entrypoint "0.0.0.0:${PR_PORT}" > "${LOG_DIR}/server-pr.log" 2>&1
  else
    ./entrypoint "0.0.0.0:${PR_PORT}" > "${LOG_DIR}/server-pr.log" 2>&1
  fi
) &

wait_for() {
  local url="$1"
  local attempts=30
  local i=0
  while [ "${i}" -lt "${attempts}" ]; do
    if curl --fail --silent --output /dev/null "${url}"; then
      return 0
    fi
    i=$((i + 1))
    sleep 2
  done
  return 1
}

if ! wait_for "http://localhost:${BASE_PORT}/_status/check"; then
  log "The base server did not start. Server log:"
  tail -n 40 "${LOG_DIR}/server-base.log" 2>/dev/null || true
  exit 1
fi
if ! wait_for "http://localhost:${PR_PORT}/_status/check"; then
  log "The PR server did not start. Server log:"
  tail -n 40 "${LOG_DIR}/server-pr.log" 2>/dev/null || true
  exit 1
fi

# Give the servers a moment after they first answer, mirroring the Percy
# action's workaround for asset-load races.
sleep 3
log "Both servers are up"
