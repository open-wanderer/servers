# wanderer server list

The public [wanderer](https://github.com/open-wanderer/wanderer) servers shown on [wanderer.to/servers](https://wanderer.to/servers) and in the app.

## List your server

Your server must run wanderer 0.21.2 or newer and be reachable over HTTPS.

1. Add a DNS TXT record that names your GitHub account. For `https://trails.example.org`:

   | Name | Value |
   | --- | --- |
   | `_wanderer.trails.example.org` | `github=your-github-name` |

2. Open an issue with the **Add or update a server** form.
3. If something is missing, a comment tells you what. Edit the issue to have it checked again.

A maintainer then reviews the entry. To change it later, fill in the form again. To remove your server, open a normal issue.

## What happens after that

Every server is checked once a day for its version, whether signup is open, and its number of users and public trails.

Activities are measured, not entered: the list shows those that make up at least 15% of the public trails created on the server. A server with fewer than 20 public trails shows none.

- A server older than 0.21.2 is not listed. It appears by itself after an update.
- A server that has not answered for 7 days is hidden, and its operator is mentioned in an issue. It returns by itself once it is back online.
- After 30 days a pull request proposes to remove the entry.

## For maintainers

| Path | Content |
| --- | --- |
| `servers/<host>.json` | One entry per server, with ISO country and language codes. No countries means that it is for everyone |
| | `"demo": true` marks a server whose data is reset. It is sorted last and labeled as a test server. |
| `images/` | Banners |
| `config.json` | Minimum version, time limits and measured activities |

- If an operator cannot set a DNS record, confirm the ownership another way and add the label `ownership-verified`. It counts only for the current text of the issue. After an edit, remove it and add it again.
- When you change the minimum version, change the form in `.github/ISSUE_TEMPLATE` too. The minimum version matches `kMinimumServerVersion` in the app.

Published files:

- `server/servers.json`: the listed servers
- `server/status.json`: the state of every entry, and why it is hidden
- `server/imgs/`: the banners

Run it locally with Node.js 22. There is nothing to install.

```sh
npm test
npm run validate
npm run check   # checks the live servers and writes dist/
```

### Repository setup

1. Set the source of GitHub Pages to GitHub Actions.
2. Allow GitHub Actions to create pull requests.
3. Create the labels `server`, `unreachable` and `ownership-verified`.
