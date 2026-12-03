// Run: node --test apps/web/src/lib/meta/csv.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell, toCsv } from "./csv.ts";

test("Meta CSV downloads neutralize spreadsheet formulas in text cells only", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://x\")"), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell("+1 555 0100 call me"), "'+1 555 0100 call me");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\tcmd"), "'\tcmd");
  assert.equal(csvCell("-12.5"), "-12.5");
  assert.equal(csvCell("+15%"), "+15%");
  assert.equal(csvCell(-12.5), "-12.5");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell("Smith, Jo"), '"Smith, Jo"');
  assert.equal(toCsv([["Name", "Email"], ["=1+1", "jo@example.com"]]), "Name,Email\n'=1+1,jo@example.com");
});
