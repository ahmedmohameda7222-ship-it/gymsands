import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { canonicalDiaryHref, createDiaryReadAuthority } from "../components/nutrition/diary/diary-read-authority.ts";

const A = "2026-12-13";
const B = "2026-12-14";

function fixture() {
  const requests = [];
  const events = [];
  const authority = createDiaryReadAuthority((url, init) => new Promise((resolve, reject) => {
    requests.push({ url, init, resolve, reject });
  }));
  const publish = (event) => events.push(event);
  const respond = (index, date) => requests[index].resolve(new Response(JSON.stringify({ date }), { status: 200 }));
  const loaded = () => events.filter((event) => event.status === "loaded").map((event) => event.projection.date);
  return { authority, requests, events, publish, respond, loaded };
}

test("date switch cancels the previous read and ignores its late success", async () => {
  const { authority, requests, publish, respond, loaded } = fixture();
  authority.activate(A, "token-a");
  const old = authority.read(A, publish);
  authority.activate(B, "token-a");
  const current = authority.read(B, publish);
  assert.equal(requests[0].init.signal.aborted, true);
  respond(1, B); await current;
  respond(0, A); await old;
  assert.deepEqual(loaded(), [B]);
});

test("same-date background reads coalesce and a confirmed mutation supersedes them", async () => {
  const { authority, requests, publish, respond, loaded } = fixture();
  authority.activate(A, "token-a");
  const before = authority.read(A, publish);
  assert.equal(authority.read(A, publish), before);
  assert.equal(requests.length, 1);
  const after = authority.read(A, publish, true);
  assert.equal(requests[0].init.signal.aborted, true);
  assert.equal(requests.length, 2);
  respond(0, A); await before;
  assert.deepEqual(loaded(), []);
  respond(1, A); await after;
  assert.deepEqual(loaded(), [A]);
});

test("obsolete errors never replace a newer read or end its loading state", async () => {
  const { authority, requests, events, publish, respond } = fixture();
  authority.activate(A, "token-a");
  const old = authority.read(A, publish);
  authority.activate(B, "token-a");
  const current = authority.read(B, publish);
  requests[0].reject(new Error("old error")); await old;
  assert.deepEqual(events.map((event) => [event.date, event.status]), [[A, "loading"], [B, "loading"]]);
  respond(1, B); await current;
  assert.equal(events.at(-1).status, "loaded");
});

test("token rotation and deactivation reject old data and old-scope reloads", async () => {
  const { authority, requests, events, publish, respond, loaded } = fixture();
  authority.activate(A, "token-a");
  const old = authority.read(A, publish);
  authority.activate(A, "token-b");
  const current = authority.read(A, publish);
  assert.equal(requests[0].init.signal.aborted, true);
  assert.equal(requests[1].init.headers.Authorization, "Bearer token-b");
  assert.equal(requests[1].init.cache, "no-store");
  authority.deactivate();
  assert.equal(requests[1].init.signal.aborted, true);
  respond(0, A); respond(1, A); await Promise.all([old, current]);
  assert.deepEqual(loaded(), []);
  const count = events.length;
  await authority.read(A, publish, true);
  assert.equal(events.length, count);
  assert.equal(requests.length, 2);
});

test("a previous date mutation may reload only its current active date", async () => {
  const { authority, requests, publish, respond } = fixture();
  authority.activate(B, "token-b");
  await authority.read(A, publish, true);
  assert.equal(requests.length, 0);
  authority.activate(A, "token-b");
  const read = authority.read(A, publish, true);
  assert.equal(requests[0].init.headers.Authorization, "Bearer token-b");
  respond(0, A); await read;
});

test("wrong-date and unauthenticated responses are never published", async () => {
  const { authority, requests, events, publish, respond, loaded } = fixture();
  authority.activate(A, undefined);
  await authority.read(A, publish);
  assert.equal(requests.length, 0);
  authority.activate(A, "token-a");
  const current = authority.read(A, publish);
  respond(0, B); await current;
  assert.deepEqual(loaded(), []);
  assert.equal(events.at(-1).status, "failed");
});

test("canonical date preserves planned occurrence and other query parameters", () => {
  const url = new URL(canonicalDiaryHref("plannedOccurrence=fixture&view=day", A), "https://plaivra.test");
  assert.equal(url.pathname, "/calories");
  assert.equal(url.searchParams.get("date"), A);
  assert.equal(url.searchParams.get("plannedOccurrence"), "fixture");
  assert.equal(url.searchParams.get("view"), "day");
});

test("Diary uses owner isolation, date-scoped projection, latest read authority, and mutation reload", () => {
  const source = readFileSync(new URL("../components/nutrition/diary/diary-page.tsx", import.meta.url), "utf8");
  assert.match(source, /<DiaryOwnerPage key=\{session\?\.user\.id/);
  assert.match(source, /view\.date === date/);
  assert.match(source, /authority\.activate\(date, token\)/);
  assert.match(source, /authority\.deactivate\(\)/);
  assert.match(source, /canonicalDiaryHref\(searchParams\.toString\(\), date\)/);
  assert.match(source, /await load\(true\)/);
});

test("an authorization denial is distinct from a retryable failure", async () => {
  const { authority, requests, events, publish } = fixture();
  authority.activate(A, "token-a");
  const read = authority.read(A, publish);
  requests[0].resolve(new Response(null, { status: 403 }));
  await read;
  assert.equal(events.at(-1).status, "unauthorized");
});

test("a planned logging session retains its original occurrence identity during refresh", () => {
  const source = readFileSync(new URL("../components/nutrition/diary/diary-page.tsx", import.meta.url), "utf8");
  assert.match(source, /const plannedOccurrence = loggingIntent\?\.date === date \? loggingIntent\.occurrence : null/);
  assert.match(source, /occurrence: availablePlannedOccurrence/);
  assert.match(source, /plannedOccurrence=\{plannedOccurrence\}/);
  assert.match(source, /event\.status === "unauthorized" \? null/);
});
