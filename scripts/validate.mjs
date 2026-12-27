import { readEntries, registryErrors } from "../lib/entry.mjs";

const errors = registryErrors();
for (const error of errors) console.error(error);
if (errors.length) process.exit(1);
console.log(`${readEntries().length} servers are valid.`);
