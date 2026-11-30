#!/usr/bin/env bash
# Creates the ONE release signing key for the Untitled OS Android app.
# Run once. Refuses to overwrite. Never prints the password.
# Losing BOTH the .p12 and its password means every phone must uninstall and
# reinstall again (this already happened once with the old debug key).
set -euo pipefail
DIR="${1:-$HOME/Library/Mobile Documents/com~apple~CloudDocs/Documents/Untitled-Keys}"
P12="$DIR/untitled-os-release.p12"
PWF="$DIR/untitled-os-release.password.txt"
ALIAS="untitled-os"
mkdir -p "$DIR"
if [ -e "$P12" ] || [ -e "$PWF" ]; then echo "Key already exists in $DIR - not overwriting."; exit 1; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
umask 077
PW="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)"
openssl req -x509 -newkey rsa:2048 -sha256 -days 10950 -nodes \
  -keyout "$TMP/key.pem" -out "$TMP/cert.pem" \
  -subj "/CN=Untitled OS/O=Untitled Advertising/C=IN" >/dev/null 2>&1
openssl pkcs12 -export -inkey "$TMP/key.pem" -in "$TMP/cert.pem" -name "$ALIAS" \
  -out "$P12" -passout "pass:$PW" >/dev/null 2>&1
printf '%s' "$PW" > "$PWF"; chmod 600 "$P12" "$PWF"
cat > "$DIR/README.txt" <<TXT
Untitled OS Android app - release signing key. KEEP THESE FILES.

untitled-os-release.p12           the key (alias: $ALIAS)
untitled-os-release.password.txt  its password

Every app update must be signed with this key. If both files are lost, every
phone has to uninstall and reinstall the app. A second copy is stored as
GitHub secrets of the app's repository (used to build the app). Do not share
these files and do not put them in the code repository.
Created: $(date +%Y-%m-%d)
TXT
echo "Created. Certificate SHA-256:"
openssl x509 -in "$TMP/cert.pem" -noout -fingerprint -sha256 | sed 's/.*=//'
