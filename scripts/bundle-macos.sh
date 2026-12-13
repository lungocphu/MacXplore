#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_BUNDLE="${ROOT_DIR}/src-tauri/target/release/bundle/macos/MXplore.app"
INSTALL_TO_APPS=false
REGISTER_PLUGIN=false

for arg in "$@"; do
  case "$arg" in
    --install)
      INSTALL_TO_APPS=true
      ;;
    --register)
      REGISTER_PLUGIN=true
      ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--install] [--register]" >&2
      exit 1
      ;;
  esac
done

cd "${ROOT_DIR}"

echo "==> Building MXplore macOS .app bundle with Tauri..."
npm run tauri -- build --bundles app

if [[ ! -d "${APP_BUNDLE}" ]]; then
  echo "Expected Tauri macOS bundle not found at: ${APP_BUNDLE}" >&2
  exit 1
fi

echo "==> Compiling & embedding MXploreFinderSync.appex..."
bash "${ROOT_DIR}/scripts/build-finder-sync.sh" --embed "${APP_BUNDLE}"

FINAL_APP="${APP_BUNDLE}"
if [[ "${INSTALL_TO_APPS}" == "true" ]]; then
  echo "==> Installing MXplore.app into /Applications (moving to avoid duplicate LaunchServices entries)..."
  rm -rf "/Applications/MXplore.app"
  mv "${APP_BUNDLE}" "/Applications/MXplore.app"
  FINAL_APP="/Applications/MXplore.app"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "${APP_BUNDLE}" 2>/dev/null || true
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "${FINAL_APP}" 2>/dev/null || true
fi

APPEX_PATH="${FINAL_APP}/Contents/PlugIns/MXploreFinderSync.appex"

if [[ "${REGISTER_PLUGIN}" == "true" ]]; then
  echo "==> Registering & enabling Finder Sync Extension via pluginkit..."
  pluginkit -a "${APPEX_PATH}" || true
  pluginkit -e use -i com.mxplore.explorer.FinderSync || true
fi

echo ""
echo "Done! MXplore.app with embedded Finder Sync Extension is ready at:"
echo "  ${FINAL_APP}"
echo ""
echo "To enable in Finder (or use the toggle inside MXplore -> macOS Integration):"
echo "  pluginkit -a \"${APPEX_PATH}\""
echo "  pluginkit -e use -i com.mxplore.explorer.FinderSync"
