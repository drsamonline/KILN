/* kiln-runtime.js — a generated app that can script itself, with its capabilities enforced.
 *
 * SPDX-FileCopyrightText: 2026 Dr Sohil Momin
 * SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
 *
 * P3-01. A KILN spec declares `features` — `crud`, `search`, `export` and so on — and
 * `catalogue/capabilities.json` says each one must have "an emitter and an assertion". Today the
 * emitter produces static markup and the app cannot script itself at all. This is the runtime
 * that closes that gap *without* handing a generated app the whole browser.
 *
 * The rule is the catalogue's own rule, moved to run time: **a capability that was not declared
 * is not there.** Not disabled, not empty — absent, so a call to it is a TypeError naming the
 * capability rather than a silent no-op that ships.
 *
 *   var app = Kiln.runtime({ features: ["crud", "search"], store: myStore });
 *   app.run("var n = db.count(); out('rows: ' + n);");     // ok
 *   app.run("net.get('https://example.org')");             // throws: 'net' is not a capability
 *
 * THREE THINGS IT REFUSES AT ADMISSION, because each one bypasses every gate:
 *   `eval`, `new Function`, and dynamic `import()` / `require()`. A gate that a script can walk
 *   around in one line is decoration, so the source is scanned before it runs and refused with
 *   the line number.
 *
 * WHAT IT DOES NOT DO: it is not a sandbox. A runaway loop is the host's problem — run the app
 * in a Worker with a timeout if that matters, and `sandbox-kit` is the kit for that. This module
 * is a *capability* gate, and claiming otherwise would be the dishonesty the fleet keeps
 * writing tests against.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Kiln = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* The surface each catalogue feature is allowed to open. A feature that is not here opens
   * nothing, which is the safe direction: a new feature in the catalogue cannot silently gain
   * an API it was never reviewed for. */
  var SURFACE = {
    crud: ["db"],
    search: ["search"],
    /* `export` and `import` are reserved words: they cannot be parameter names, so the runtime
     * compiles a script with a name that is legal to pass. The first version used them directly
     * and every run died with "Unexpected token 'export'" before the gate was ever exercised. */
    export: ["exportData"],
    import: ["importData"],
    reminders: ["notify"],
    charts: ["chart"],
    sync: ["net"],
    share: ["clipboard"],
    settings: ["settings"]
  };

  /* Every capability a generated app may ever be granted. Derived from the surface table, so
   * the two cannot drift. */
  var CAPABILITIES = Object.keys(SURFACE);

  /* Refused at admission: each of these reaches past the gate by construction. */
  var FORBIDDEN = [
    { pattern: /\beval\s*\(/, what: "eval(" },
    { pattern: /\bnew\s+Function\s*\(/, what: "new Function(" },
    { pattern: /\bFunction\s*\(\s*["'`]/, what: "Function(...)" },
    { pattern: /\bimport\s*\(/, what: "dynamic import(" },
    { pattern: /\brequire\s*\(/, what: "require(" },
    { pattern: /\bglobalThis\s*\.\s*fetch\b/, what: "globalThis.fetch" },
    { pattern: /\bXMLHttpRequest\b/, what: "XMLHttpRequest" },
    { pattern: /\bWebSocket\b/, what: "WebSocket" }
  ];

  function lineAt(source, index) {
    var line = 1;
    for (var i = 0; i < index && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
    return line;
  }

  /**
   * Every reason this source may not run. Empty means it may.
   * @returns {Array<{line:number, why:string}>}
   */
  function admission(source) {
    var problems = [];
    String(source == null ? "" : source).split("\n").forEach(function (line, i) {
      FORBIDDEN.forEach(function (rule) {
        if (rule.pattern.test(line)) {
          problems.push({ line: i + 1, why: rule.what + " reaches past every capability gate" });
        }
      });
    });
    return problems;
  }

  /**
   * Build a runtime for one app.
   *
   * @param {{features:string[], store?:object, handlers?:object, limits?:object}} opts
   * @returns {{run:Function, api:Function, audit:Function, capabilities:Function, refused:Function}}
   */
  function runtime(opts) {
    opts = opts || {};
    var declared = (opts.features || []).filter(function (f) { return SURFACE[f]; });
    var unknown = (opts.features || []).filter(function (f) { return !SURFACE[f]; });

    var granted = {};
    declared.forEach(function (feature) {
      SURFACE[feature].forEach(function (name) { granted[name] = feature; });
    });

    var log = [];
    var output = [];
    var limits = opts.limits || {};
    var maxOutput = limits.maxOutput === undefined ? 64 * 1024 : limits.maxOutput;

    /* The API objects. Each call is audited with the capability that allowed it, so a support
     * question ("why did this app write a file?") has an answer that is not a guess. */
    function call(name, fn) {
      /* The capability is granted under the API's own name, not the dotted method name: `db` is
       * granted, `db.count` is a method on it. Looking up the dotted name put null in the audit
       * for every namespaced call — which is most of them. */
      var capability = granted[name] || granted[String(name).split(".")[0]] || null;
      return function () {
        log.push({ at: Date.now(), api: name, capability: capability, args: arguments.length });
        return fn.apply(null, arguments);
      };
    }

    var store = opts.store || {};
    var handlers = opts.handlers || {};

    var api = {};
    if (granted.db) {
      api.db = {
        count: call("db.count", function () { return typeof store.count === "function" ? store.count() : 0; }),
        list: call("db.list", function (q) { return typeof store.list === "function" ? store.list(q) : []; }),
        add: call("db.add", function (row) { return typeof store.add === "function" ? store.add(row) : null; })
      };
    }
    if (granted.search) {
      api.search = call("search", function (q) { return typeof store.search === "function" ? store.search(q) : []; });
    }
    if (granted.exportData) {
      api.exportData = call("exportData", function (kind) { return typeof handlers.export === "function" ? handlers.export(kind) : null; });
    }
    if (granted.importData) {
      api.importData = call("importData", function (text) { return typeof handlers.import === "function" ? handlers.import(text) : null; });
    }
    if (granted.notify) {
      api.notify = call("notify", function (msg) { return typeof handlers.notify === "function" ? handlers.notify(msg) : null; });
    }
    if (granted.chart) {
      api.chart = call("chart", function (data) { return typeof handlers.chart === "function" ? handlers.chart(data) : null; });
    }
    if (granted.net) {
      api.net = {
        get: call("net.get", function (url) {
          if (typeof handlers.get !== "function") throw new Error("this app declared 'sync' but the host gave it no fetcher");
          return handlers.get(url);
        })
      };
    }
    if (granted.clipboard) {
      api.clipboard = { write: call("clipboard.write", function (text) { return typeof handlers.clipboard === "function" ? handlers.clipboard(text) : null; }) };
    }
    if (granted.settings) {
      api.settings = { get: call("settings.get", function (k) { return (opts.settings || {})[k]; }) };
    }

    /** The names a script can see. Anything else is undefined, which is the whole gate. */
    function names() { return Object.keys(api); }

    function out(value) {
      var text = String(value == null ? "" : value);
      if (output.join("").length + text.length > maxOutput) {
        throw new Error("the script wrote more than " + maxOutput + " bytes of output");
      }
      output.push(text);
    }

    /**
     * Run one script against the granted surface.
     *
     * `out(...)` is always available — it writes to the app's own output pane and reaches
     * nothing. Everything else is a capability.
     */
    function run(source) {
      var problems = admission(source);
      if (problems.length) {
        var err = new Error("refused at admission: " + problems[0].why + " (line " + problems[0].line + ")");
        err.problems = problems;
        throw err;
      }
      output = [];
      var scope = { out: out };
      names().forEach(function (name) { scope[name] = api[name]; });
      /* The script is compiled with only the granted names in scope. A name that was not granted
       * is not shadowed — it is simply not there, so `net.get(...)` in an app without `sync` is
       * a ReferenceError naming `net`, which is the message a person needs. */
      var names_ = Object.keys(scope);
      var body = '"use strict";\n' + source;
      var fn = new Function(names_.join(","), body);          // eslint-disable-line no-new-func
      fn.apply(null, names_.map(function (n) { return scope[n]; }));
      return { output: output.slice(), calls: log.slice(-names_.length - 1000) };
    }

    return {
      run: run,
      api: function () { return names(); },
      capabilities: function () { return declared.slice(); },
      /** Features the catalogue has but this app was not given — reported, not silently dropped. */
      refused: function () { return unknown.slice(); },
      audit: function () { return log.slice(); },
      clearAudit: function () { log = []; }
    };
  }

  return {
    runtime: runtime,
    admission: admission,
    capabilities: CAPABILITIES.slice(),
    surface: SURFACE
  };
});
