import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// lib/ imports resolve via test/setup.mjs, which `npm test` loads first.
import { sectionIntroFile } from "../lib/section-intro.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "markline-section-intro-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
function sections(...files: string[]): string {
  const dir = path.join(tmp, String(n++));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), "Intro.");
  return dir;
}

test("an accented tag's intro is the file named like its page", () => {
  const dir = sections("creditos-y-saldo.mdx");
  const warnings: string[] = [];
  assert.equal(sectionIntroFile(dir, "Créditos y Saldo", (m) => warnings.push(m)), path.join(dir, "creditos-y-saldo.mdx"));
  assert.deepEqual(warnings, []);
});

test("an intro by the old name still loads, with a warning to rename it, said once", () => {
  const dir = sections("cr-ditos-y-saldo.mdx");
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  assert.equal(sectionIntroFile(dir, "Créditos y Saldo", warn), path.join(dir, "cr-ditos-y-saldo.mdx"));
  assert.equal(sectionIntroFile(dir, "Créditos y Saldo", warn), path.join(dir, "cr-ditos-y-saldo.mdx"));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /cr-ditos-y-saldo\.mdx is the intro for the tag "Créditos y Saldo" by its old name; rename it to creditos-y-saldo\.mdx\./);
});

test("the new name wins over the old one, and a tag without accents has one name", () => {
  const both = sections("creditos-y-saldo.mdx", "cr-ditos-y-saldo.mdx");
  const warnings: string[] = [];
  assert.equal(sectionIntroFile(both, "Créditos y Saldo", (m) => warnings.push(m)), path.join(both, "creditos-y-saldo.mdx"));
  assert.equal(sectionIntroFile(sections("billing-invoices.mdx"), "billing/invoices", (m) => warnings.push(m))?.endsWith("billing-invoices.mdx"), true);
  assert.equal(sectionIntroFile(sections(), "billing/invoices", (m) => warnings.push(m)), null);
  assert.deepEqual(warnings, []);
});
