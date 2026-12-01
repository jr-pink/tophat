#!/bin/sh
# Build GNU sed 4.9 from the official tarball and install it as OUTDIR/sed. Idempotent: does nothing when OUTDIR/sed is already GNU sed.
# Needs only cc, make, curl (or an existing tarball via SED_TARBALL) and tar. No Homebrew. Usage: build-gnu-sed.sh OUTDIR
set -eu
OUT="${1:?usage: build-gnu-sed.sh OUTDIR}"
VER=4.9
SHA256=6e226b732e1cd739464ad6862bd1a1aba42d7982922da7a53519631d24975181
URL="${SED_URL:-https://ftp.gnu.org/gnu/sed/sed-$VER.tar.xz}"
if [ -x "$OUT/sed" ] && "$OUT/sed" --version 2>/dev/null | head -1 | grep -q 'GNU sed'; then echo "gnu sed already at $OUT/sed"; exit 0; fi
tmp="$(mktemp -d "${TMPDIR:-/tmp}/gnu-sed.XXXXXX")"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${SED_TARBALL:-}" ]; then cp "$SED_TARBALL" "$tmp/sed.tar.xz"; else curl -fsSL -o "$tmp/sed.tar.xz" "$URL"; fi
got="$( (shasum -a 256 "$tmp/sed.tar.xz" 2>/dev/null || sha256sum "$tmp/sed.tar.xz") | cut -d' ' -f1)"
[ "$got" = "$SHA256" ] || { echo "sed tarball sha256 mismatch: $got" >&2; exit 1; }
tar -xf "$tmp/sed.tar.xz" -C "$tmp"
cd "$tmp/sed-$VER"
if ! { ./configure -q --disable-nls --without-selinux --disable-acl && make -s -j"$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"; } >"$tmp/build.log" 2>&1; then
  tail -20 "$tmp/build.log" >&2; echo "gnu sed build failed" >&2; exit 1
fi
mkdir -p "$OUT"
cp sed/sed "$OUT/sed.new" && mv "$OUT/sed.new" "$OUT/sed"
"$OUT/sed" --version | head -1
