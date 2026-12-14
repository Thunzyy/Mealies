# Recipe note videos — issue 37

Notes remain stored unchanged in Mealie. The app recognizes YouTube/Vimeo plain URLs, Markdown links and supported iframe sources, then reconstructs trusted embed URLs. Other HTML is inert. Preview loads immediately; playback requires interaction. No app-owned external-provider button, by design. Ordinary links remain clickable. Errors offer retry.

Android WebView incognito MUST NOT be used: react-native-webview 13.16.1 clears the app-wide cookie store. This was found during smoke testing, fixed, and Cloudflare authentication was renewed. No recipe data was modified.

Validation: npm run lint; npm run typecheck; npm test (191/191); npm run export:android -- --max-workers 2; npm run export:ios -- --max-workers 2. LDPlayer authenticated recipe note shows the YouTube thumbnail directly without the app-owned external button. Provider-owned YouTube branding remains. Playback end-to-end, Vimeo live playback and physical iPhone remain NOT_RUN; do not infer them from preview success.

References: https://mealie.io/documentation/getting-started/faq/#how-can-i-attach-an-image-or-video-to-a-recipe and https://developers.google.com/youtube/terms/required-minimum-functionality . Referer identifies the app bundle; no Mealie credentials are injected into the player. Focus/background changes unmount the player.
