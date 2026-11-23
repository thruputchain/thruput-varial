#!/usr/bin/env bash
# Adds a "T" badge to upstream's Varial icons, so that Thruput Varial is easy
# to tell apart from the store Varial. Run it again when upstream changes its
# icons. Needs ImageMagick 7 (`magick`).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
source_dir="$root/extension/public/static/images"
output_dir="$root/extension/public/static/thruput-icons"
mkdir -p "$output_dir"

for size in 16 32 48 128; do
  b=$((size * 7 / 16)) # badge diameter
  # The "T" is two rectangles, so the result does not depend on fonts.
  bar_left=$((b * 26 / 100))
  bar_right=$((b * 74 / 100))
  bar_top=$((b * 27 / 100))
  bar_bottom=$((b * 40 / 100))
  stem_left=$((b * 43 / 100))
  stem_right=$((b * 57 / 100))
  stem_bottom=$((b * 76 / 100))
  magick "$source_dir/icon$size.png" \
    \( -size "${b}x${b}" xc:none \
      -fill black -draw "circle $((b / 2)),$((b / 2)) $((b / 2)),0" \
      -fill white \
      -draw "rectangle $bar_left,$bar_top $bar_right,$bar_bottom" \
      -draw "rectangle $stem_left,$bar_top $stem_right,$stem_bottom" \) \
    -gravity southeast -composite \
    "$output_dir/icon$size.png"
done

echo "Wrote icons to $output_dir"
