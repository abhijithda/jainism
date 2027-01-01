#!/bin/sh

set -eu

REPO="abhijithda/jainism"

# Print usage instructions
show_help() {
    echo "Usage: $0 [branch_name] [media_option]"
    echo "       $0 --check <commit_id | bundle_file_name> [branch_name]"
    echo ""
    echo "Arguments:"
    echo "  branch_name    The GitHub branch to download (default: 'main')."
    echo "                 Branch names with a slash work too, e.g. staging/content-agent-test."
    echo "  media_option   Set to 'with-media' or 'all' to include images/audio."
    echo "                 (default: excludes media files)."
    echo ""
    echo "Output: tmp/jainism-<branch>-<commit>.zip (a slash in the branch name becomes '-')."
    echo "  <commit> is the 7-character id of the commit that was bundled, so the name of the file you"
    echo "  upload to a chat tells you which version it holds."
    echo "  Set FORMAT=tar to get a .tar.gz instead. Without a 'zip' command the script uses"
    echo "  bsdtar (Windows tar) to make the zip, and only if neither is there, a .tar.gz."
    echo "  The bundle also contains BUNDLE-INFO.txt (top level) with the commit id, commit date and"
    echo "  bundle time. The same details are printed when the script finishes."
    echo ""
    echo "Check mode (no download, no bundle):"
    echo "  --check <commit_id | bundle_file_name> [branch_name]"
    echo "    Compares a bundle you uploaded earlier with the current tip of the branch on GitHub."
    echo "    Give the 7+ character commit id, or just the file name (e.g. jainism-main-a920167.zip)."
    echo "    Exit code: 0 = up to date, 1 = branch has newer commits (upload a fresh bundle),"
    echo "    2 = could not tell (offline, unknown branch, or no id in the name)."
    echo ""
    echo "Output: tmp/jainism-<branch>.zip (a slash in the branch name becomes '-')."
    echo "  Set FORMAT=tar to get a .tar.gz instead. Without a 'zip' command the script uses"
    echo "  bsdtar (Windows tar) to make the zip, and only if neither is there, a .tar.gz."
    echo ""
    echo "Options:"
    echo "  -h, -help, --help  Show this help message and exit."
    echo ""
    echo "Examples:"
    echo "  $0                                   # Bundles 'main' branch, excludes media"
    echo "  $0 develop                           # Bundles 'develop' branch, excludes media"
    echo "  $0 staging/content-agent-test        # Branch with a slash: file is jainism-staging-content-agent-test-<commit>.zip"
    echo "  $0 main all                          # Bundles 'main' branch, includes all media"
    echo "  $0 --check jainism-main-a920167.zip  # Is that bundle still the current 'main'?"
    echo "  $0 --check a920167 develop           # Same, against the 'develop' branch"
    exit 0
}

# Check if the first argument is a help flag
if [ "${1:-}" = "-h" ] || [ "${1:-}" = "-help" ] || [ "${1:-}" = "--help" ]; then
    show_help
fi

# Find the full commit id the branch (or tag) points at on GitHub. Prints nothing when it cannot.
# tiged downloads a tarball and leaves no .git folder behind, so this id is the only record of the version.
resolve_commit() {
    _branch="$1"
    _commit=""
    if command -v git >/dev/null 2>&1; then
        _commit="$(git ls-remote "https://github.com/${REPO}.git" "refs/heads/${_branch}" "refs/tags/${_branch}" 2>/dev/null | awk 'NR==1 {print $1}' || true)"
    fi
    if [ -z "${_commit}" ] && command -v curl >/dev/null 2>&1; then
        # Fallback without git: ask the GitHub API (unauthenticated, limited to 60 calls an hour)
        _commit="$(curl -fsS "https://api.github.com/repos/${REPO}/commits/${_branch}" 2>/dev/null | sed -n 's/^  "sha": *"\([0-9a-f]*\)".*/\1/p' | head -n 1 || true)"
    fi
    printf '%s' "${_commit}"
}

