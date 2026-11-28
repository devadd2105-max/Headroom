# Headroom

A Chrome extension that shows how much AI usage you have left. No server, no analytics, no dependencies.

| Service | What you see | Source |
|---|---|---|
| Claude (paid plan) | % used and left, reset countdown, pace forecast | The endpoint behind claude.ai's usage page |
| ChatGPT | Messages sent, daily history, estimate against your own limit | Counted in this browser |
| Gemini | Same as ChatGPT | Counted in this browser |

## Dashboard
<https://devadd2105-max.github.io/Headroom/> shows the data your extension has collected. The page asks the extension directly inside your browser; nothing is uploaded. It only shows figures in the Chrome profile where Headroom is installed.

## Recent chats (optional)
Off by default. Tick **Keep a list of recent chats** in the popup and Headroom saves the title, link and time of chats you open in this Chrome profile, up to 20 per service. It does not read messages or fetch your history. Chats you only use on other devices do not appear.

## Install
1. Unzip, then open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.
4. Sign in at claude.ai, open Headroom and press **Refresh**.

## Limitations
- The Claude endpoint is undocumented and can change without notice. Check each service's terms before relying on or sharing this.
- ChatGPT and Gemini numbers are estimates. Messages sent from phones, apps or other browsers are not counted, and counting starts at install.
- Real limits can differ by model and demand. A single limit per service is a simplification.
- Regenerated replies may count as messages.

## Tests
`npm test` (Node 18 or newer). See [THREAT_MODEL.md](THREAT_MODEL.md).
