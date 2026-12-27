import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { languageCode, languageName, regionCode, regionName } from "../lib/codes.mjs";
import { config, root } from "../lib/config.mjs";
import { entryErrors, normalizeUrl, registryErrors } from "../lib/entry.mjs";
import { imageErrors, readImage } from "../lib/image.mjs";
import { isAtLeast, probe } from "../lib/probe.mjs";
import { compareListings, looksLikeOwnOutage, nextStatus, planFollowUp, toListing } from "../lib/status.mjs";
import { imageUrl, ownsDomain, parseForm, toEntry } from "../lib/submission.mjs";

const now = new Date("2027-01-31T00:00:00.000Z");
const daysAgo = (n) => new Date(now - n * 86_400_000).toISOString();
const up = { state: "up", version: "0.21.2", signupOpen: true, users: 3, publicTrails: 4 };

test("the registry is valid", () => assert.deepEqual(registryErrors(), []));

test("names and codes resolve", () => {
  const regions = { Germany: "DE", de: "DE", "The Netherlands": "NL", Turkey: "TR", europe: "150", World: "001", "Hong Kong": "HK", UK: "GB" };
  for (const [text, code] of Object.entries(regions)) assert.equal(regionCode(text), code, text);
  const languages = { German: "de", EN: "en", "Chinese (Traditional)": "zh-Hant", Catalan: "ca" };
  for (const [text, code] of Object.entries(languages)) assert.equal(languageCode(text), code, text);
  for (const text of ["Bavaria", "ZZ", "EU", "", "constructor"]) assert.equal(regionCode(text), undefined, text);
  assert.equal(languageCode("Klingonish"), undefined);
  assert.equal(regionName("DE"), "Germany");
  assert.equal(languageName("oc"), "Occitan");
});

test("only plain public https URLs are accepted", () => {
  assert.equal(normalizeUrl(" https://Trails.example.org/ "), "https://trails.example.org");
  for (const url of [
    "http://a.example.org", "https://127.0.0.1", "https://2130706433", "https://localhost", "https://[::1]",
    "https://nas.local", "https://a.example.org:8443", "https://a.example.org/x", "https://u:p@a.example.org", "nope",
  ]) assert.equal(normalizeUrl(url), null, url);
});

const png = (width, height, size = 100) => {
  const buffer = Buffer.alloc(size);
  Buffer.from("89504e470d0a1a0a", "hex").copy(buffer);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
};

test("images are checked for type, size and shape", () => {
  assert.deepEqual(imageErrors(png(800, 400)), []);
  assert.equal(imageErrors(png(400, 800)).length, 1);
  assert.equal(imageErrors(png(800, 400, 1024 * 1024 + 1)).length, 1);
  assert.equal(imageErrors(Buffer.from("<svg></svg>")).length, 1);
  assert.equal(readImage(Buffer.from("ffd8ffe00000", "hex")), null);
  const { extension, width } = readImage(readFileSync(new URL("images/wadezimmer.de.jpg", root)));
  assert.deepEqual([extension, width], ["jpg", 800]);
});

test("versions compare by number", () => {
  assert.ok(isAtLeast("0.21.2", "0.21.2"));
  assert.ok(isAtLeast("v0.100.0-rc.1", "0.21.2"));
  assert.ok(!isAtLeast("0.21.1", "0.21.2"));
  assert.ok(!isAtLeast("dev", "0.21.2"));
  assert.ok(!isAtLeast(null, "0.21.2"));
});

const server = (nodeInfo, auth) => async (url) => {
  const [status, body] = url.includes("nodeinfo") ? nodeInfo : auth;
  if (status === 0) throw new Error("unreachable");
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
};
const info = { software: { name: "wanderer", version: "0.21.2" }, openRegistrations: false, usage: { users: { total: 3 }, localPosts: 4 } };
const auth = { password: { enabled: true } };

test("the probe tells servers apart", async () => {
  const run = (...args) => probe("https://a.example.org", server(...args));
  assert.deepEqual(await run([200, info], [200, { ...auth, signupDisabled: false }]), up);
  assert.equal((await run([200, info], [200, { ...auth, signupDisabled: true }])).signupOpen, false);
  assert.equal((await run([200, info], [500, ""])).signupOpen, null);
  assert.deepEqual((await run([404, "<html>"], [200, auth])).version, null);
  assert.equal((await run([404, "x"], [404, "x"])).state, "down");
  assert.equal((await run([200, { software: { name: "mastodon" } }], [404, ""])).state, "down");
  assert.equal((await run([502, ""], [200, auth])).state, "down");
  assert.equal((await run([0], [0])).state, "down");
  assert.equal((await run([403, "challenge"], [403, "challenge"])).state, "unknown");
  assert.equal((await run([200, "x".repeat(300_000)], [404, ""])).state, "down");
});

test("servers are hidden and return", () => {
  const first = nextStatus(undefined, up, now);
  assert.equal(first.hidden, null);
  assert.equal(nextStatus(undefined, { ...up, version: "0.21.1" }, now).hidden, "outdated");
  assert.equal(nextStatus(undefined, { ...up, version: null }, now).hidden, "outdated");
  assert.equal(nextStatus(undefined, { state: "down" }, now).hidden, "never-seen");

  const down = (days) => nextStatus({ ...first, online: false, downSince: daysAgo(days) }, { state: "down" }, now);
  assert.equal(down(6).hidden, null);
  assert.equal(down(6).version, "0.21.2");
  assert.equal(down(7).hidden, "unreachable");
  const back = nextStatus(down(20), up, now);
  assert.deepEqual([back.hidden, back.downSince, back.daysDown], [null, null, 0]);
  assert.equal(nextStatus(first, { state: "unknown" }, now).online, true);
});

