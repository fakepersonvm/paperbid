import { test } from "node:test";
import assert from "node:assert/strict";
import { accountZoneLabel, displayZone, fromZonedInput, setDisplayZone, toZonedDate, toZonedInput, wallDate, zoneAbbrev } from "./display-zone.ts";
import { fmtDate, fmtDateTime, fromLocalInput, toLocalInput } from "../meta/create/format.ts";
import { billingDay, billingMonth, gBillingDate, gBillingDateTime, gDateTime } from "../../components/google/create/lib/format.ts";
import { google } from "@paperbid/engine";

test("timestamps format in the display (account) zone; calendar dates stay as they are", () => {
  setDisplayZone("America/Chicago");
  assert.equal(displayZone(), "America/Chicago");
  assert.equal(toZonedDate("2026-12-01T03:00:00.000Z"), "2026-11-30", "9 PM on Nov 30 in Chicago");
  assert.equal(toZonedDate("2026-12-01"), "2026-12-01");
  assert.equal(fmtDateTime("2026-12-01T03:00:00.000Z"), "Nov 30, 2026, 9:00 PM");
  assert.equal(fmtDate("2026-12-01"), "Dec 1, 2026");
  assert.equal(gDateTime("2026-12-01T15:00:00.000Z"), "Dec 1, 2026, 9:00 AM");
  assert.equal(wallDate("2026-07-01T12:00:00.000Z").toISOString(), "2026-07-01T07:00:00.000Z");
  assert.equal(zoneAbbrev("2026-07-01T12:00:00.000Z"), "CDT");
  setDisplayZone(null);
  assert.equal(displayZone(), "UTC");
});

test("datetime-local inputs round-trip account time to UTC instants, DST included", () => {
  setDisplayZone("America/Los_Angeles");
  assert.equal(toLocalInput("2026-12-01T17:00:00.000Z"), "2026-12-01T09:00");
  assert.equal(fromLocalInput("2026-12-01T09:00"), "2026-12-01T17:00:00.000Z");
  assert.equal(fromZonedInput("2027-07-01T09:00"), "2027-07-01T16:00:00.000Z", "PDT is UTC-7");
  assert.equal(toZonedInput(null), "");
  assert.equal(fromLocalInput(""), null);
  setDisplayZone("UTC");
});

test("account time zone labels: migrated legacy Etc/UTC accounts read as UTC, offsets follow DST at the sim clock", () => {
  assert.equal(accountZoneLabel("Etc/UTC", "2026-12-01T00:00:00.000Z"), "(GMT+00:00) UTC");
  assert.equal(accountZoneLabel("UTC", "2026-12-01T00:00:00.000Z"), "(GMT+00:00) UTC");
  assert.equal(accountZoneLabel(undefined, null), "(GMT+00:00) UTC");
  assert.equal(accountZoneLabel("America/Chicago", "2026-12-01T00:00:00.000Z"), "(GMT-06:00) America/Chicago");
  assert.equal(accountZoneLabel("America/Chicago", "2026-07-01T00:00:00.000Z"), "(GMT-05:00) America/Chicago");
});

test("Google billing pages use Pacific time whatever the account zone (answer 17006726)", () => {
  const PT = google.googleSpec.BILLING_TIME_ZONE;
  assert.equal(PT, "America/Los_Angeles");
  setDisplayZone("America/New_York");
  // 05:00 UTC on Dec 1 is still Nov 30 in Pacific time, though the account (New York) is already on Dec 1.
  const at = "2026-12-01T05:00:00.000Z";
  assert.equal(toZonedDate(at), "2026-12-01");
  assert.equal(billingDay(at, PT), "2026-11-30");
  assert.equal(billingMonth(at, PT), "2026-11", "the transaction belongs to November's statement");
  assert.equal(gBillingDate(at, PT), "Nov 30, 2026");
  assert.equal(gBillingDateTime(at, PT), "Nov 30, 2026, 9:00 PM PST");
  assert.equal(gBillingDateTime("2027-07-01T05:00:00.000Z", PT), "Jun 30, 2027, 10:00 PM PDT");
  assert.equal(gBillingDate("2026-12-15", PT), "Dec 15, 2026", "plain dates stay as they are");
  setDisplayZone("UTC");
});
