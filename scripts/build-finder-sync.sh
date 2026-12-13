#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="${ROOT_DIR}/finder-sync"
OUT_DIR="${ROOT_DIR}/src-tauri/target/finder-sync"
APPEX_NAME="MXploreFinderSync.appex"
APPEX_DIR="${OUT_DIR}/${APPEX_NAME}"
SWIFT_SRC="${SRC_DIR}/MXploreFinderSync.swift"
INFO_PLIST="${SRC_DIR}/Info.plist"
ENTITLEMENTS="${SRC_DIR}/MXploreFinderSync.entitlements"

TARGET_APP=""
ARCH="$(uname -m)"
SIGN_IDENTITY="${CODESIGN_IDENTITY:--}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --embed)
      TARGET_APP="${2:-}"
      shift 2
      ;;
    --arch)
      ARCH="${2:-$ARCH}"
      shift 2
      ;;
    --sign)
      SIGN_IDENTITY="${2:-$SIGN_IDENTITY}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Usage: $0 [--embed /path/to/MXplore.app] [--arch arm64|x86_64] [--sign <identity|->]" >&2
      exit 1
      ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Finder Sync Extension can only be built on macOS." >&2
  exit 1
fi

SDK_PATH="$(xcrun --show-sdk-path)"
MACOS_BIN_DIR="${APPEX_DIR}/Contents/MacOS"
MODULE_CACHE_DIR="${OUT_DIR}/module-cache"

echo "==> Building ${APPEX_NAME} (${ARCH})..."
rm -rf "${APPEX_DIR}"
mkdir -p "${MACOS_BIN_DIR}" "${MODULE_CACHE_DIR}"

swiftc \
  -parse-as-library \
  -O \
  -module-name MXploreFinderSync \
  -module-cache-path "${MODULE_CACHE_DIR}" \
  -target "${ARCH}-apple-macos12.0" \
  -sdk "${SDK_PATH}" \
  -framework Cocoa \
  -framework FinderSync \
  -framework Foundation \
  -Xlinker -e -Xlinker _NSExtensionMain \
  -Xlinker -rpath -Xlinker @executable_path/../../../../Frameworks \
  -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
  "${SWIFT_SRC}" \
  -o "${MACOS_BIN_DIR}/MXploreFinderSync"

cp "${INFO_PLIST}" "${APPEX_DIR}/Contents/Info.plist"

sign_appex() {
  local target_appex="$1"
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    codesign --force --sign - --entitlements "${ENTITLEMENTS}" "${target_appex}"
  else
    codesign --force --sign "${SIGN_IDENTITY}" --options runtime --timestamp --entitlements "${ENTITLEMENTS}" "${target_appex}"
  fi
  codesign --verify --strict "${target_appex}"
}

echo "==> Signing ${APPEX_NAME} with sandbox entitlements (identity: ${SIGN_IDENTITY})..."
sign_appex "${APPEX_DIR}"
echo "==> Built: ${APPEX_DIR}"

if [[ -n "${TARGET_APP}" ]]; then
  if [[ ! -d "${TARGET_APP}" ]]; then
    echo "Target app bundle does not exist: ${TARGET_APP}" >&2
    exit 1
  fi

  PLUGINS_DIR="${TARGET_APP}/Contents/PlugIns"
  EMBEDDED_APPEX="${PLUGINS_DIR}/${APPEX_NAME}"

  echo "==> Embedding ${APPEX_NAME} into ${PLUGINS_DIR}..."
  mkdir -p "${PLUGINS_DIR}"
  rm -rf "${EMBEDDED_APPEX}"
  cp -R "${APPEX_DIR}" "${EMBEDDED_APPEX}"

  # Sign embedded .appex with its sandbox entitlements first, then sign enclosing .app WITHOUT --deep
  # so the extension retains com.apple.security.app-sandbox while MXplore.app keeps full filesystem access.
  sign_appex "${EMBEDDED_APPEX}"

  echo "==> Re-signing enclosing app bundle ${TARGET_APP}..."
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    codesign --force --sign - "${TARGET_APP}"
  else
    codesign --force --sign "${SIGN_IDENTITY}" --options runtime --timestamp "${TARGET_APP}"
  fi
  codesign --verify --strict "${TARGET_APP}"

  echo "==> Embedded and verified: ${EMBEDDED_APPEX}"
fi
