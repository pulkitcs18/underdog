#!/bin/sh
# Launches a private Chrome window with remote debugging enabled, so the
# server can attach to it via Playwright's CDP connection. Double-click
# this file (or run it from Terminal) instead of opening Chrome normally.
#
# Nothing here is persisted: --incognito means no history/cookies survive
# this window closing, and --user-data-dir points at a throwaway temp
# profile folder specific to this launch.

PORT=9222
PROFILE_DIR="$(mktemp -d /tmp/underdog-chrome-profile.XXXXXX)"

"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port="$PORT" \
  --user-data-dir="$PROFILE_DIR" \
  --incognito \
  "https://app.underdogsports.com" &

echo "Chrome launched with remote debugging on port $PORT (profile: $PROFILE_DIR)"
echo "Log into Underdog in that window, build your dummy leg, then start the server."
