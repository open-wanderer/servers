import { readFileSync } from "node:fs";

export const root = new URL("../", import.meta.url);
export const config = JSON.parse(readFileSync(new URL("config.json", root), "utf8"));
