import { existsSync, readFileSync, readdirSync } from "node:fs";
import { isIP } from "node:net";
import { root } from "./config.mjs";
import { countryName, languageName } from "./codes.mjs";
import { imageErrors } from "./image.mjs";

const fields = ["name", "url", "description", "image", "countries", "languages", "maintainers", "demo"];

/** Returns the origin of a public https URL without a path, or null. */
export function normalizeUrl(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const isPublicHost = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(url.hostname)
    && !isIP(url.hostname)
    && !/\.(local|localhost|internal|lan|home|test|invalid|example|onion)$/.test(url.hostname);
  const isPlain = url.protocol === "https:" && !url.port && !url.username && !url.password
    && url.pathname === "/" && !url.search && !url.hash;
  return isPublicHost && isPlain ? url.origin : null;
}

export function entryErrors(entry) {
  const errors = [];
  const text = (key, max) => {
    const value = entry[key];
    if (typeof value !== "string" || !value.trim()) errors.push(`The ${key} is missing.`);
    else if (value.length > max) errors.push(`The ${key} must be at most ${max} characters long.`);
    else if (/[\u0000-\u001f\u007f]/.test(value)) errors.push(`The ${key} must be a single line.`);
  };
  const list = (key, min, max, isKnown) => {
    const value = entry[key];
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      errors.push(min ? `Enter between ${min} and ${max} ${key}.` : `Enter at most ${max} ${key}.`);
    } else if (new Set(value).size !== value.length || !value.every((v) => typeof v === "string" && isKnown(v))) {
      errors.push(`The ${key} contain an unknown or repeated value.`);
    }
  };

  text("name", 60);
  text("description", 300);
  if (typeof entry.url !== "string" || normalizeUrl(entry.url) !== entry.url) {
    errors.push("The URL must look like https://trails.example.org, without a path or port.");
  }
  if (!/^[a-z0-9.-]+\.(png|jpg)$/.test(entry.image ?? "")) errors.push("The image file name is invalid.");
  // No countries means that the server is for everyone.
  list("countries", 0, 3, countryName);
  list("languages", 1, 3, languageName);
  list("maintainers", 1, 5, (v) => /^[A-Za-z0-9-]{1,39}$/.test(v));
  if ("demo" in entry && entry.demo !== true) errors.push("The demo field can only be true.");
  for (const key of Object.keys(entry)) {
    if (!fields.includes(key)) errors.push(`Unknown field ${key}.`);
  }
  return errors;
}

export function idOf(entry) {
  return new URL(entry.url).hostname;
}

export function readEntries() {
  return readdirSync(new URL("servers/", root))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({
      id: file.slice(0, -".json".length),
      entry: JSON.parse(readFileSync(new URL(`servers/${file}`, root), "utf8")),
    }));
}

export function registryErrors() {
  const errors = [];
  const entries = readEntries();
  for (const { id, entry } of entries) {
    const found = entryErrors(entry);
    if (!found.length && idOf(entry) !== id) found.push("The file name must be the host name of the URL.");
    if (!found.length) {
      const file = new URL(`images/${entry.image}`, root);
      found.push(...(existsSync(file) ? imageErrors(readFileSync(file)) : ["The image file is missing."]));
    }
    errors.push(...found.map((error) => `${id}: ${error}`));
  }
  const used = new Set(entries.map(({ entry }) => entry.image));
  for (const file of readdirSync(new URL("images/", root))) {
    if (!used.has(file)) errors.push(`images/${file} is not used.`);
  }
  return errors;
}
