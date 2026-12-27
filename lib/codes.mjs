const countryNames = { HK: "Hong Kong", MO: "Macao", TR: "Turkey" };
const languageNames = { "zh-Hant": "Chinese (Traditional)", "zh-Hans": "Chinese (Simplified)" };

const countryAliases = {
  "the netherlands": "NL",
  "czech republic": "CZ",
  "türkiye": "TR",
  "usa": "US",
  "uk": "GB",
  "great britain": "GB",
};
const languageAliases = { "chinese": "zh" };

const countryDisplay = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const languageDisplay = new Intl.DisplayNames("en", { type: "language", fallback: "none" });

// Codes that Intl can name but that are not countries.
const notCountries = new Set(["EU", "EZ", "UN", "QO", "XA", "XB", "ZZ"]);

const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const pairs = letters.flatMap((a) => letters.map((b) => a + b));

// False for replaced codes such as UK or DD, which Intl still names.
const isCurrent = (tag) => Intl.getCanonicalLocales(tag)[0] === tag;

export function countryName(code) {
  if (Object.hasOwn(countryNames, code)) return countryNames[code];
  if (!/^[A-Z]{2}$/.test(code) || notCountries.has(code) || !isCurrent(`und-${code}`)) return undefined;
  return countryDisplay.of(code);
}

export function languageName(code) {
  if (Object.hasOwn(languageNames, code)) return languageNames[code];
  if (!/^[a-z]{2,3}$/.test(code) || !isCurrent(code)) return undefined;
  return languageDisplay.of(code);
}

function lookup(codes, nameOf, aliases) {
  const byText = new Map();
  for (const code of codes) {
    const name = nameOf(code)?.toLowerCase();
    if (name && !byText.has(name)) byText.set(name, code);
  }
  for (const [alias, code] of Object.entries(aliases)) byText.set(alias, code);
  return byText;
}

const countriesByName = lookup(
  pairs,
  countryName,
  countryAliases,
);
const languagesByName = lookup(
  [...Object.keys(languageNames), ...pairs.map((p) => p.toLowerCase())],
  languageName,
  languageAliases,
);

/** Turns a code or an English name into a code. */
export function countryCode(text) {
  const value = text.trim();
  if (countryName(value.toUpperCase())) return value.toUpperCase();
  return countriesByName.get(value.toLowerCase());
}

/** Turns a code or an English name into a code. */
export function languageCode(text) {
  const value = text.trim();
  if (languageName(value)) return value;
  if (languageName(value.toLowerCase())) return value.toLowerCase();
  return languagesByName.get(value.toLowerCase());
}
