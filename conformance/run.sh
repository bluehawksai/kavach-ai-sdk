#!/usr/bin/env bash
# Runs every SDK's conformance suite. Go, Java and .NET run in Docker
# (golang:1.23, maven:3.9-eclipse-temurin-17, mcr.microsoft.com/dotnet/sdk:8.0).
# Usage: sdks/conformance/run.sh [typescript python go rust java dotnet]
set -euo pipefail
cd "$(dirname "$0")/.."
SDKS=$(pwd)
PORT=${KAVACH_MOCK_PORT:-4313}
node conformance/mock-server.mjs $PORT >/dev/null & MOCK=$!
trap 'kill $MOCK' EXIT
sleep 0.5
export KAVACH_MOCK_URL=http://127.0.0.1:$PORT
dock() { docker run --rm --network host -e KAVACH_MOCK_URL -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$SDKS:/sdks" -w "/sdks/$1" "$2" sh -c "$3"; }
for lang in "${@:-typescript python go rust java dotnet}"; do
  for l in $lang; do
    echo "== $l"
    case $l in
      typescript) (cd typescript && npm test --silent) ;;
      python) (cd python && .venv/bin/pytest -q) ;;
      go) dock go golang:1.23 "GOCACHE=/tmp/gocache GOFLAGS=-mod=mod go vet ./... && go test -count=1 ./..." ;;
      rust) (cd rust && CARGO_TARGET_DIR=$PWD/target cargo test -q -j 2) ;;
      java) dock java maven:3.9-eclipse-temurin-17 "mvn -q -B -Dmaven.repo.local=/sdks/java/.m2 test" ;;
      # dotnet's first-run mutex fails for a non-root uid, so run as root and hand the build output back.
      dotnet) docker run --rm --network host -e KAVACH_MOCK_URL -v "$SDKS:/sdks" -w /sdks/dotnet mcr.microsoft.com/dotnet/sdk:8.0 sh -c "DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 dotnet test tests/KavachAI.Sdk.Tests -v q --nologo; s=\$?; chown -R $(id -u):$(id -g) /sdks/dotnet; exit \$s" ;;
    esac
  done
done
