#!/bin/sh
# Turns art/svg/*.svg into the image files the site serves.
# Needs Google Chrome (to rasterise), ImageMagick (jpg) and cwebp (webp).
set -e
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
TMP="$(mktemp -d)"
mkdir -p public/photos public/assets/img

for svg in art/svg/*.svg; do
  name="$(basename "$svg" .svg)"
  size="$(head -c 200 "$svg" | sed -n 's/^<svg[^>]* width="\([0-9]*\)" height="\([0-9]*\)".*/\1,\2/p')"
  "$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --user-data-dir="$TMP/profile" --window-size="$size" --screenshot="$TMP/$name.png" "file://$PWD/$svg" >/dev/null 2>&1
  case "$name" in
    pet-*|uploaded) magick "$TMP/$name.png" -quality 88 "public/photos/$name.jpg" ;;
    share)          magick "$TMP/$name.png" -quality 88 "public/share.jpg" ;;
    *)              cwebp -quiet -q 88 "$TMP/$name.png" -o "public/assets/img/$name.webp" ;;
  esac
done
rm -rf "$TMP"
echo "rendered $(ls art/svg/*.svg | wc -l | tr -d ' ') images"
