"""Verify the SDK and scene configuration in the actual Release app or IPA."""

import plistlib
import re
import sys
from pathlib import Path
from zipfile import ZipFile


def verify(read, platform):
    for path in ("Info.plist", "PlugIns/ExpoWidgetsTarget.appex/Info.plist", "PlugIns/MealieNotificationService.appex/Info.plist"):
        info = plistlib.loads(read(path))
        sdk = info.get("DTSDKName", "")
        print(f"{info['CFBundleIdentifier']} built with {sdk}", flush=True)
        version = re.fullmatch(platform + r"(\d+)(?:\.\d+)*", sdk)
        if not version or int(version[1]) < 27:
            sys.exit(f"{path} requires {platform} SDK 27 or later, found {sdk!r}")

        if path == "Info.plist":
            manifest = info.get("UIApplicationSceneManifest", {})
            scenes = manifest.get("UISceneConfigurations", {}).get("UIWindowSceneSessionRoleApplication", [])
            if not any(scene.get("UISceneDelegateClassName") for scene in scenes):
                sys.exit("Missing application scene delegate required at launch on iOS 27")


if __name__ == "__main__":
    artifact = Path(sys.argv[1])
    if artifact.is_dir():
        verify(lambda name: (artifact / name).read_bytes(), "iphonesimulator")
    else:
        with ZipFile(artifact) as ipa:
            verify(lambda name: ipa.read("Payload/MealieMobile.app/" + name), "iphoneos")