# ---------------------------------------------------------------------------------------------
# Check mode: is an earlier bundle still the current branch? No download, nothing is written.
# ---------------------------------------------------------------------------------------------
if [ "${1:-}" = "--check" ]; then
    CHECK_INPUT="${2:-}"
    CHECK_BRANCH="${3:-main}"
    if [ -z "${CHECK_INPUT}" ]; then
        echo "Usage: $0 --check <commit_id | bundle_file_name> [branch_name]" >&2
        exit 2
    fi

    # The id is the last run of 7-40 hex characters in the text (the commit id sits just before the extension)
    UPLOADED="$(printf '%s' "${CHECK_INPUT}" | grep -oE '[0-9a-f]{7,40}' | tail -n 1 || true)"
    if [ -z "${UPLOADED}" ]; then
        echo "No commit id found in '${CHECK_INPUT}'." >&2
        echo "Bundles made before this feature have no id in the name: make a new bundle, or look at BUNDLE-INFO.txt inside it." >&2
        exit 2
    fi

    CURRENT="$(resolve_commit "${CHECK_BRANCH}")"
    if [ -z "${CURRENT}" ]; then
        echo "Could not read the current commit of '${CHECK_BRANCH}' from GitHub (offline, or the branch does not exist)." >&2
        exit 2
    fi

    echo "Uploaded bundle: ${UPLOADED}"
    echo "Current ${CHECK_BRANCH}:   $(printf '%s' "${CURRENT}" | cut -c1-7) (${CURRENT})"

    # The shorter id is a prefix of the longer one when they are the same commit
    case "${CURRENT}" in
        "${UPLOADED}"*)
            echo "RESULT: up to date - no new upload needed."
            exit 0
            ;;
    esac

    echo "RESULT: OUT OF DATE - '${CHECK_BRANCH}' has moved on. Upload a fresh bundle before asking for a merge."
    echo "What changed: https://github.com/${REPO}/compare/${UPLOADED}...${CHECK_BRANCH}"
    # How far ahead is the branch? Best effort: skipped quietly when curl or the API is unavailable.
    if command -v curl >/dev/null 2>&1; then
        CMP="$(curl -fsS "https://api.github.com/repos/${REPO}/compare/${UPLOADED}...${CURRENT}" 2>/dev/null || true)"
        AHEAD="$(printf '%s' "${CMP}" | sed -n 's/^  "ahead_by": *\([0-9]*\).*/\1/p' | head -n 1)"
        if [ -n "${AHEAD}" ]; then
            echo "The branch is ${AHEAD} commit(s) ahead of the bundle."
        fi
    fi
    exit 1
fi

BRANCH="${1:-main}"
MEDIA_OPTION="${2:-exclude}"
FORMAT="${FORMAT:-zip}"
TMP_DIR="tmp"

# A branch such as staging/content-agent-test has a slash. Use a flat name for the folder and the file,
# otherwise the folder becomes nested (staging/content-agent-test) and the archive path points into a folder that does not exist.
SAFE_NAME="$(printf '%s' "${BRANCH}" | tr '/\\: ' '----')"

# Find out which commit the branch points at BEFORE downloading, so the stamp matches the download.
COMMIT="$(resolve_commit "${BRANCH}")"
if [ -z "${COMMIT}" ]; then
    echo "Warning: could not find the commit id of '${BRANCH}' (no git/curl, offline, or unknown branch)." >&2
    COMMIT="unknown"
    COMMIT_SHORT="unknown"
else
    COMMIT_SHORT="$(printf '%s' "${COMMIT}" | cut -c1-7)"
fi

# Commit date (optional, nice to have; skipped quietly when curl or the API is unavailable)
COMMIT_DATE=""
if [ "${COMMIT}" != "unknown" ] && command -v curl >/dev/null 2>&1; then
    COMMIT_DATE="$(curl -fsS "https://api.github.com/repos/${REPO}/commits/${COMMIT}" 2>/dev/null | sed -n '/"committer": {/,/}/ s/^ *"date": *"\([^"]*\)".*/\1/p' | head -n 1 || true)"
fi
[ -n "${COMMIT_DATE}" ] || COMMIT_DATE="unknown"
BUNDLED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

# The commit id is part of the file name, so the name alone says which version a bundle holds
BASE_PREFIX="$(basename "${REPO}")-${SAFE_NAME}"
OUT_BASE="${BASE_PREFIX}-${COMMIT_SHORT}"

mkdir -p "${TMP_DIR}"
cd "${TMP_DIR}"

