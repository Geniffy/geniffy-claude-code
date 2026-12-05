// The check of skills (and of attempts that did not work) against the code on disk lives in skills.mjs, the same file
// in every Geniffy add-on. This name stays for whatever still imports it.
export { checkSkills, missingOnDisk, repoRoot } from "./skills.mjs";
