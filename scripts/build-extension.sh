#!/usr/bin/env bash
set -euo pipefail

# ─────────────────────────────────────────────────────────────────
# Tacit — Chrome and Firefox Extension Build & Package Script
#
# Usage:  ./scripts/build-extension.sh [--skip-tests] [--skip-screenshots] [--force]
#
# Produces:  tacit-vX.Y.Z.zip (Chrome), tacit-firefox-vX.Y.Z.zip and tacit-source-vX.Y.Z.zip (Mozilla)
# ─────────────────────────────────────────────────────────────────

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

# ── Colours ──────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Colour

info()  { echo -e "${BLUE}ℹ${NC}  $*"; }
ok()    { echo -e "${GREEN}✓${NC}  $*"; }
warn()  { echo -e "${YELLOW}⚠${NC}  $*"; }
fail()  { echo -e "${RED}✗${NC}  $*" >&2; exit 1; }

# ── Flags ────────────────────────────────────────────────────────
SKIP_TESTS=false
SKIP_SCREENSHOTS=false
FORCE=false
for arg in "$@"; do
  case "$arg" in
    --skip-tests)       SKIP_TESTS=true ;;
    --skip-screenshots) SKIP_SCREENSHOTS=true ;;
    --force)            FORCE=true ;;
    *)                  fail "Unknown flag: $arg" ;;
  esac
done

# ── 1. Pre-flight checks ────────────────────────────────────────
info "Running pre-flight checks…"

# Verify we have the tools we need
command -v node >/dev/null 2>&1 || fail "node is not installed"
command -v npm  >/dev/null 2>&1 || fail "npm is not installed"
command -v zip  >/dev/null 2>&1 || fail "zip is not installed"

# Read version from package.json (source of truth)
VERSION=$(node -p "require('./package.json').version")
[[ -z "$VERSION" ]] && fail "Could not read version from package.json"
ZIP_NAME="tacit-v${VERSION}.zip"
FIREFOX_ZIP="tacit-firefox-v${VERSION}.zip"
SOURCE_ZIP="tacit-source-v${VERSION}.zip"
# Run through npx, because its dependencies would add known vulnerabilities to the project.
WEB_EXT="web-ext@10.10.0"

info "Version: ${YELLOW}${VERSION}${NC}"

# Warn about uncommitted changes
if ! git diff --quiet HEAD 2>/dev/null; then
  if [[ "$FORCE" == true ]]; then
    warn "Uncommitted changes detected (continuing with --force)"
  else
    fail "Uncommitted changes detected. Commit first or use --force"
  fi
fi

# Check if the archives already exist
for archive in "$ZIP_NAME" "$FIREFOX_ZIP" "$SOURCE_ZIP"; do
  if [[ -f "$archive" ]]; then
    if [[ "$FORCE" == true ]]; then
      warn "Overwriting existing ${archive}"
      rm -f "$archive"
    else
      fail "${archive} already exists. Remove it first or use --force"
    fi
  fi
done

ok "Pre-flight checks passed"

# ── 2. Sync version into manifest.json ──────────────────────────
MANIFEST="public/manifest.json"
MANIFEST_VERSION=$(node -p "require('./${MANIFEST}').version")

if [[ "$VERSION" != "$MANIFEST_VERSION" ]]; then
  info "Syncing manifest.json version: ${MANIFEST_VERSION} → ${VERSION}"
  # Use node to avoid sed portability issues
  node -e "
    const fs = require('fs');
    const m = JSON.parse(fs.readFileSync('${MANIFEST}', 'utf8'));
    m.version = '${VERSION}';
    fs.writeFileSync('${MANIFEST}', JSON.stringify(m, null, 4) + '\n');
  "
  ok "manifest.json version updated to ${VERSION}"
else
  ok "manifest.json version already matches (${VERSION})"
fi

# ── 3. Install dependencies (if needed) ─────────────────────────
if [[ ! -d "node_modules" ]]; then
  info "Installing dependencies…"
  npm ci --silent
  ok "Dependencies installed"
else
  ok "node_modules present"
fi

# ── 4. Run tests ────────────────────────────────────────────────
if [[ "$SKIP_TESTS" == true ]]; then
  warn "Skipping tests (--skip-tests)"
else
  info "Running tests…"
  npm test || fail "Tests failed — fix before publishing"
  ok "All tests passed"
fi

# ── 5. Build ────────────────────────────────────────────────────
info "Building extension…"
npm run build || fail "Build failed"
npm run build:firefox || fail "Firefox build failed"
ok "Build complete"

