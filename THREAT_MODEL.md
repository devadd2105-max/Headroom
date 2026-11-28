# Threat model

## What is protected
Your signed-in AI sessions, your conversations and your usage history.

## Design choices
| Risk | Mitigation | What remains |
|---|---|---|
| Session theft | No `cookies` permission. The browser attaches cookies itself; the code never reads or stores them. | Host permission still lets the extension make signed-in requests to the three sites, so review any code change. |
| Reading chats | No content scripts. The request listener does not ask for bodies or headers; only URL, method and status are used. | The `webRequest` permission could be extended to read more in a future version. |
| Data leaving the device | No server. The only requests the code makes are GETs to claude.ai. | Chrome itself and other software on the machine are out of scope. |
| Script injection from site data | Rendered with `textContent` only. The organisation id is validated before it goes into a URL. | None known. |
| Local access to history | Only timestamps, percentages and limits are stored, for at most 30 days of messages. **Delete my data** clears it. | Storage is not encrypted. Anyone using your Chrome profile can see usage times. |
| Supply chain | No third-party packages. | A malicious update to your own repository. |

## Not covered
A compromised computer or browser, or another extension with broad permissions.
