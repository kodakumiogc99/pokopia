/* Roommate + furniture optimizer for the 🏠 tab. Pure browser JS, no API.
   The game does not publish its comfort formula, so the score only counts matches:
     covered = (resident, favourite category) pairs hit by at least one item
     likes   = (resident, item) pairs where the resident likes the item
   A house maximises covered first, then likes. Most groups tie on those once there are
   6+ pieces, so ties go to tags both sources list, then to pieces hitting several favourites. */
(function () {
  "use strict";
  var D = window.HOUSE_DATA, M = D.mons, I = D.items, NI = I.length;
  var OPP = { Bright: "Dark", Dark: "Bright", Warm: "Cool", Cool: "Warm", Humid: "Dry", Dry: "Humid" };
  var KIND = { r: 1, d: 2, t: 4, "": 0 };
  var cats = Object.keys(D.cats).filter(function (c) { return !/-flavors$/.test(c); });
  var catIx = {}; cats.forEach(function (c, i) { catIx[c] = i; });
  var byId = {}; M.forEach(function (m, i) { byId[m.id] = i; });
  var POP = new Uint8Array(1024); for (var x = 1; x < 1024; x++) POP[x] = POP[x >> 1] + (x & 1);
  function pop20(v) { return POP[v & 1023] + POP[v >> 10]; }

  var FAV = M.map(function (m) { return m.fav.slice(0, 5).map(function (f) { return catIx[f]; }); });
  // HIT[m][i] = 5-bit mask: which of resident m's favourites item i satisfies
  var HIT = M.map(function (m) {
    var a = new Uint8Array(NI);
    for (var i = 0; i < NI; i++) for (var b = 0; b < m.fav.length && b < 5; b++) if (I[i].f.indexOf(m.fav[b]) >= 0) a[i] |= 1 << b;
    return a;
  });
  // SURE[m][i] = 1 when at least one of those matches is listed by both sources
  var SURE = M.map(function (m) {
    return I.map(function (it) { return m.fav.some(function (f) { return it.f.indexOf(f) >= 0 && it.u.indexOf(f) < 0; }) ? 1 : 0; });
  });
  // guesses from item names/tags, switchable in the UI: pieces likely to fight the wanted environment
  var FIGHT = I.map(function (it) {
    var has = function (c) { return it.f.indexOf(c) >= 0; }, e = [];
    if (/燈|燭|火/.test(it.n) || has("lots-of-fire")) e.push("Dark");
    if (has("lots-of-fire")) e.push("Cool");
    if (has("lots-of-water")) e.push("Dry");
    return e;
  });

  function envOk(g, mode) {
    for (var i = 0; i < g.length; i++) for (var j = i + 1; j < g.length; j++) {
      var a = M[g[i]].env, b = M[g[j]].env;
      if (!a || !b || a === b) continue;
      if (mode !== "compat" || OPP[a] === b) return false;
    }
    return true;
  }

  function items(opt) {
    var ban = opt.ban || {}, out = [];
    for (var i = 0; i < NI; i++) if (!ban[I[i].id] && !(opt.noRare && I[i].rare)) out.push(i);
    return out;
  }

  /* Pick K different pieces for group g: greedy, then single swaps until no swap helps. */
  function furnish(g, K, opt, quick) {
    var envs = g.map(function (m) { return M[m].env; }), pool = opt._items || (opt._items = items(opt));
    var seen = {}, cand = [], n = g.length, i, j, r;
    for (j = 0; j < pool.length; j++) {
      i = pool[j];
      var mask = 0, likes = 0, sure = 0;
      for (r = 0; r < n; r++) { var h = HIT[g[r]][i]; if (h) { mask |= h << (5 * r); likes++; sure += SURE[g[r]][i]; } }
      if (!mask) continue;
      if (opt.guard !== false && FIGHT[i].some(function (e) { return envs.indexOf(e) >= 0; })) continue;
      var key = mask + "|" + KIND[I[i].k] + "|" + sure, c = seen[key] = (seen[key] || 0) + 1;
      if (c <= K) cand.push({ i: i, m: mask, k: KIND[I[i].k], l: likes, s: sure, v: likes * 4 + sure * 2 + pop20(mask) });
    }
    cand.sort(function (a, b) { return b.v - a.v || a.i - b.i; });
    var W = opt.kinds === false ? 0 : 10000, set = [], best = -1;
    function solve(first) {
      var cur = first ? [first] : [], val = 0, used = new Uint8Array(cand.length), a, j, q, v;
      if (first) used[cand.indexOf(first)] = 1;
      while (cur.length < K) {
        var m = 0, k = 0, l = 0, bv = -1, bj = -1;
        for (q = 0; q < cur.length; q++) { m |= cur[q].m; k |= cur[q].k; l += cur[q].v; }
        for (j = 0; j < cand.length; j++) if (!used[j]) {
          v = POP[k | cand[j].k] * W + pop20(m | cand[j].m) * 1000 + l + cand[j].v;
          if (v > bv) { bv = v; bj = j; }
        }
        if (bj < 0) break;
        cur.push(cand[bj]); used[bj] = 1; val = bv;
      }
      for (var again = !quick; again;) {
        again = false;
        for (a = 0; a < cur.length; a++) {
          m = 0; k = 0; l = 0;
          for (q = 0; q < cur.length; q++) if (q !== a) { m |= cur[q].m; k |= cur[q].k; l += cur[q].v; }
          for (j = 0; j < cand.length; j++) if (!used[j]) {
            v = POP[k | cand[j].k] * W + pop20(m | cand[j].m) * 1000 + l + cand[j].v;
            if (v > val) { used[cand.indexOf(cur[a])] = 0; cur[a] = cand[j]; used[j] = 1; val = v; again = true; }
          }
        }
      }
      if (val > best) { best = val; set = cur; }
    }
    solve(null);
    if (!quick) for (j = 0; j < cand.length && j < 60; j++) solve(cand[j]);   // restarts escape greedy dead ends
    var or = 0, lk = 0, kinds = 0;
    set.forEach(function (c) { or |= c.m; lk += c.l; kinds |= c.k; });
    var per = g.map(function (m, r) {
      return { m: m, cov: POP[(or >> (5 * r)) & 31], of: FAV[m].length,
               miss: M[m].fav.filter(function (f, b) { return !((or >> (5 * r + b)) & 1); }),
               likes: set.filter(function (c) { return (c.m >> (5 * r)) & 31; }).length };
    });
    return { items: set.map(function (c) { return c.i; }), covered: pop20(or), likes: lk, hits: set.reduce(function (a, c) { return a + pop20(c.m); }, 0), kinds: kinds, per: per, score: best };
  }

  /* Fewest pieces that reach the same coverage as an unlimited room (ignores item types). */
  function fewest(g, opt) {
    var o = Object.assign({}, opt, { kinds: false }), goal = furnish(g, 20, o, true).covered;
    for (var k = 1; k < 20; k++) if (furnish(g, k, o).covered >= goal) return { k: k, covered: goal };
    return { k: 20, covered: goal };
  }

  /* Cheap overlap measure used to rank groups before furnishing them. */
  var CNT = new Uint8Array(cats.length);
  function overlap(g) {
    var s = 0, i, j, f;
    for (i = 0; i < g.length; i++) for (f = FAV[g[i]], j = 0; j < f.length; j++) { s += 2 * CNT[f[j]] + 1; CNT[f[j]]++; }
    for (i = 0; i < g.length; i++) for (f = FAV[g[i]], j = 0; j < f.length; j++) CNT[f[j]] = 0;
    return s;
  }
  function needOk(g, need) {
    return need.every(function (s) { return g.some(function (m) { return M[m].sp.indexOf(s) >= 0; }); });
  }

  /* Best houses containing `must`, filled from `pool` up to `cap` residents. */
  function roommates(must, pool, opt) {
    var cap = Math.max(opt.cap || 4, must.length), need = opt.need || [], KEEP = opt.keep || 1000, BEAM = 3000;
    if (!envOk(must, opt.env)) return { error: "env" };
    pool = pool.filter(function (p) { return must.indexOf(p) < 0 && FAV[p].length && envOk(must.concat(p), opt.env); });
    var level = [{ g: must, last: -1, s: 0 }], cut = false;
    while (level.length && level[0].g.length < cap) {
      var next = [], final = level[0].g.length === cap - 1, width = final ? KEEP : BEAM, floor = -1;
      for (var q = 0; q < level.length; q++) for (var p = level[q].last + 1; p < pool.length; p++) {
        var g = level[q].g.concat(pool[p]);
        if (!envOk(g, opt.env)) continue;
        var open = need.filter(function (s) { return !needOk(g, [s]); }).length;
        if (open > cap - g.length) continue;
        var s = overlap(g); if (s < floor) { if (!final) cut = true; continue; }
        next.push({ g: g, last: p, s: s });
        if (next.length > width * 4) { next.sort(function (a, b) { return b.s - a.s; }); if (!final) cut = true; next.length = width; floor = next[width - 1].s; }
      }
      if (!next.length) break;
      next.sort(function (a, b) { return b.s - a.s; });
      if (next.length > width) { if (!final) cut = true; next.length = width; }
      level = next;
    }
    level = level.filter(function (c) { return c.g.length && needOk(c.g, need); });
    var res = level.map(function (c) { var f = furnish(c.g, opt.k, opt, true); return { g: c.g, f: f, s: c.s }; });
    var rank = function (a, b) { return b.f.score - a.f.score || b.s - a.s; };
    res.sort(rank); res = res.slice(0, 60);
    res.forEach(function (c) { c.f = furnish(c.g, opt.k, opt); }); res.sort(rank);
    var show = [];
    res.forEach(function (c) {            // keep the list varied: differ in at least half the free slots
      var free = c.g.length - must.length;
      if (show.length < (opt.show || 5) && show.every(function (o) {
        return c.g.filter(function (m) { return o.g.indexOf(m) < 0; }).length * 2 >= free; })) show.push(c);
    });
    return { houses: show, narrowed: cut };
  }

  /* Split everybody in `list` into houses. Swaps are accepted only when the total improves. */
  function partition(list, opt) {
    var cap = opt.cap || 4, seed = 7, memo = {}, by = {}, H = [];
    var rnd = function (n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 0x80000000 * n); };
    list.forEach(function (m) { var e = M[m].env || "?"; (by[e] = by[e] || []).push(m); });
    Object.keys(by).forEach(function (e) {
      var left = by[e].slice();
      while (left.length) {
        var g = [left.shift()];
        while (g.length < cap && left.length) {
          var b = -1, bi = 0;
          left.forEach(function (m, i) { var s = overlap(g.concat(m)); if (s > b) { b = s; bi = i; } });
          g.push(left.splice(bi, 1)[0]);
        }
        H.push(g);
      }
    });
    H.sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < H.length; i++) for (var j = H.length - 1; j > i; j--)
      if (H[i].length + H[j].length <= cap && envOk(H[i].concat(H[j]), opt.env)) { H[i] = H[i].concat(H[j]); H.splice(j, 1); }
    function real(g) { var k = g.slice().sort().join(); return memo[k] != null ? memo[k] : (memo[k] = furnish(g, opt.k, opt, true).score); }
    function climb(score, tries) {
      if (H.length < 2) return;
      for (var t = 0; t < tries; t++) {
        var a = rnd(H.length), b = rnd(H.length); if (a === b) continue;
        var x = rnd(H[a].length), y = rnd(H[b].length), A = H[a].slice(), B = H[b].slice(), q = A[x]; A[x] = B[y]; B[y] = q;
        if (envOk(A, opt.env) && envOk(B, opt.env) && score(A) + score(B) > score(H[a]) + score(H[b])) { H[a] = A; H[b] = B; }
      }
    }
    climb(overlap, Math.min(400000, 3000 * H.length));
    climb(real, opt.tries || Math.min(20000, 1500 * H.length));
    return { houses: H.map(function (g) { return { g: g, f: furnish(g, opt.k, opt) }; })
      .sort(function (a, b) { return b.g.length - a.g.length || b.f.score - a.f.score; }) };
  }

  /* Other pieces that serve exactly the same residents and categories. */
  function swaps(g, i, chosen, opt) {
    var same = function (j) { return I[j].k === I[i].k && g.every(function (m) { return HIT[m][j] === HIT[m][i]; }); };
    var envs = g.map(function (m) { return M[m].env; });
    return items(opt).filter(function (j) {
      return j !== i && chosen.indexOf(j) < 0 && same(j) &&
        (opt.guard === false || !FIGHT[j].some(function (e) { return envs.indexOf(e) >= 0; }));
    });
  }

  window.HouseSolver = { mons: M, items: I, cats: D.cats, specs: D.specs, byId: byId, HIT: HIT, OPP: OPP, envOk: envOk, overlap: overlap,
    furnish: furnish, fewest: fewest, roommates: roommates, partition: partition, swaps: swaps };
})();