# ── 6. Validate dist output ─────────────────────────────────────
info "Validating build output…"

REQUIRED_FILES=(
  "manifest.json"
  "assets/sidepanel.js"
  "assets/sidepanel.css"
  "assets/background.js"
  "assets/content.js"
  "pdf.worker.min.js"
  "favicon.png"
  "favicon128.png"
  "src/sidepanel/index.html"
)

MISSING=()
for dir in dist dist-firefox; do
  for f in "${REQUIRED_FILES[@]}"; do
    if [[ ! -f "$dir/$f" ]]; then
      MISSING+=("$dir/$f")
    fi
  done
done

if [[ ${#MISSING[@]} -gt 0 ]]; then
  fail "Missing files in the builds:\n$(printf '  - %s\n' "${MISSING[@]}")"
fi

# Verify manifest version in the built output
for dir in dist dist-firefox; do
  DIST_MANIFEST_VER=$(node -p "require('./${dir}/manifest.json').version")
  if [[ "$DIST_MANIFEST_VER" != "$VERSION" ]]; then
    fail "${dir}/manifest.json version (${DIST_MANIFEST_VER}) doesn't match package.json (${VERSION})"
  fi
done

ok "All required files present, manifest version verified"

info "Checking the Firefox build with Mozilla's validator…"
npx --yes "$WEB_EXT" lint --source-dir dist-firefox || fail "web-ext lint reported errors"
ok "Firefox build accepted by the validator"

# ── 7. Store images ─────────────────────────────────────────────
if [[ "$SKIP_SCREENSHOTS" == true ]]; then
  warn "Skipping the store images (--skip-screenshots)"
else
  info "Comparing the store images with the build…"
  STATUS=0
  node scripts/store-screenshots.mjs || STATUS=$?
  case "$STATUS" in
    0) ok "Store images match the build" ;;
    # Packaging now would leave the new images out of the source archive.
    2) fail "The interface changed. Look at the new images, commit assets/store, then run this script again" ;;
    *) fail "Store images failed. They need macOS, Firefox and Playwright's Chromium; --skip-screenshots leaves them out" ;;
  esac
fi

# ── 8. Package into zip ─────────────────────────────────────────
package() {
  local dir="$1" archive="$2"
  info "Packaging ${archive}…"
  (cd "$dir" && zip -r "../${archive}" . -x "*.DS_Store" -x "__MACOSX/*" -x ".DS_Store")

  # Sanity check zip size (should be ~500KB–2MB for this extension)
  local size_kb=$(( $(wc -c < "$archive") / 1024 ))
  if [[ $size_kb -lt 100 ]]; then
    fail "${archive} is suspiciously small (${size_kb}KB) — something went wrong"
  fi
  if [[ $size_kb -gt 10240 ]]; then
    warn "${archive} is large (${size_kb}KB) — check for unnecessary files"
  fi
  ok "Created ${archive} (${size_kb}KB)"
}

package dist "$ZIP_NAME"
package dist-firefox "$FIREFOX_ZIP"

# ── 9. Archive the source ───────────────────────────────────────
# Mozilla rebuilds the package from this archive, so it must hold exactly what was built.
if [[ -n "$(git status --porcelain)" ]]; then
  SOURCE_ZIP=""
  warn "Source archive not created: the build includes uncommitted files, so Mozilla could not reproduce it"
else
  SOURCE_PATHS=()
  while IFS= read -r -d '' path; do
    SOURCE_PATHS+=("$path")
  done < <(node scripts/publish-public.mjs --list)
  [[ ${#SOURCE_PATHS[@]} -gt 0 ]] || fail "No source file selected for the archive"
  git archive --format=zip --output="$SOURCE_ZIP" HEAD -- "${SOURCE_PATHS[@]}"
  ok "Created ${SOURCE_ZIP}"
fi

# ── 10. Summary ──────────────────────────────────────────────────
echo ""
echo -e "${GREEN}═══════════════════════════════════════════════${NC}"
echo -e "${GREEN}  Chrome:  ${ZIP_NAME}${NC}"
echo -e "${GREEN}  Upload at: https://chrome.google.com/webstore/devconsole${NC}"
echo -e "${GREEN}  Firefox: ${FIREFOX_ZIP}${NC}"
if [[ -n "$SOURCE_ZIP" ]]; then
  echo -e "${GREEN}  Source:  ${SOURCE_ZIP}${NC}"
fi
echo -e "${GREEN}  Upload at: https://addons.mozilla.org/developers/${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════${NC}"
