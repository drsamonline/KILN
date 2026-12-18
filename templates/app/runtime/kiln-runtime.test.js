/* kiln-runtime.test.js — the gate, the refusals, and the audit.
 *
 * SPDX-FileCopyrightText: 2026 Dr Sohil Momin
 * SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
 *
 *   node templates/app/runtime/kiln-runtime.test.js
 *
 * Every case is a way the gate could be decorative: an undeclared capability reachable anyway,
 * a script that walks around the gate with eval, an audit that cannot answer "who wrote this",
 * an output that grows without bound.
 */
"use strict";

const Kiln = require("./kiln-runtime.js");

let pass = 0;
const failures = [];
const ok = (c, n) => { if (c) { pass++; return; } failures.push(n); console.log("  FAIL  " + n); };
const eq = (a, b, n) => ok(JSON.stringify(a) === JSON.stringify(b), n + " (got " + JSON.stringify(a) + ")");

/* A store and handlers standing in for a generated app's data layer. */
const store = {
  count: () => 3,
  list: () => [{ id: 1 }, { id: 2 }, { id: 3 }],
  search: (q) => [{ id: 2, hit: q }],
  add: (row) => ({ id: 4, ...row })
};
const handlers = {
  export: (kind) => "exported:" + kind,
  notify: (m) => "notified:" + m,
  chart: (d) => "chart:" + JSON.stringify(d),
  clipboard: (t) => "copied:" + t,
  import: (t) => "imported:" + t.length
};

/* ------------------------------------------------------- the gate, both ways */

const crudOnly = Kiln.runtime({ features: ["crud"], store, handlers });
eq(crudOnly.api(), ["db"], "an app that declared crud gets db and nothing else");
ok(crudOnly.run("var n = db.count(); out('rows: ' + n);").output[0] === "rows: 3", "a declared capability works");

let named = null;
try { crudOnly.run("search('a');"); } catch (e) { named = e; }
ok(named instanceof Error && /search/.test(named.message), "an undeclared capability is a ReferenceError naming it");

let netErr = null;
try { crudOnly.run("net.get('https://example.org');"); } catch (e) { netErr = e; }
ok(netErr instanceof Error && /net/.test(netErr.message), "…and `net` is not reachable either");

const both = Kiln.runtime({ features: ["crud", "search"], store, handlers });
eq(both.api().sort(), ["db", "search"], "two features open two APIs");
ok(both.run("var r = search('b'); out(r.length);").output[0] === "1", "search works once declared");

/* ------------------------------------------------------- refusals at admission */

const refused = (src) => { try { crudOnly.run(src); return null; } catch (e) { return e; } };

const evalErr = refused("eval('1+1');");
ok(evalErr && /refused at admission/.test(evalErr.message), "eval is refused before it runs");
ok(evalErr && /line 1/.test(evalErr.message), "…with its line number");

const fnErr = refused("var f = new Function('return 1');");
ok(fnErr && /new Function/.test(fnErr.message), "new Function is refused");

const impErr = refused("import('x.js');");
ok(impErr && /dynamic import/.test(impErr.message), "dynamic import is refused");

const reqErr = refused("var fs = require('fs');");
ok(reqErr && /require\(/.test(reqErr.message), "require is refused");

const fetchErr = refused("globalThis.fetch('https://x');");
ok(fetchErr && /globalThis\.fetch/.test(fetchErr.message), "a global fetch is refused");

const xhrErr = refused("var x = new XMLHttpRequest();");
ok(xhrErr && /XMLHttpRequest/.test(xhrErr.message), "XMLHttpRequest is refused");

const multi = refused("var a = 1;\nvar b = 2;\nvar c = eval('3');");
ok(multi && /line 3/.test(multi.message), "the line number is the line that broke it, not line 1");
ok(Array.isArray(multi.problems) && multi.problems.length === 1, "the problems are listed for the caller");

/* --------------------------------------------------------------- the audit */

const audited = Kiln.runtime({ features: ["crud", "export"], store, handlers });
audited.run("db.count(); db.list(); exportData('csv');");
const log = audited.audit();
eq(log.length, 3, "every API call is audited");
eq(log.map((l) => l.api), ["db.count", "db.list", "exportData"], "…with the API name");
eq(log.map((l) => l.capability), ["crud", "crud", "export"], "…and the capability that allowed it");
ok(log.every((l) => typeof l.at === "number"), "…and when");

audited.clearAudit();
eq(audited.audit().length, 0, "the audit can be cleared");

/* --------------------------------------------------------------- the output */

eq(crudOnly.run("out('a'); out('b');").output, ["a", "b"], "out collects in order");
eq(crudOnly.run("out(42);").output, ["42"], "a number is stringified");

const capped = Kiln.runtime({ features: ["crud"], store, limits: { maxOutput: 10 } });
let capErr = null;
try { capped.run("for (var i = 0; i < 100; i++) out('xxxxxxxxxx');"); } catch (e) { capErr = e; }
ok(capErr && /more than 10 bytes/.test(capErr.message), "output over the cap is refused, not truncated silently");

/* ------------------------------------------------------- what the app was denied */

const partial = Kiln.runtime({ features: ["crud", "telepathy"], store });
eq(partial.capabilities(), ["crud"], "a feature the catalogue does not have is not granted");
eq(partial.refused(), ["telepathy"], "…and it is reported rather than dropped");

/* ------------------------------------------------------------- determinism */

const a1 = Kiln.runtime({ features: ["crud"], store }).run("out(db.count());").output;
const a2 = Kiln.runtime({ features: ["crud"], store }).run("out(db.count());").output;
eq(a1, a2, "the same script on the same store gives the same output");

/* ------------------------------------------------------------------ summary */

console.log("\n  " + pass + " passed, " + failures.length + " failed");
if (failures.length) { failures.forEach((f) => console.log("   - " + f)); process.exit(1); }
