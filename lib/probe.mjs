import { config } from "./config.mjs";

const maxBytes = 256 * 1024;

async function readLimited(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Response too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function getJson(url, fetchImpl) {
  try {
    const response = await fetchImpl(url, {
      headers: { accept: "application/json", "user-agent": "wanderer-server-list" },
      signal: AbortSignal.timeout(10_000),
    });
    const body = await readLimited(response);
    let data = null;
    try {
      data = JSON.parse(body);
    } catch {}
    return { status: response.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

function parseVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
  return match ? match.slice(1).map(Number) : null;
}

export function isAtLeast(version, minimum) {
  const actual = parseVersion(version);
  const wanted = parseVersion(minimum);
  if (!actual) return false;
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== wanted[i]) return actual[i] > wanted[i];
  }
  return true;
}

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);

/**
 * Asks a server what it is.
 *
 * state is "up" for a wanderer server (version is null before NodeInfo was
 * added), "down" when no wanderer server answers, and "unknown" when
 * something in front of the server turned the check away.
 */
export async function probe(origin, fetchImpl = fetch) {
  const [nodeInfo, auth] = await Promise.all([
    getJson(`${origin}/.well-known/nodeinfo/2.1`, fetchImpl),
    getJson(`${origin}/api/v1/auth/oauth`, fetchImpl),
  ]);
  const data = nodeInfo.data;
  if (nodeInfo.status === 200 && data?.software?.name === "wanderer") {
    // NodeInfo of 0.21.2 always reports closed registrations.
    const disabled = auth.data?.signupDisabled;
    return {
      state: "up",
      version: typeof data.software.version === "string" ? data.software.version.slice(0, 40) : null,
      signupOpen: typeof disabled === "boolean" ? !disabled : null,
      users: count(data.usage?.users?.total),
      publicTrails: count(data.usage?.localPosts),
    };
  }
  if (nodeInfo.status === 404 && auth.status === 200 && typeof auth.data?.password?.enabled === "boolean") {
    return { state: "up", version: null, signupOpen: null, users: null, publicTrails: null };
  }
  return { state: [401, 403, 429].includes(nodeInfo.status) ? "unknown" : "down" };
}

/**
 * The activities that make up a good part of a server's own public trails,
 * most common first. Null if they could not be counted.
 */
export async function measureActivities(origin, publicTrails, fetchImpl = fetch) {
  if (publicTrails === null) return null;
  if (publicTrails < config.minimumTrailsForActivities) return [];
  const counts = [];
  // One request at a time, to go easy on small servers.
  for (const activity of config.activities) {
    const query = new URLSearchParams({
      perPage: "1",
      filter: `public=true&&author.is_local=true&&category.name="${activity}"`,
    });
    const { status, data } = await getJson(`${origin}/api/v1/trail?${query}`, fetchImpl);
    const found = count(data?.totalItems);
    if (status !== 200 || found === null) return null;
    counts.push({ activity, share: found / publicTrails });
  }
  return counts
    .filter(({ share }) => share >= config.minimumActivityShare)
    .sort((a, b) => b.share - a.share)
    .map(({ activity }) => activity);
}
