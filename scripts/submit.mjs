// Validates an "Add a server" issue and writes the entry, or explains what is
// missing. Everything in the issue is untrusted input.
import { resolveTxt } from "node:dns/promises";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { config, root } from "../lib/config.mjs";
import { idOf } from "../lib/entry.mjs";
import { imageErrors, maxImageBytes, readImage } from "../lib/image.mjs";
import { isAtLeast, probe } from "../lib/probe.mjs";
import { imageUrl, ownsDomain, parseForm, recordName, toEntry } from "../lib/submission.mjs";

const { action, label, issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const login = issue.user.login;
// The label counts only for the text it was added to. An edit starts over.
const ownershipConfirmed = action === "labeled" && label?.name === "ownership-verified";

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    chunks.push(chunk);
    if (size > maxImageBytes) break;
  }
  return Buffer.concat(chunks);
}

function finish(id, message) {
  writeFileSync(process.env.COMMENT_FILE, `${message}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `id=${id}\n`);
}

const form = parseForm(issue.body ?? "");
const { entry, errors } = toEntry(form, login);

let image = null;
if (!errors.length) {
  const id = idOf(entry);
  const [result, owned, buffer] = await Promise.all([
    probe(entry.url),
    ownershipConfirmed || ownsDomain(id, login, resolveTxt),
    download(imageUrl(form.image)).catch(() => null),
  ]);

  if (result.state !== "up") {
    errors.push("No wanderer server answered at this URL.");
  } else if (!isAtLeast(result.version, config.minimumVersion)) {
    errors.push(`The server must run wanderer ${config.minimumVersion} or newer.`);
  }
  if (!owned) {
    errors.push(`Add a DNS TXT record for \`${recordName(id)}\` with the value \`github=${login}\` to show that the domain is yours.`);
  }
  image = buffer;
  errors.push(...(buffer ? imageErrors(buffer) : ["The image could not be downloaded."]));
}

if (errors.length) {
  finish("", [
    "Thanks for your submission. Something still needs to change before the server can be listed:",
    "",
    ...errors.map((error) => `- ${error}`),
    "",
    "Edit the issue to have it checked again.",
  ].join("\n"));
} else {
  const id = idOf(entry);
  const file = new URL(`servers/${id}.json`, root);
  if (existsSync(file)) {
    const current = JSON.parse(readFileSync(file, "utf8"));
    rmSync(new URL(`images/${current.image}`, root), { force: true });
    entry.maintainers = [...new Set([...current.maintainers, login])].slice(0, 5);
    if (current.demo) entry.demo = true;
  }
  entry.image = `${id}.${readImage(image).extension}`;
  writeFileSync(new URL(`images/${entry.image}`, root), image);
  writeFileSync(file, `${JSON.stringify(entry, null, 2)}\n`);
  finish(id, "Thanks, all checks passed. A maintainer will review the entry.");
}