test("a failing network does not take the list down", () => {
  const previous = { a: { online: true }, b: { online: true }, c: { online: true }, d: { online: false } };
  const down = { state: "down" };
  assert.ok(looksLikeOwnOutage(previous, { a: down, b: down, c: up, d: down }));
  assert.ok(!looksLikeOwnOutage(previous, { a: down, b: up, c: up, d: down }));
});

test("follow-ups happen once per downtime", () => {
  const plan = (days, issue, removal) => planFollowUp(
    { a: { online: days === 0, daysDown: days, downSince: days ? daysAgo(days) : null } },
    issue ? { a: issue } : {}, removal ? { a: removal } : {},
  ).map((action) => action.type);
  assert.deepEqual(plan(6), []);
  assert.deepEqual(plan(7), ["open-issue"]);
  assert.deepEqual(plan(8, { open: true, createdAt: daysAgo(1) }), []);
  assert.deepEqual(plan(8, { open: false, createdAt: daysAgo(1) }), []);
  assert.deepEqual(plan(8, { open: false, createdAt: daysAgo(90) }), ["open-issue"]);
  assert.deepEqual(plan(30, { open: true, createdAt: daysAgo(23) }), ["open-removal"]);
  assert.deepEqual(plan(31, { open: true, createdAt: daysAgo(23) }, { open: false, createdAt: daysAgo(1) }), []);
  assert.deepEqual(plan(0, { open: true, number: 1, createdAt: daysAgo(3) }), ["close-issue"]);
  assert.deepEqual(plan(0, { open: false, createdAt: daysAgo(3) }), []);
});

test("listings keep the fields of released apps", () => {
  const entry = JSON.parse(readFileSync(new URL("servers/giretti.gatti.ninja.json", root), "utf8"));
  const listing = toListing(entry, nextStatus(undefined, up, now));
  assert.equal(listing.image, "/server/imgs/gatti.ninja.jpg");
  assert.deepEqual(listing.region, ["Italy"]);
  assert.deepEqual(listing.language, ["Italian"]);
  assert.deepEqual(listing.category, ["Cycling", "Motorised", "General"]);
});

test("listings are sorted by usefulness", () => {
  const listing = (name, signupOpen, demo = false) => ({ name, signupOpen, demo });
  const sorted = [listing("A demo", true, true), listing("B", false), listing("D", true), listing("C", true)].sort(compareListings);
  assert.deepEqual(sorted.map(({ name }) => name), ["C", "D", "B", "A demo"]);
});

const asset = "https://github.com/user-attachments/assets/2858a93e-bd47-48af-8360-958225dafd5d";
const body = (over = {}) => Object.entries({
  Name: "Trails", URL: "https://trails.example.org/", Description: "Two\nlines", Image: `<img src="${asset}" />`,
  Regions: "Turkey, Europe", Languages: "Turkish, en", Categories: "Hiking, Running", ...over,
}).map(([key, value]) => `### ${key}\r\n\r\n${value}`).join("\r\n\r\n");

test("a submission becomes an entry", () => {
  const { entry, errors } = toEntry(parseForm(body()), "someone");
  assert.deepEqual(errors, []);
  assert.deepEqual(entryErrors(entry), []);
  assert.deepEqual([entry.url, entry.description, entry.regions, entry.languages, entry.categories],
    ["https://trails.example.org", "Two lines", ["TR", "150"], ["tr", "en"], ["Hiking", "Running"]]);
});

test("a bad submission lists its problems", () => {
  const errorsOf = (over) => toEntry(parseForm(body(over)), "someone").errors.join("\n");
  assert.match(errorsOf({ Regions: "Bavaria" }), /Bavaria/);
  assert.match(errorsOf({ URL: "https://trails.example.org/../../x" }), /URL/);
  assert.match(errorsOf({ Name: "_No response_" }), /name is missing/);
  assert.match(errorsOf({ Image: "https://evil.example.org/x.png" }), /Upload the image/);
  assert.ok(toEntry(parseForm(""), "someone").errors.length > 3);
  assert.equal(imageUrl(`![x](${asset})`), asset);
});

test("the DNS record names the GitHub account", async () => {
  const records = (value) => async (name) => {
    assert.equal(name, "_wanderer.a.example.org");
    return [["other"], value];
  };
  assert.ok(await ownsDomain("a.example.org", "SomeOne", records(["github=", "someone"])));
  assert.ok(!await ownsDomain("a.example.org", "someone", records(["github=someone-else"])));
  assert.ok(!await ownsDomain("a.example.org", "someone", async () => { throw new Error("ENOTFOUND"); }));
});

test("the form offers the configured categories", () => {
  const form = readFileSync(new URL(".github/ISSUE_TEMPLATE/add_server.yml", root), "utf8");
  const options = [...form.split("options:")[1].matchAll(/^ {8}- (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(options, config.categories);
  assert.ok(form.includes(`wanderer ${config.minimumVersion} or newer`));
});