# Start clean: a folder or archive left over from an earlier run would be mixed into this one.
# Bundles of this branch from older commits are removed too, so only the latest one stays around.
rm -rf "${SAFE_NAME}" "${OUT_BASE}.zip" "${OUT_BASE}.tar.gz"
for old in "${BASE_PREFIX}"-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f].zip \
           "${BASE_PREFIX}"-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f].tar.gz \
           "${BASE_PREFIX}"-unknown.zip "${BASE_PREFIX}"-unknown.tar.gz; do
    [ -f "${old}" ] && rm -f "${old}"
done

# Download the branch into the flat folder name
npx --yes tiged "${REPO}#${BRANCH}" "${SAFE_NAME}"

if [ "${MEDIA_OPTION}" = "with-media" ] || [ "${MEDIA_OPTION}" = "all" ]; then
    INCLUDE_MEDIA=1
    MEDIA_LABEL="included"
    echo "Bundling branch: ${BRANCH} (including all media files)"
else
    INCLUDE_MEDIA=0
    MEDIA_LABEL="excluded"
    echo "Bundling branch: ${BRANCH} (excluding media files)"
fi

# Stamp the bundle: this file is only in the bundle, it is not part of the repo
{
    echo "repo:         ${REPO}"
    echo "branch:       ${BRANCH}"
    echo "commit:       ${COMMIT}"
    echo "short:        ${COMMIT_SHORT}"
    echo "commit date:  ${COMMIT_DATE}"
    echo "bundled at:   ${BUNDLED_AT}"
    echo "media:        ${MEDIA_LABEL}"
    echo "compare:      https://github.com/${REPO}/compare/${COMMIT_SHORT}...${BRANCH}"
} > "${SAFE_NAME}/BUNDLE-INFO.txt"

make_tar() {
    if [ "${INCLUDE_MEDIA}" = "1" ]; then
        tar -czf "${OUT_BASE}.tar.gz" "${SAFE_NAME}"
    else
        tar -czf "${OUT_BASE}.tar.gz" \
            --exclude="*.png" --exclude="*.jpg" --exclude="*.jpeg" --exclude="*.gif" --exclude="*.webp" \
            --exclude="*.mp4" --exclude="*.mp3" --exclude="notes" \
            "${SAFE_NAME}"
    fi
    echo "Created ${TMP_DIR}/${OUT_BASE}.tar.gz"
}

make_zip_with_zip() {
    if [ "${INCLUDE_MEDIA}" = "1" ]; then
        zip -r -q "${OUT_BASE}.zip" "${SAFE_NAME}"
    else
        zip -r -q "${OUT_BASE}.zip" "${SAFE_NAME}" \
            -x "*.png" "*.jpg" "*.jpeg" "*.gif" "*.webp" "*.mp4" "*.mp3" "${SAFE_NAME}/notes/*"
    fi
}

make_zip_with_bsdtar() {
    # Windows' own tar (bsdtar) writes a zip with -a and the .zip extension
    if [ "${INCLUDE_MEDIA}" = "1" ]; then
        tar -a -c -f "${OUT_BASE}.zip" "${SAFE_NAME}"
    else
        tar -a -c -f "${OUT_BASE}.zip" \
            --exclude="*.png" --exclude="*.jpg" --exclude="*.jpeg" --exclude="*.gif" --exclude="*.webp" \
            --exclude="*.mp4" --exclude="*.mp3" --exclude="${SAFE_NAME}/notes" \
            "${SAFE_NAME}"
    fi
}

if [ "${FORMAT}" = "tar" ]; then
    make_tar
elif command -v zip >/dev/null 2>&1; then
    make_zip_with_zip
    echo "Created ${TMP_DIR}/${OUT_BASE}.zip"
elif tar --version 2>/dev/null | grep -qi bsdtar; then
    make_zip_with_bsdtar
    echo "Created ${TMP_DIR}/${OUT_BASE}.zip"
else
    echo "No 'zip' command and no bsdtar found; making a .tar.gz instead."
    make_tar
fi

# Clean up the downloaded folder
rm -rf "${SAFE_NAME}"

cd ..

echo ""
echo "Bundle version: ${BRANCH} @ ${COMMIT_SHORT} (commit date ${COMMIT_DATE}, bundled ${BUNDLED_AT})"
echo "Full commit id: ${COMMIT}"
echo "The commit id is also in the file name and in BUNDLE-INFO.txt inside the bundle."
echo "Later, to see whether an uploaded bundle is still current:  $0 --check ${OUT_BASE}"
