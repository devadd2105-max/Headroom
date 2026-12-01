# Headroom

A Chrome extension that counts the AI messages you send and compares them with limits you set. No server, no analytics, no dependencies.

| Service | What you see | Source |
|---|---|---|
| Claude | A link to Claude's own usage page | Not read by Headroom |
| ChatGPT | Messages sent, daily history, estimate against your own limit | Counted in this browser |
| Gemini | Same as ChatGPT | Counted in this browser |

Version 0.4.0 stopped reading Claude's usage automatically, because Anthropic's consumer terms restrict automated access.

## Dashboard
Click the Headroom icon, then **Open dashboard**. It is a page inside the extension. Until 0.4.0 the dashboard was a website, but other pages on the same `github.io` address could read its data, so 0.5.0 moved it. <https://devadd2105-max.github.io/Headroom/> is now only the download and install page and receives no data.

## Recent chats (optional)
Off by default. Tick **Keep a list of recent chats** in the popup and Headroom saves the title, link and time of chats you open in this Chrome profile, up to 20 per service. It does not read messages or fetch your history. Chats you only use on other devices do not appear.

## Install
1. Unzip, then open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.
4. Open Headroom and set a limit for ChatGPT and Gemini.

To update, replace the files in that folder and press the reload arrow on Headroom in `chrome://extensions`.

## Limitations
- Counting relies on how each website sends messages, which can change without notice. This broke Gemini counting once already. Check each service's terms before relying on or sharing this.
- ChatGPT and Gemini numbers are estimates. Messages sent from phones, apps or other browsers are not counted, and counting starts at install.
- Real limits can differ by model and demand. A single limit per service is a simplification.
- Regenerated replies may count as messages.
- A chat name is saved after the page has been still for about a second and a half. A site that changed its title much earlier than its address could still mislabel a chat.

## Tests
`npm test` (Node 18 or newer) covers the calculations. `python3 test/browser.py` (needs Playwright with Chromium) loads the extension and checks the pages against stand-in sites. See [THREAT_MODEL.md](THREAT_MODEL.md).
