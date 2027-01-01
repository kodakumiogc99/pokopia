/* One real farm, block by block, in three dimensions. Browser only, no API.
   Geometry is reconstructed from the step photos at all0kay.com/poco-a-pokemon-auto-farm
   (beginner farm): 20 rocks, 40 soil, 36 blocks, 3 gates, 1 switch. GameWith's berry farm
   buries its rocks the same way. Axes: x = 1..7 across, y = 1..13 front-to-back order from
   the pool end, z = 0 is the top layer of the natural ground, 1 and 2 are built above it. */
(function () {
  "use strict";
  var Y = 13, REACH = 23, ROCK_R = 4, PICK = 10, TICK = 5;
  var key = function (x, y, z) { return x + "," + y + "," + z; };
  var un = function (k) { return k.split(",").map(Number); };
  var N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // width 7 = the photographed farm, width 3 = its first three columns as a trial build
  function ridges(w) { var a = []; for (var x = 0; x < w; x += 2) a.push(x); return a; }
  function ditches(w) { var a = []; for (var x = 1; x < w; x += 2) a.push(x); return a; }

  function phases(w) { var R = ridges(w).length, N = ditches(w).length; return [
    { id: "hole", n: "挖岩石洞", item: null, why: "在田的位置每隔一格挖 1 格深，岩石要埋在土的正下方。" },
    { id: "rock", n: "埋沙沙岩石", item: "沙沙岩石", why: "岩石影響範圍是往上 1 格、往下 2 格，所以一定要緊貼在田土下面；再低一格就完全沒作用。" },
    { id: "soil", n: "疊田土", item: "草原的草皮", why: R + " 條田，每條 10 格，蓋在岩石上面。田比地面高 1 格，中間自然留出 " + N + " 條水溝。" },
    { id: "base", n: "水池底座", item: "石磚", why: "後方 3×" + w + " 鋪滿一層，把水池墊高，水才會往田溝流下去。" },
    { id: "wall", n: "水池圍牆", item: "石磚", why: "第二層留 " + N + " 個水池洞和 " + N + " 個水門口，其他補滿。" },
    { id: "gate", n: "裝水門", item: "迷你水門", why: "每條水溝的入口一個。" },
    { id: "switch", n: "裝開關", item: "貼牆開關", why: "裝在背面正中間上層：開關能影響後方 3 格深、左右 2 格，蓋得到 " + N + " 個水門。" },
    { id: "stop", n: "溝尾擋水", item: "石磚", why: "水溝尾端各擋 1 塊，否則水會一路流到田外面。（這是我加的，原教學沒列）" },
    { id: "pool", n: "倒水", item: "美味之水", why: "含一口水，對著每個水池洞各吐一格，當作水源。" },
    { id: "till", n: "耕田", item: null, why: "把 " + R * 10 + " 格土耕成農田土。" },
    { id: "seed", n: "播種", item: "豆子／番茄／馬鈴薯的種子", why: "小麥和西瓜枯掉不會掉果，不能用在這裡。" }
  ]; }

  function steps(opt) {
    opt = opt || {};
    var X = opt.w || 7, RIDGE = ridges(X), DITCH = ditches(X), S = [], x, y;
    S.w = X;
    var add = function (p, act, x, y, z, t) { S.push({ p: p, act: act, x: x, y: y, z: z, t: t }); };
    var rocks = [];
    RIDGE.forEach(function (x, i) { for (var k = 0; k < 5; k++) if (!opt.few || (i + k) % 2 === 0) rocks.push([x, 3 + 2 * k]); });
    var rz = opt.rockZ == null ? 0 : opt.rockZ;
    rocks.forEach(function (r) { for (var z = 0; z >= rz; z--) add("hole", "dig", r[0], r[1], z); });
    rocks.forEach(function (r) { add("rock", "put", r[0], r[1], rz, "rock"); for (var z = rz + 1; z <= 0; z++) add("rock", "put", r[0], r[1], z, "ground"); });
    RIDGE.forEach(function (x) { for (y = 3; y < Y; y++) add("soil", "put", x, y, 1, "soil"); });
    for (y = 0; y < 3; y++) for (x = 0; x < X; x++) add("base", "put", x, y, 1, "stone");
    for (y = 0; y < 3; y++) for (x = 0; x < X; x++) if (y === 0 || DITCH.indexOf(x) < 0) add("wall", "put", x, y, 2, "stone");
    DITCH.forEach(function (x) { add("gate", "put", x, 2, 2, "gate"); });
    add("switch", "put", (X - 1) / 2, -1, 2, "switch");
    if (!opt.noStop) DITCH.forEach(function (x) { add("stop", "put", x, Y, 1, "stone"); });
    DITCH.forEach(function (x) { add("pool", "put", x, 1, 2, "source"); });
    RIDGE.forEach(function (x) { for (y = 3; y < Y; y++) add("till", "turn", x, y, 1, "field"); });
    RIDGE.forEach(function (x) { for (y = 3; y < Y; y++) add("seed", "seed", x, y, 1); });
    return S;
  }

  /* World after the first n steps. Everything at z <= 0 that was not dug is natural ground. */
  function world(S, n) {
    var W = { w: S.w, b: {}, dug: {}, crop: {}, errors: [] };
    for (var i = 0; i < n; i++) {
      var s = S[i], k = key(s.x, s.y, s.z), here = at(W, s.x, s.y, s.z);
      if (s.act === "dig") { if (!here) W.errors.push([i, "挖到空氣"]); W.dug[k] = 1; delete W.b[k]; }
      else if (s.act === "put") {
        if (here) W.errors.push([i, "這格已經有東西"]);
        var held = at(W, s.x, s.y, s.z - 1) || N4.some(function (d) { return at(W, s.x + d[0], s.y + d[1], s.z); });
        if (!held) W.errors.push([i, "沒有東西可以依附"]);
        W.b[k] = s.t;
      } else if (s.act === "turn") { if (here !== "soil") W.errors.push([i, "不是土，不能耕"]); W.b[k] = s.t; }
      else if (s.act === "seed") { if (here !== "field") W.errors.push([i, "不是農田土"]); if (at(W, s.x, s.y, s.z + 1)) W.errors.push([i, "上方被擋住"]); W.crop[k] = 1; }
    }
    return W;
  }
  function at(W, x, y, z) { var k = key(x, y, z); return W.b[k] || (z <= 0 && !W.dug[k] ? "ground" : null); }

  /* Water: drops first (a fall renews the reach), otherwise spreads sideways one step at a time. */
  function flow(W, open) {
    var out = {}, q = [], k;
    for (k in W.b) if (W.b[k] === "source") { out[k] = 0; q.push([un(k), REACH, 0]); }
    while (q.length) {
      var c = q.shift(), p = c[0], left = c[1], d = c[2], self = at(W, p[0], p[1], p[2]);
      var can = function (x, y, z) { var t = at(W, x, y, z); return !t || (t === "gate" && open); };
      if (self !== "source" && can(p[0], p[1], p[2] - 1)) {
        k = key(p[0], p[1], p[2] - 1);
        if (!(k in out) && p[2] > -6) { out[k] = d + 1; q.push([[p[0], p[1], p[2] - 1], REACH, d + 1]); }
        continue;
      }
      if (left <= 0) continue;
      N4.forEach(function (n) {
        var x = p[0] + n[0], y = p[1] + n[1], kk = key(x, y, p[2]);
        if (!(kk in out) && can(x, y, p[2])) { out[kk] = d + 1; q.push([[x, y, p[2]], left - 1, d + 1]); }
      });
    }
    return out;
  }
  function fields(W) { return Object.keys(W.b).filter(function (k) { return W.b[k] === "field"; }); }
  function wet(W, water) {
    return fields(W).filter(function (k) { var p = un(k); return N4.some(function (n) { return key(p[0] + n[0], p[1] + n[1], p[2]) in water; }); });
  }
  /* Columns each rock can hit: 41-tile diamond, only the top block, one up to two down. */
  function dryMap(W) {
    return Object.keys(W.b).filter(function (k) { return W.b[k] === "rock"; }).map(function (k) {
      var p = un(k), cols = [];
      for (var dx = -ROCK_R; dx <= ROCK_R; dx++) for (var dy = -ROCK_R; dy <= ROCK_R; dy++) if (Math.abs(dx) + Math.abs(dy) <= ROCK_R) {
        var hit = null;
        for (var z = 4; z >= p[2] - 2; z--) if (at(W, p[0] + dx, p[1] + dy, z)) { hit = z <= p[2] + 1 ? key(p[0] + dx, p[1] + dy, z) : null; break; }
        cols.push(hit);
      }
      return cols;
    });
  }
  function dryTick(maps, dry, wetSet, rnd) {
    maps.forEach(function (cols) {
      var a = cols.slice();
      for (var i = 0; i < PICK; i++) { var j = i + Math.floor(rnd() * (a.length - i)), t = a[i]; a[i] = a[j]; a[j] = t; if (a[i] && !wetSet[a[i]]) dry[a[i]] = 1; }
    });
  }
  function rng(s) { return function () { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x80000000; }; }
  function dryTimes(W, runs) {
    var maps = dryMap(W), F = fields(W), rnd = rng(11), T = [];
    for (var r = 0; r < runs; r++) {
      var dry = {}, n = 0;
      while (n < 400 && !F.every(function (k) { return dry[k]; })) { dryTick(maps, dry, {}, rnd); n++; }
      T.push(n >= 400 ? Infinity : n * TICK);
    }
    T.sort(function (a, b) { return a - b; });
    return { typical: T[runs >> 1], slow: T[Math.floor(runs * 0.95)] };
  }

  function check(opt) {
    var S = steps(opt), W = world(S, S.length), on = flow(W, true), off = flow(W, false), F = fields(W), maps = dryMap(W);
    var inside = function (k) { var p = un(k); return p[0] >= 0 && p[0] < S.w && p[1] >= 0 && p[1] < Y; };
    var hit = {}; maps.forEach(function (c) { c.forEach(function (k) { if (k) hit[k] = 1; }); });
    var sw = null, gates = []; Object.keys(W.b).forEach(function (k) { if (W.b[k] === "switch") sw = un(k); if (W.b[k] === "gate") gates.push(un(k)); });
    return { steps: S.length, errors: W.errors, fields: F.length, wetOpen: wet(W, on).length, wetShut: wet(W, off).length,
      leak: Object.keys(on).filter(function (k) { return !inside(k); }).length,
      farthest: Math.max.apply(null, Object.keys(on).map(function (k) { return un(k)[1]; })) - 2,
      covered: F.filter(function (k) { return hit[k]; }).length,
      gates: gates.length, gatesHit: gates.filter(function (g) { return Math.abs(g[0] - sw[0]) <= 2 && g[1] - sw[1] <= 3 && g[1] > sw[1]; }).length,
      time: dryTimes(W, 200),
      outside: Object.keys(hit).filter(function (k) { return !inside(k); }).length };
  }

  window.Farm3D = { Y: Y, TICK: TICK, phases: phases, ridges: ridges, steps: steps, world: world, at: at, flow: flow, fields: fields, wet: wet,
    dryMap: dryMap, dryTick: dryTick, check: check, key: key, un: un };
})();
