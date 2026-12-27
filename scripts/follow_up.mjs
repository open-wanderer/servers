// Opens and closes issues for unreachable servers and proposes removals.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { config, root } from "../lib/config.mjs";
import { readEntries } from "../lib/entry.mjs";
import { planFollowUp } from "../lib/status.mjs";

const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8", cwd: root });
const json = (...args) => JSON.parse(run("gh", ...args));

const { servers } = JSON.parse(readFileSync(new URL("dist/server/status.json", root), "utf8"));
const entries = Object.fromEntries(readEntries().map(({ id, entry }) => [id, entry]));

const titlePrefix = "Unreachable: ";
const removalPrefix = "remove/";

// gh lists the newest first.
function newestById(items, idOf) {
  const byId = {};
  for (const item of items) {
    byId[idOf(item)] ??= { number: item.number, open: item.state === "OPEN", createdAt: item.createdAt };
  }
  return byId;
}

const issues = newestById(
  json("issue", "list", "--label", "unreachable", "--state", "all", "--limit", "1000", "--json", "number,title,state,createdAt"),
  (issue) => issue.title.slice(titlePrefix.length),
);
const removals = newestById(
  json("pr", "list", "--state", "all", "--limit", "1000", "--json", "number,headRefName,state,createdAt")
    .filter((pr) => pr.headRefName.startsWith(removalPrefix)),
  (pr) => pr.headRefName.slice(removalPrefix.length),
);

for (const { type, id, number } of planFollowUp(servers, issues, removals)) {
  const { url, image, maintainers } = entries[id];
  console.log(type, id);
  if (type === "open-issue") {
    const mentions = maintainers.map((login) => `@${login}`).join(" ");
    run("gh", "issue", "create", "--label", "unreachable", "--title", `${titlePrefix}${id}`, "--body",
      `${mentions} ${url} has not answered for ${servers[id].daysDown} days and is no longer shown in the server list. `
      + `It returns by itself once it is back online. After ${config.removeAfterDays} days its entry will be removed.`);
  } else if (type === "close-issue") {
    run("gh", "issue", "close", String(number), "--comment", "The server answers again.");
  } else {
    const branch = `${removalPrefix}${id}`;
    run("git", "switch", "--quiet", "--force-create", branch, "origin/main");
    run("git", "rm", "--quiet", `servers/${id}.json`, `images/${image}`);
    run("git", "commit", "--quiet", "-m", `Remove ${id}`);
    run("git", "push", "--quiet", "--force", "origin", branch);
    run("gh", "pr", "create", "--base", "main", "--head", branch, "--title", `Remove ${id}`,
      "--body", `${url} has not answered for ${servers[id].daysDown} days.`);
  }
}
