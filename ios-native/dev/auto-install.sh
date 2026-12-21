#!/bin/zsh
# Keeps Training β on Lukas's iPhone with a free Apple ID (2026-11-24).
# A free Apple ID signs the app for 7 days only. Run every hour by launchd (see auto-install.plist and README.md):
# when the copy on the phone has less than RENEW_DAYS left, it gets a fresh 7-day profile from Apple, builds the latest
# commit (Release, like ▶ in Xcode) and installs it over Wi-Fi. The training on the phone is kept (it's an update).
# If the phone isn't reachable, it tries again next hour.
# macOS doesn't let background jobs read ~/Documents, so the job runs from its own folder (STATE below) with a copy of
# this script and a mirror of the repo that a git hook updates on every commit (it builds the latest commit).
#   auto-install.sh --setup  run once from the repo: copies itself + the mirror + the hook into place, starts the schedule
#   auto-install.sh          what launchd runs (the copy in STATE)
#   auto-install.sh --force  renew and install now, whatever is left
set -u
DEVICE=00008140-00186D102633001C                   # Lukas's iPhone (xcrun devicectl list devices)
BUNDLE=io.github.lukaslundmark1.training.native
TEAM=8G9FQFMAPM
LABEL=io.github.lukaslundmark1.training-autoinstall
RENEW_DAYS=3
STATE="$HOME/Library/Application Support/TrainingAutoInstall"
PROFILES="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
UNTIL="$STATE/installed-until"                      # when the copy on the phone stops opening (seconds since 1970)
MIRROR="$STATE/repo.git"
mkdir -p "$STATE"

if [[ "${1:-}" == --setup ]]; then
  repo=${0:A:h:h:h}
  cp "${0:A}" "$STATE/auto-install.sh"
  [[ -d "$MIRROR" ]] || git init -q --bare "$MIRROR"
  git -C "$repo" push -q --force "$MIRROR" main:main
  # every commit updates the mirror (hooks aren't part of the repo: re-run --setup on a new clone)
  hook="$repo/.git/hooks/post-commit"
  print -r -- '#!/bin/sh
# Training β auto-install: keep its copy of main current (ios-native/dev/auto-install.sh)
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || exit 0
git push -q --force "$HOME/Library/Application Support/TrainingAutoInstall/repo.git" main:main >/dev/null 2>&1 || true' > "$hook"
  chmod +x "$hook"
  plist="$HOME/Library/LaunchAgents/$LABEL.plist"
  cp "${0:A:h}/auto-install.plist" "$plist"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
  launchctl bootstrap "gui/$(id -u)" "$plist" && print "Set up: runs every hour, log in $STATE/log.txt"
  exit
fi
exec >>"$STATE/log.txt" 2>&1
log() { print -r -- "$(date '+%Y-%m-%d %H:%M') $*" }
notify() { osascript -e "display notification \"$1\" with title \"Training β\"" >/dev/null 2>&1 }
# a provisioning profile's expiry, as seconds since 1970
expiry() {
  local d; d=$(security cms -D -i "$1" 2>/dev/null | plutil -extract ExpirationDate raw -o - - 2>/dev/null) || return 1
  date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$d" +%s
}
# the Mac's profiles for this app
app_profiles() {
  local f
  for f in "$PROFILES"/*.mobileprovision(N); do
    security cms -D -i "$f" 2>/dev/null | grep -q "<string>$TEAM.$BUNDLE</string>" && print -r -- "$f"
  done
}

now=$(date +%s)
if [[ ! -s "$UNTIL" ]]; then
  # first run: the phone has what ▶ last installed, signed with the Mac's newest profile for the app
  newest=0
  for f in "${(@f)$(app_profiles)}"; do [[ -n $f ]] && e=$(expiry "$f") && (( e > newest )) && newest=$e; done
  print $newest > "$UNTIL"
fi
until_s=$(<"$UNTIL")
if [[ "${1:-}" != --force ]] && (( until_s - now > RENEW_DAYS * 86400 )); then exit 0; fi

# Only with the Mac unlocked and its screen on. launchd also starts this in the few seconds a sleeping Mac wakes by itself;
# on 2026-12-17 xcodebuild then couldn't read the Apple ID from the keychain, and Xcode was signed out afterwards.
in_use() {
  [[ "$(ioreg -n Root -d1 -a | plutil -extract IOConsoleLocked raw -o - - 2>/dev/null)" == false ]] &&
    pmset -g systemstate | grep -q Graphics
}
if [[ "${1:-}" != --force ]] && ! in_use; then exit 0; fi

# "available", or "connected" while something on the Mac is using it (but not "unavailable")
if ! xcrun devicectl list devices 2>/dev/null | grep "$DEVICE" | grep -Eq '[[:space:]](available|connected)'; then
  log "phone not reachable (expires $(date -r $until_s '+%a %d %b %H:%M')), trying again later"
  (( until_s - now < 86400 )) && (( $(date +%H) == 18 )) && notify "Expires $(date -r $until_s '+%a %H:%M'). Open the Mac and keep the iPhone on the same Wi-Fi to renew it."
  exit 0
fi

log "renewing (copy on the phone expires $(date -r $until_s '+%a %d %b %H:%M'))"
# Apple only makes a new 7-day profile when Xcode has none: put aside any that wouldn't give the phone at least a day more
# than it has. One that does is used as it is (made by ▶, or by a renewal whose install failed); that needs no Apple ID.
aside="$STATE/old-profiles"; mkdir -p "$aside"
for f in "${(@f)$(app_profiles)}"; do
  [[ -n $f ]] && e=$(expiry "$f") && (( e < until_s + 86400 || e < now + 86400 )) && mv "$f" "$aside/"
done

# build the latest commit (not the working folder, which may be half-way through a change)
src="$STATE/src"; rm -rf "$src"; mkdir -p "$src"
if ! git -C "$MIRROR" archive main ios-native | tar -x -C "$src"; then log "couldn't read the repo copy"; exit 1; fi
commit=$(git -C "$MIRROR" log -1 --format='%h %s' main)
dd="$STATE/build"
if ! caffeinate -i xcodebuild -project "$src/ios-native/Training.xcodeproj" -scheme Training -configuration Release \
     -destination 'generic/platform=iOS' -derivedDataPath "$dd" -allowProvisioningUpdates build >"$STATE/last-build.txt" 2>&1; then
  log "build failed, see last-build.txt: $(grep -m1 'error:' "$STATE/last-build.txt")"
  # nothing new was made: put the old profiles back so ▶ in Xcode keeps working as before
  [[ -z "$(app_profiles)" ]] && mv "$aside"/*.mobileprovision(N) "$PROFILES/" 2>/dev/null
  why="the build failed. Ask Claude to look at last-build.txt."
  grep -q 'error: No Accounts' "$STATE/last-build.txt" && why="Xcode is signed out. Sign in under Xcode, Settings, Accounts."
  (( until_s - now < 86400 )) && notify "Couldn't renew: $why"
  exit 1
fi
app="$dd/Build/Products/Release-iphoneos/Training.app"
new_until=$(expiry "$app/embedded.mobileprovision")
if ! xcrun devicectl device install app --device "$DEVICE" "$app" >"$STATE/last-install.txt" 2>&1; then
  log "install failed, see last-install.txt"
  exit 1
fi
print $new_until > "$UNTIL"
rm -f "$aside"/*.mobileprovision(N)
log "installed $commit, good until $(date -r $new_until '+%a %d %b %H:%M')"
