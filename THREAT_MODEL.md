# Threat model

## What is protected
Your signed-in AI sessions, your conversations and your usage history.

## Design choices
| Risk | Mitigation | What remains |
|---|---|---|
| Session theft | No `cookies` permission. The browser attaches cookies itself; the code never reads or stores them. | The code makes no requests of its own, but host permission would let a changed version make signed-in requests to the three sites, so review any code change. |
| Access to claude.ai | Only used to read the address and title of Claude chat tabs when the chat list is on. | Chrome still grants the permission when the list is off. |
| Reading chats | No content scripts. The request listener does not ask for bodies or headers; only URL, method and status are used. | The `webRequest` permission could be extended to read more in a future version. |
| Data leaving the device | No server. The extension makes no network requests. | Chrome itself and other software on the machine are out of scope. |
| Script injection from site data | Chat titles and stored values are rendered with `textContent` only. | None known. |
| Local access to history | Message timestamps (at most 30 days) and limits are stored, plus the chat list if you turn it on. **Delete my data** clears it. | Storage is not encrypted. Anyone using your Chrome profile can see usage times. |
| Supply chain | No third-party packages. | A malicious update to your own repository. |

## Websites and the dashboard
| Risk | Mitigation | What remains |
|---|---|---|
| A website asking for your data | No web page can message the extension: there is no `externally_connectable` entry and no external message listener. The dashboard is a page inside the extension and is not web accessible. | Other extensions with broad permissions are out of scope. |
| The download page | It is static, has no script and receives no data. | Anyone who can push to this repository controls the page and the download. |

Up to 0.4.0 the dashboard was a website under `devadd2105-max.github.io`. All project pages of an account share one origin, so any script on that origin could read the data.

## Recent chats (off by default)
| Risk | Mitigation | What remains |
|---|---|---|
| Titles reveal personal topics | Opt-in, 20 per service, incognito tabs skipped, switching off deletes the list. | Titles and links are stored unencrypted in your Chrome profile. |

## Not covered
A compromised computer or browser, or another extension with broad permissions.
