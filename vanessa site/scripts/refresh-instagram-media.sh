#!/usr/bin/env bash
# Vernieuwt lokale Instagram-stills + reel voor de homepage (vereist: python3 -m pip install yt-dlp).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MEDIA="$ROOT/public/assets/media"
mkdir -p "$MEDIA"
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'

fade_url=$(python3 -m yt_dlp --no-download --print thumbnail "https://www.instagram.com/reel/DV9plM4jJI5/")
curl -fsSL -A "$UA" -H "Referer: https://www.instagram.com/" -o "$MEDIA/ig-studio-fade.jpg" "$fade_url"

curls_url=$(python3 -m yt_dlp --no-download --print thumbnail "https://www.instagram.com/reel/DB_Y2NJInuS/")
curl -fsSL -A "$UA" -H "Referer: https://www.instagram.com/" -o "$MEDIA/ig-studio-curls.jpg" "$curls_url"

texture_url=$(python3 -m yt_dlp --no-download --print thumbnail "https://www.instagram.com/reel/DWUGxz6DLWt/")
curl -fsSL -A "$UA" -H "Referer: https://www.instagram.com/" -o "$MEDIA/ig-studio-texture.jpg" "$texture_url"

python3 -m yt_dlp -f "best[ext=mp4]/mp4/best" --no-playlist -o "$MEDIA/ig-reel-main.%(ext)s" \
  "https://www.instagram.com/reel/DV9plM4jJI5/"

echo "Klaar: $MEDIA"
