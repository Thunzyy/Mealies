#!/usr/bin/env bash
# Installs App Store profiles for the app and its widget extension (Live Activity).
# Each profile must carry the entitlements the generated project asks for; a profile
# created before a capability was enabled is deleted and recreated.
# One-time manual prerequisite (the App Store Connect API cannot create App Groups):
# see docs/ios-live-activity-setup.md.
set -euo pipefail
shopt -s nullglob

GROUP="group.fr.pgnrd.mealiemobile"
dirs=("$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles" "$HOME/Library/MobileDevice/Provisioning Profiles")
for d in "${dirs[@]}"; do mkdir -p "$d"; rm -f "$d"/*.mobileprovision; done

cert_ids=$(app-store-connect certificates list --type DISTRIBUTION --json \
  | python3 -c 'import json,sys; print(" ".join(c["id"] for c in json.load(sys.stdin)))')

bundle_resource() { # identifier name
  local id
  id=$(app-store-connect bundle-ids list --bundle-id-identifier "$1" --strict-match-identifier --platform IOS --json \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d[0]["id"] if d else "")')
  if [ -z "$id" ]; then
    id=$(app-store-connect bundle-ids create "$1" --name "$2" --platform IOS --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
  fi
  echo "$id"
}

has_entitlements() { # profile file, required keys...
  local file=$1; shift
  local decoded
  decoded=$(security cms -D -i "$file")
  for key in "$@"; do grep -q "$key" <<<"$decoded" || return 1; done
}

install_profile() { # identifier name profile-name capabilities(comma) required-entitlements...
  local identifier=$1 name=$2 profile_name=$3 capabilities=$4; shift 4
  local bundle tmp profile_id file
  bundle=$(bundle_resource "$identifier" "$name")
  IFS=',' read -ra caps <<<"$capabilities"
  for cap in "${caps[@]}"; do app-store-connect bundle-ids enable-capabilities "$bundle" --capability "$cap" >/dev/null; done
  tmp=$(mktemp -d)
  # Every profile with this name, whatever its state: changing an App ID's capabilities turns its
  # profiles INVALID, and Apple refuses to create a new one while an old one keeps the name.
  profile_id=""
  while read -r id state; do
    [ -n "$id" ] || continue
    if [ -z "$profile_id" ] && [ "$state" = ACTIVE ]; then
      rm -f "$tmp"/*.mobileprovision
      app-store-connect profiles get "$id" --save --profiles-dir "$tmp" >/dev/null
      file=("$tmp"/*.mobileprovision)
      if [ ${#file[@]} -gt 0 ] && has_entitlements "${file[0]}" "$@"; then profile_id=$id; continue; fi
    fi
    echo "Removing profile \"$profile_name\" ($id, $state): invalid or missing $*"
    app-store-connect profiles delete "$id" >/dev/null
  done < <(app-store-connect profiles list --type IOS_APP_STORE --name "$profile_name" --json \
    | python3 -c 'import json,sys
for p in json.load(sys.stdin): print(p["id"], p.get("attributes", {}).get("profileState", ""))')
  if [ -z "$profile_id" ]; then
    # shellcheck disable=SC2086
    profile_id=$(app-store-connect profiles create "$bundle" --certificate-ids $cert_ids --type IOS_APP_STORE --name "$profile_name" --json \
      | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
  fi
  for d in "${dirs[@]}"; do app-store-connect profiles get "$profile_id" --save --profiles-dir "$d" >/dev/null; done
  file=("${dirs[0]}"/*.mobileprovision)
  for f in "${file[@]}"; do
    if security cms -D -i "$f" | grep -q "<string>[A-Z0-9]*\.$identifier</string>"; then
      if ! has_entitlements "$f" "$@"; then
        echo "Profile for $identifier is missing $* — enable App Groups and assign $GROUP in the Apple Developer portal (docs/ios-live-activity-setup.md)" >&2
        exit 1
      fi
    fi
  done
  rm -rf "$tmp"
}

install_profile fr.pgnrd.mealiemobile "Mealie Mobile" "Mealies Mobile App Store Push" \
  "Push Notifications,App Groups" aps-environment "$GROUP"
install_profile fr.pgnrd.mealiemobile.ExpoWidgetsTarget "Mealie Mobile Widgets" "Mealies Mobile Widgets App Store" \
  "App Groups" "$GROUP"
install_profile fr.pgnrd.mealiemobile.MealieNotificationService "Mealie Mobile Photos" "Mealie Notification Service App Store" ""
echo "App, widget and notification extension profiles installed"
