// Checks every server and writes the files to publish to dist/.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { config, root } from "../lib/config.mjs";
import { readEntries, registryErrors } from "../lib/entry.mjs";
import { isAtLeast, measureActivities, probe } from "../lib/probe.mjs";
import { compareListings, looksLikeOwnOutage, nextStatus, toListing } from "../lib/status.mjs";

// The published status holds how long a server has been down. Starting over
// after a failed download would lose that, so only a 404 counts as empty.
async function previousServers() {
  const response = await fetch(config.statusUrl, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (response.status === 404) {
    console.warn("No published status yet, starting from scratch.");
    return {};
  }
  if (!response.ok) throw new Error(`Reading the published status failed with ${response.status}.`);
  return (await response.json()).servers;
}

const errors = registryErrors();
if (errors.length) throw new Error(errors.join("\n"));

const entries = readEntries();
const previous = await previousServers();

const results = {};
await Promise.all(entries.map(async ({ id, entry }) => {
  results[id] = await probe(entry.url);
  if (results[id].state === "down") {
    await sleep(5_000);
    results[id] = await probe(entry.url);
  }
  const { state, version, publicTrails } = results[id];
  if (state === "up" && isAtLeast(version, config.minimumVersion)) {
    const activities = await measureActivities(entry.url, publicTrails);
    if (activities) results[id].activities = activities;
    else console.warn(`Counting the activities of ${id} failed, keeping the previous ones.`);
  }
}));
if (looksLikeOwnOutage(previous, results)) {
  throw new Error("Most servers went down at once. Not publishing this result.");
}

const now = new Date();
const servers = {};
for (const { id } of entries) servers[id] = nextStatus(previous[id], results[id], now);

const listings = entries
  .filter(({ id }) => !servers[id].hidden)
  .map(({ id, entry }) => toListing(entry, servers[id]))
  .sort(compareListings);

const dist = new URL("dist/server/", root);
rmSync(new URL("dist/", root), { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(new URL("images/", root), new URL("imgs/", dist), { recursive: true });
writeFileSync(new URL("servers.json", dist), JSON.stringify(listings, null, 2));
writeFileSync(new URL("status.json", dist), JSON.stringify({ checkedAt: now.toISOString(), servers }, null, 2));

for (const [id, s] of Object.entries(servers)) {
  console.log(`${s.hidden ? "hidden" : "listed"}  ${id}  ${s.version ?? "no version"}  ${s.hidden ?? s.activities.join(", ")}`);
}
console.log(`${listings.length} of ${entries.length} servers listed.`);
