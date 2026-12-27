import { config } from "./config.mjs";
import { countryName, languageName } from "./codes.mjs";
import { isAtLeast } from "./probe.mjs";

const day = 24 * 60 * 60 * 1000;

const never = {
  online: null,
  lastSeen: null,
  downSince: null,
  version: null,
  signupOpen: null,
  users: null,
  publicTrails: null,
  activities: [],
};

/** Merges a probe result into the status of the previous run. */
export function nextStatus(previous, result, now) {
  const before = { ...never, ...previous };
  const lastChecked = now.toISOString();
  let next;
  if (result.state === "up") {
    const { state, ...facts } = result;
    next = { ...before, ...facts, online: true, lastSeen: lastChecked, downSince: null, lastChecked };
  } else if (result.state === "down") {
    next = { ...before, online: false, downSince: before.downSince ?? lastChecked, lastChecked };
  } else {
    next = { ...before, lastChecked };
  }
  next.daysDown = next.downSince ? Math.floor((now - new Date(next.downSince)) / day) : 0;
  next.hidden = hiddenReason(next);
  return next;
}

function hiddenReason(status) {
  if (!status.lastSeen) return "never-seen";
  if (!isAtLeast(status.version, config.minimumVersion)) return "outdated";
  if (status.daysDown >= config.hideAfterDays) return "unreachable";
  return null;
}

/**
 * The public shape. Released apps read the fields up to category. The region
 * is "World" for a server that is for everyone.
 */
export function toListing(entry, status) {
  return {
    name: entry.name,
    url: entry.url,
    description: entry.description,
    image: `/server/imgs/${entry.image}`,
    region: entry.countries.length ? entry.countries.map(countryName) : ["World"],
    language: entry.languages.map(languageName),
    category: status.activities,
    online: status.online,
    lastSeen: status.lastSeen,
    version: status.version,
    signupOpen: status.signupOpen,
    users: status.users,
    publicTrails: status.publicTrails,
    demo: entry.demo === true,
  };
}

/** Open signup first, demo servers last, then by name. */
export function compareListings(a, b) {
  return Number(a.demo) - Number(b.demo)
    || Number(b.signupOpen === true) - Number(a.signupOpen === true)
    || a.name.localeCompare(b.name, "en");
}

/**
 * Whether so many servers went down at once that the network of the check
 * is the more likely cause.
 */
export function looksLikeOwnOutage(previous, results) {
  const wasUp = Object.keys(results).filter((id) => previous[id]?.online);
  const wentDown = wasUp.filter((id) => results[id].state === "down");
  return wasUp.length >= 3 && wentDown.length > wasUp.length / 2;
}

/**
 * Decides which issues and removal PRs the current status calls for.
 * issues and removals hold the newest one per server. One that a maintainer
 * closed during the current downtime is not opened again.
 */
export function planFollowUp(servers, issues, removals) {
  const actions = [];
  for (const [id, status] of Object.entries(servers)) {
    const isHandled = (item) => item && (item.open || item.createdAt >= status.downSince);
    const issue = issues[id];
    if (status.daysDown >= config.hideAfterDays && !isHandled(issue)) actions.push({ type: "open-issue", id });
    if (status.online && issue?.open) actions.push({ type: "close-issue", id, number: issue.number });
    if (status.daysDown >= config.removeAfterDays && !isHandled(removals[id])) {
      actions.push({ type: "open-removal", id });
    }
  }
  return actions;
}
