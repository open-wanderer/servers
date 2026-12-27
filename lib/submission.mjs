import { config } from "./config.mjs";
import { languageCode, regionCode } from "./codes.mjs";
import { entryErrors, normalizeUrl } from "./entry.mjs";

const headings = {
  "Name": "name",
  "URL": "url",
  "Description": "description",
  "Image": "image",
  "Regions": "regions",
  "Languages": "languages",
  "Categories": "categories",
};

export function parseForm(body) {
  const form = {};
  for (const section of `\n${body.replaceAll("\r\n", "\n")}`.split("\n### ").slice(1)) {
    const [heading, ...rest] = section.split("\n");
    const key = headings[heading.trim()];
    const value = rest.join("\n").trim();
    if (key && !(key in form)) form[key] = value === "_No response_" ? "" : value;
  }
  return form;
}

/** Only files uploaded to GitHub, so that nothing else gets fetched. */
export function imageUrl(text) {
  const match = /https:\/\/(?:github\.com\/user-attachments\/assets\/[0-9a-f-]+|user-images\.githubusercontent\.com\/[\w./-]+)/.exec(text ?? "");
  return match?.[0] ?? null;
}

const split = (text) => (text ?? "").split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
const quote = (text) => `\`${text.replace(/[`\s]+/g, " ").slice(0, 60)}\``;

/** Turns a form into a registry entry without its image extension. */
export function toEntry(form, login) {
  const errors = [];
  const codes = (key, toCode) => [...new Set(split(form[key]).flatMap((value) => {
    const code = toCode(value);
    if (!code) errors.push(`${quote(value)} under ${key} is not a known name or code.`);
    return code ?? [];
  }))];

  const url = normalizeUrl(form.url ?? "");
  const entry = {
    name: form.name ?? "",
    url: url ?? "",
    description: (form.description ?? "").replace(/\s+/g, " "),
    image: `${url ? new URL(url).hostname : "unknown"}.png`,
    regions: codes("regions", regionCode),
    languages: codes("languages", languageCode),
    categories: split(form.categories).filter((v) => config.categories.includes(v)),
    maintainers: [login],
  };
  errors.push(...entryErrors(entry));
  if (!imageUrl(form.image)) errors.push("Upload the image by dragging it into the Image field.");
  return { entry, errors };
}

export const recordName = (host) => `_wanderer.${host}`;

export async function ownsDomain(host, login, resolveTxt) {
  try {
    const records = await resolveTxt(recordName(host));
    return records.some((parts) => parts.join("").trim().toLowerCase() === `github=${login}`.toLowerCase());
  } catch {
    return false;
  }
}
