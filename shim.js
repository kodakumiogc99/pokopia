/* Static API shim: intercepts /api/* fetches and serves them from baked data
   (data.js) + the JS engine (engine.js), so the app runs on GitHub Pages with
   no backend. Write routes (upload/feedback) are read-only no-ops here. */
(function () {
  "use strict";
  window.__STATIC_MODE = true;

  var D = window.__POKOPIA_DATA || {};
  var E = window.PokopiaEngine;
  var orig = window.fetch ? window.fetch.bind(window) : null;

  function json(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { "Content-Type": "application/json" }
    });
  }

  var COMFORT = (D.collection && D.collection.comfort_mult_guess) || {};
  function throughput(n, tier, base) {
    var mult = COMFORT[tier] != null ? COMFORT[tier] : 1.0;
    n = Number(n) || 0; base = Number(base) || 0;
    return { n: n, tier: tier, mult: mult, base: base,
             est_per_day: Math.round(n * base * mult * 10) / 10 };
  }

  window.fetch = function (input, init) {
    init = init || {};
    var url = (typeof input === "string") ? input : (input && input.url) || "";
    var path = url;
    try { path = new URL(url, location.href).pathname; } catch (e) {}

    if (path.indexOf("/api/") !== 0) {
      return orig ? orig(input, init) : Promise.reject(new Error("fetch unavailable"));
    }

    var method = (init.method || "GET").toUpperCase();
    var body = {};
    if (init.body && typeof init.body === "string") { try { body = JSON.parse(init.body); } catch (e) {} }

    try {
      if (path === "/api/designs") return Promise.resolve(json(D.designs || { designs: [] }));
      if (path === "/api/params") return Promise.resolve(json(D.params || { params: [] }));
      if (path === "/api/experiments") return Promise.resolve(json(D.experiments || { themes: {}, experiments: [] }));

      var mexp = path.match(/^\/api\/experiments\/([^\/]+)$/);
      if (mexp && method === "GET") {
        var id = decodeURIComponent(mexp[1]);
        var list = (D.experiments && D.experiments.experiments) || [];
        var found = list.filter(function (e) { return e.id === id; })[0];
        return Promise.resolve(found ? json(found) : json({ error: "not found" }, 404));
      }

      if (path === "/api/collection" && method === "GET")
        return Promise.resolve(json(D.collection || {}));

      if (path === "/api/analyze" && method === "POST") {
        var go = body.gate_open !== false;
        return Promise.resolve(json(E.analyzePayload(body.grid, body.crop || 1, go, !!body.rain, body.params)));
      }
      if (path === "/api/simulate" && method === "POST") {
        return Promise.resolve(json(E.simulatePayload(body.grid, body.crop || 1, body.cycles, body.seed, !!body.rain, body.params)));
      }
      if (path === "/api/collection/throughput" && method === "POST") {
        return Promise.resolve(json(throughput(body.n_pokemon, body.tier, body.base_drop_per_day)));
      }

      // write routes are read-only in the static build
      if (/\/feedback$/.test(path) || /\/upload$/.test(path)) {
        return Promise.resolve(json({ ok: false, static: true, error: "靜態展示版為唯讀,無法儲存" }, 403));
      }
    } catch (err) {
      return Promise.resolve(json({ error: String((err && err.message) || err) }, 500));
    }
    return Promise.resolve(json({ error: "unknown endpoint: " + path }, 404));
  };
})();
