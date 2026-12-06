# Device Desk and operations

Device Desk is a browser-local, read-only workspace for files you deliberately select. It is not a background desktop agent.

## Work with files

1. Open **Device Desk** or go to **Settings → Device Access**. Reso starts without access to your files.
2. Use the browser picker to choose a project folder or individual files. Browser support for a native folder picker varies; the file picker is available as a fallback.
3. Choose a listed file to read its preview. Only supported text files within the limits are shown. Hidden files, common credential filenames, and unsupported files are excluded as a precaution; still choose only files you intend to open.
4. Copy a preview explicitly if you want to use it elsewhere. Select **Disconnect** to clear the list, previews, and in-tab action history, or close the tab. Browser-managed permissions can also be cleared in the browser’s site settings.

No selected file, preview, or audit history is uploaded, saved to a Reso server, or automatically sent to a model. Nothing on this page can run a shell command, change files, automate other apps, or grant remote access. The Device Desk production route blocks off-site subresource requests as a second layer of protection on the supplied Vercel and Docker frontend configurations.

## Check the API

In **Settings → Diagnostics**, use the explicit check to see whether the API is reachable and what the deployment has configured. A locally saved model selection is not proof a provider is reachable. For a real provider round trip, test a credential through **Settings → API Keys → Verify & Activate**.

For operators:

```sh
curl -i http://127.0.0.1:8000/health
curl -i http://127.0.0.1:8000/health/status
```

- `/health` is liveness. The passive `/health/status` check does not send a request to an identity or model provider. In company mode it also checks company storage readiness and model configuration, not actual model uptime.
- In strict company mode, `/health/ready` uses the passive readiness check. The legacy local `/health/ready` endpoint can call the embedding and model providers and should not be used for frequent monitoring.
- The API image uses `PORT` when set. The normal Docker health probe uses liveness; the company Compose file checks passive readiness. When deploying, put both the web app and API behind HTTPS and serve only the intended frontend origins.

Device Desk is separate from the [company deployment](company-mode.md), which persists approved company documents on its backend.
