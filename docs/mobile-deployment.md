# Build and test Reso Agent on Android or iOS

Reso Agent packages its static Next.js interface with Capacitor. The app does
not run Python or the model on the phone. Features such as chat, document
indexing, and connectors require a reachable FastAPI service.

## 1. Connect a backend safely

1. Start the API on a machine you control. For testing on your own Mac,
   `scripts/dev.sh` can start FastAPI and a Cloudflare Quick Tunnel.
   A tunnel makes the server reachable elsewhere; treat the default personal
   API as a development service, not an authenticated multi-user deployment.
   Use a protected HTTPS deployment before sending confidential data.
2. Configure `CORS_ALLOWED_ORIGINS` on the API with the exact expected
   frontend origins. Keep `https://localhost` for the Android Capacitor shell
   and `capacitor://localhost` for iOS; include your HTTPS web frontend if
   applicable. Do not use a wildcard. Check that a preflight permits
   `X-Reso-Session` and `X-Reso-Mode` and that `/health` returns JSON reporting
   `{"status":"ok"}`.
3. In the app, go to **Settings → Backend Connection** and enter the API's
   trusted HTTPS URL. The phone's localhost is the phone, not your Mac. Native
   builds use no localhost fallback or automatic discovery feed. Save a new
   address manually if an ephemeral tunnel changes.
4. Keep API keys on the backend. Never put keys, passwords, or access tokens
   in a public build variable, URL, Gist, or native bundle. The app can send
   chat, uploaded files, and user-configured keys to the backend you select.

For an optional preconfigured backend in a manual GitHub Actions run, add
`NEXT_PUBLIC_BACKEND_URL` as a repository **variable**. It must be a trusted
HTTPS address without credentials, query, or fragment. The address is public
inside the bundle. PR builds deliberately leave it empty.

## 2. Download artifacts from a successful workflow run

Open **Actions → Verify mobile builds → Run workflow** (requires repository
workflow access). Open the completed run and download the relevant artifact:

| Artifact | What it is | Where it runs |
| --- | --- | --- |
| `reso-agent-android-debug-apk` | `reso-agent-android-debug.apk`, signed with Android's standard development key, and SHA-256 checksum | Android device or Android Emulator; for testing only |
| `reso-agent-ios-simulator-app` | ZIP of a simulator `App.app` and SHA-256 checksum | Xcode Simulator on macOS; not an iPhone IPA |

The workflow uses locked npm installs, the generated Capacitor Gradle wrapper,
and mobile checks. It does not publish releases, delete tags, publish to
stores, or upload OTA updates. New builds use bundled assets; old installed
builds are not modified.

Android: extract the artifact and install through Android Studio or
`adb install reso-agent-android-debug.apk`. Android may block sideloading based
on device policy. Since the CI debug key is not a release identity, a debug
APK from another run may not update an existing installation without using
the same key. Do not uninstall an app containing data you need just to bypass
a signature mismatch.

iOS simulator: unzip the outer artifact and internal app ZIP, boot a compatible
Xcode simulator, then run `xcrun simctl install booted App.app`.
For a **real iPhone (including iPhone 16)**, open the generated
`frontend/ios/App/App.xcworkspace` in Xcode, choose your Apple signing team,
register/provision the physical device as required, select it as destination
and run. For TestFlight or App Store distribution, use your enrolled Apple
Developer team and configured signing in Xcode. Store approval is separate.
See [Apple device distribution](https://developer.apple.com/documentation/xcode/distributing-apps-to-your-development-devices)
and [Apple distribution preparation](https://developer.apple.com/documentation/xcode/preparing-your-app-for-distribution).

## 3. Build a debug APK locally

Install Node.js 22, JDK 21 and the Android SDK in Android Studio. Configure
`ANDROID_HOME` and install platform 35 and build-tools 35.0.0. From the repo
root, on a new checkout:

```sh
cd frontend
npm ci
node scripts/check-mobile-backend.mjs
npm run build
npx --no-install cap add android
npx --no-install capacitor-assets generate --android --iconBackgroundColor '#29263a' --splashBackgroundColor '#29263a'
npx --no-install cap sync android
cd android
./gradlew assembleDebug
```

The APK is at `app/build/outputs/apk/debug/app-debug.apk`. If `android/` was
already generated, skip `cap add android`. For iOS, generate it with
`npx --no-install cap add ios` on a Mac with Xcode and CocoaPods, create native
icons with `npx --no-install capacitor-assets generate --ios`, then run
`npx --no-install cap sync ios`.

## Static web hosting remains separate

See `wrangler.toml` and `vercel.json` for the static bundle deployment. These
builds do not start the API. Existing web-only backend discovery can use a
public Gist URL via `NEXT_PUBLIC_BACKEND_CONFIG_URL`. A Gist can reroute web
traffic if edited, so enable it only if you control it. The Gist must contain
only the backend URL, never credentials. A Gist write token belongs in the
local ignored `.env` or other protected secret storage. The native app
does not read that discovery feed.
