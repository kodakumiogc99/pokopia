/* Pokopia engine — JS port of sim/engine.py (analyze + Sim).
   Keeps the same grid format and mechanics so the static site computes
   exactly like the local FastAPI backend did. */
(function (global) {
  "use strict";

  // ---- tile ids ----
  var EMPTY = 0, BLOCK = 1, FIELD = 2, WATER = 3, SOURCE = 4, ROCK = 5,
      SPRINK = 6, SENSOR = 7, GATE = 8, MESH = 9, WALL = 10;
  var CH = { ".": EMPTY, "#": BLOCK, "F": FIELD, "~": WATER, "S": SOURCE,
             "R": ROCK, "K": SPRINK, "N": SENSOR, "G": GATE, "M": MESH, "W": WALL };
  var RCH = {}; for (var k in CH) RCH[CH[k]] = k;
  var DROPPABLE = { 1: 1, 2: 1, 3: 1 };
  var NONDROP = { 4: 1, 5: 1 };
  var HARVEST_STAGE = 3;
  var N4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function defParams() {
    return { flow_reach: 23, rock_r: 4, rock_per_tick: 10, sprink_r: 5, grow_per_day: 2 };
  }

  // ---- Grid ----
  function parseGrid(s, crop) {
    if (crop == null) crop = 1;
    var lines = s.replace(/^\n+|\n+$/g, "").split("\n").map(function (ln) {
      return ln.replace(/\s+$/,"");
    });
    var rows = lines.length;
    var cols = 0;
    for (var i = 0; i < rows; i++) cols = Math.max(cols, lines[i].length);
    var t = [], cr = [];
    for (var r = 0; r < rows; r++) {
      t.push(new Array(cols).fill(EMPTY));
      cr.push(new Array(cols).fill(0));
    }
    for (r = 0; r < rows; r++) {
      var ln = lines[r];
      for (var c = 0; c < cols; c++) {
        var ch = c < ln.length ? ln[c] : ".";
        if (ch >= "0" && ch <= "9") { t[r][c] = FIELD; cr[r][c] = parseInt(ch, 10); }
        else { var tt = CH.hasOwnProperty(ch) ? CH[ch] : EMPTY; t[r][c] = tt; if (tt === FIELD) cr[r][c] = crop; }
      }
    }
    return { rows: rows, cols: cols, t: t, crop: cr };
  }

  function cells(g, tile) {
    var out = [];
    for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++)
      if (g.t[r][c] === tile) out.push([r, c]);
    return out;
  }

  function toStr(g) {
    var out = [];
    for (var r = 0; r < g.rows; r++) {
      var s = "";
      for (var c = 0; c < g.cols; c++)
        s += g.t[r][c] === FIELD ? String(g.crop[r][c]) : RCH[g.t[r][c]];
      out.push(s);
    }
    return out.join("\n");
  }

  function inb(g, r, c) { return r >= 0 && r < g.rows && c >= 0 && c < g.cols; }

  function diamond(g, r, c, R) {
    var out = [];
    for (var dr = -R; dr <= R; dr++) {
      var w = R - Math.abs(dr);
      for (var dc = -w; dc <= w; dc++) {
        var nr = r + dr, nc = c + dc;
        if (inb(g, nr, nc)) out.push([nr, nc]);
      }
    }
    return out;
  }

  var key = function (r, c) { return r + "," + c; };

  function analyze(g, gate_open, rain, p) {
    if (gate_open == null) gate_open = true;
    rain = !!rain;
    p = p || defParams();

    // 1) water reach (BFS)
    var reached = {};
    var q = [];
    cells(g, SOURCE).forEach(function (rc) { reached[key(rc[0], rc[1])] = rc; q.push([rc[0], rc[1], 0]); });
    var head = 0;
    while (head < q.length) {
      var cur = q[head++]; var r = cur[0], c = cur[1], d = cur[2];
      if (d >= p.flow_reach) continue;
      for (var i = 0; i < 4; i++) {
        var nr = r + N4[i][0], nc = c + N4[i][1];
        if (!inb(g, nr, nc)) continue;
        var tt = g.t[nr][nc];
        if ((tt === WATER || (tt === GATE && gate_open)) && !reached[key(nr, nc)]) {
          reached[key(nr, nc)] = [nr, nc]; q.push([nr, nc, d + 1]);
        }
      }
    }
    // 2) sprinklers
    var sprink_water = {}, suppressed = {}, sprink_active = 0;
    cells(g, SPRINK).forEach(function (rc) {
      var dm = diamond(g, rc[0], rc[1], p.sprink_r);
      var has_src = dm.some(function (nn) { return g.t[nn[0]][nn[1]] === SOURCE; });
      if (has_src) {
        sprink_active++;
        dm.forEach(function (nn) { sprink_water[key(nn[0], nn[1])] = nn; suppressed[key(nn[0], nn[1])] = nn; });
      }
    });
    // 3) watered fields
    var watered = {};
    cells(g, FIELD).forEach(function (rc) {
      var r = rc[0], c = rc[1];
      var w = !!sprink_water[key(r, c)];
      if (!w) for (var i = 0; i < 4; i++) {
        var nr = r + N4[i][0], nc = c + N4[i][1];
        if (inb(g, nr, nc) && reached[key(nr, nc)]) { w = true; break; }
      }
      if (w) watered[key(r, c)] = rc;
    });
    // 4) rock coverage
    var cover = {}, active_rocks = 0;
    cells(g, ROCK).forEach(function (rc) {
      var r = rc[0], c = rc[1];
      if (rain || suppressed[key(r, c)]) return;
      active_rocks++;
      diamond(g, r, c, p.rock_r).forEach(function (nn) {
        var kk = key(nn[0], nn[1]); cover[kk] = (cover[kk] || 0) + 1;
      });
    });
    // 5) collector-reachable water (BFS over WATER/SOURCE from MESH neighbors)
    var colw = {}; var q2 = []; var h2 = 0;
    cells(g, MESH).forEach(function (rc) {
      for (var i = 0; i < 4; i++) {
        var nr = rc[0] + N4[i][0], nc = rc[1] + N4[i][1];
        if (inb(g, nr, nc) && (g.t[nr][nc] === WATER || g.t[nr][nc] === SOURCE) && !colw[key(nr, nc)]) {
          colw[key(nr, nc)] = [nr, nc]; q2.push([nr, nc]);
        }
      }
    });
    while (h2 < q2.length) {
      var cc = q2[h2++];
      for (var i = 0; i < 4; i++) {
        var nr = cc[0] + N4[i][0], nc = cc[1] + N4[i][1];
        if (inb(g, nr, nc) && (g.t[nr][nc] === WATER || g.t[nr][nc] === SOURCE) && !colw[key(nr, nc)]) {
          colw[key(nr, nc)] = [nr, nc]; q2.push([nr, nc]);
        }
      }
    }
    var has_mesh = cells(g, MESH).length > 0;
    // 6) per-field classification
    var fields = 0, grows = 0, withers = 0, dead = 0, noharv = 0, product = 0,
        collectable = 0, nondrop = 0;
    cells(g, FIELD).forEach(function (rc) {
      var r = rc[0], c = rc[1];
      fields++;
      var cp = g.crop[r][c];
      var grow = !!watered[key(r, c)];
      var wither = (cover[key(r, c)] || 0) > 0;
      var drop = !!DROPPABLE[cp];
      if (grow) grows++;
      if (wither) withers++;
      if (!grow) dead++;
      if (!wither) noharv++;
      if (NONDROP[cp]) nondrop++;
      var prod = grow && wither && drop;
      if (prod) {
        product++;
        var col = false;
        for (var i = 0; i < 4; i++) {
          var nr = r + N4[i][0], nc = c + N4[i][1];
          if (inb(g, nr, nc) && colw[key(nr, nc)]) { col = true; break; }
        }
        if (col) collectable++;
      }
    });
    var unreach_water = 0;
    cells(g, WATER).forEach(function (rc) { if (!reached[key(rc[0], rc[1])]) unreach_water++; });
    var dry_rate = active_rocks * p.rock_per_tick;
    var ideal_ticks = dry_rate ? Math.floor((product + dry_rate - 1) / dry_rate) : Infinity;
    return {
      reached: reached, watered: watered, cover: cover, sprink_water: sprink_water,
      suppressed: suppressed, colw: colw, sprink_active: sprink_active,
      active_rocks: active_rocks, has_mesh: has_mesh, fields: fields, grows: grows,
      withers: withers, dead: dead, noharv: noharv, product: product,
      collectable: collectable, nondrop: nondrop, unreach_water: unreach_water,
      dry_rate: dry_rate, ideal_ticks: ideal_ticks,
      ideal_sec: dry_rate ? ideal_ticks * 5 : null
    };
  }

  // ---- payload builders (match server/app.py shapes) ----
  function grid2d(g) {
    var out = [];
    for (var r = 0; r < g.rows; r++) {
      var row = "";
      for (var c = 0; c < g.cols; c++)
        row += g.t[r][c] === FIELD ? String(g.crop[r][c]) : RCH[g.t[r][c]];
      out.push(row);
    }
    return out;
  }
  function setToGrid(g, s) {
    var out = [];
    for (var r = 0; r < g.rows; r++) { var row = []; for (var c = 0; c < g.cols; c++) row.push(s[key(r, c)] ? 1 : 0); out.push(row); }
    return out;
  }
  function coverToGrid(g, cov) {
    var out = [];
    for (var r = 0; r < g.rows; r++) out.push(new Array(g.cols).fill(0));
    for (var kk in cov) { var parts = kk.split(","); var r = +parts[0], c = +parts[1]; if (r >= 0 && r < g.rows && c >= 0 && c < g.cols) out[r][c] = cov[kk]; }
    return out;
  }

  function analyzePayload(grid, crop, gate_open, rain, params) {
    var g = parseGrid(grid, crop);
    var p = Object.assign(defParams(), params || {});
    var A = analyze(g, gate_open, rain, p);
    var mkeys = ["sprink_active", "active_rocks", "has_mesh", "fields", "grows",
      "withers", "dead", "noharv", "product", "collectable", "nondrop",
      "unreach_water", "dry_rate", "ideal_ticks", "ideal_sec"];
    var metrics = {};
    mkeys.forEach(function (k) { metrics[k] = A[k]; });
    metrics.reach_count = Object.keys(A.reached).length;
    metrics.watered_count = Object.keys(A.watered).length;
    if (metrics.ideal_ticks === Infinity) metrics.ideal_ticks = null;
    return {
      rows: g.rows, cols: g.cols, tiles: grid2d(g), metrics: metrics,
      overlays: {
        reached: setToGrid(g, A.reached), watered: setToGrid(g, A.watered),
        suppressed: setToGrid(g, A.suppressed), sprink_water: setToGrid(g, A.sprink_water),
        colw: setToGrid(g, A.colw), cover: coverToGrid(g, A.cover)
      }
    };
  }

  // ---- seeded RNG (Mulberry32) ----
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function sample(rng, arr, k) {
    var n = arr.length; k = Math.min(k, n);
    var idx = arr.slice();
    for (var i = 0; i < k; i++) {
      var j = i + Math.floor(rng() * (n - i));
      var tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
    }
    return idx.slice(0, k);
  }

  // ---- Sim (stochastic) ----
  function Sim(grid, crop, params, seed) {
    this.g = parseGrid(grid, crop);
    this.p = Object.assign(defParams(), params || {});
    this.rng = mulberry32((seed == null ? (Math.random() * 1e9) | 0 : seed) >>> 0);
    this.reset();
  }
  Sim.prototype.reset = function () {
    var g = this.g;
    this.stage = []; this.wither = []; this.fruit = [];
    for (var r = 0; r < g.rows; r++) {
      this.stage.push(new Array(g.cols).fill(0));
      this.wither.push(new Array(g.cols).fill(false));
      this.fruit.push(new Array(g.cols).fill(false));
    }
    var self = this;
    cells(g, FIELD).forEach(function (rc) { self.stage[rc[0]][rc[1]] = 1; });
    this.day = 0; this.cyc = 0; this.yield_n = 0; this.ticks = 0; this.gate_open = true;
  };
  Sim.prototype.grow_day = function () {
    var A = analyze(this.g, this.gate_open, false, this.p);
    this.day++;
    var self = this;
    cells(this.g, FIELD).forEach(function (rc) {
      var r = rc[0], c = rc[1];
      if (A.watered[key(r, c)] && !self.wither[r][c] && self.stage[r][c] < HARVEST_STAGE)
        self.stage[r][c] = Math.min(HARVEST_STAGE, self.stage[r][c] + self.p.grow_per_day);
    });
  };
  Sim.prototype.dry_tick = function (rain) {
    var A = analyze(this.g, this.gate_open, rain, this.p);
    this.ticks++;
    var self = this;
    cells(this.g, ROCK).forEach(function (rc) {
      var r = rc[0], c = rc[1];
      if (rain || A.suppressed[key(r, c)]) return;
      var cellsIn = diamond(self.g, r, c, self.p.rock_r);
      var pick = sample(self.rng, cellsIn, Math.min(self.p.rock_per_tick, cellsIn.length));
      pick.forEach(function (nn) {
        var nr = nn[0], nc = nn[1];
        if (self.g.t[nr][nc] === FIELD && !A.watered[key(nr, nc)] &&
            !self.wither[nr][nc] && self.stage[nr][nc] >= HARVEST_STAGE) {
          self.wither[nr][nc] = true;
          if (DROPPABLE[self.g.crop[nr][nc]]) self.fruit[nr][nc] = true;
        }
      });
    });
  };
  Sim.prototype.collect = function () {
    var got = 0, self = this;
    cells(this.g, FIELD).forEach(function (rc) { if (self.fruit[rc[0]][rc[1]]) { self.fruit[rc[0]][rc[1]] = false; got++; } });
    cells(this.g, FIELD).forEach(function (rc) { if (self.wither[rc[0]][rc[1]]) { self.wither[rc[0]][rc[1]] = false; self.stage[rc[0]][rc[1]] = HARVEST_STAGE - 1; } });
    this.yield_n += got; this.cyc++;
    return got;
  };
  Sim.prototype._all_mature = function () {
    var A = analyze(this.g, true, false, this.p);
    var self = this;
    return cells(this.g, FIELD).every(function (rc) {
      return !A.watered[key(rc[0], rc[1])] || self.stage[rc[0]][rc[1]] >= HARVEST_STAGE;
    });
  };
  Sim.prototype._dry_remaining = function () {
    var A = analyze(this.g, false, false, this.p);
    var self = this;
    return cells(this.g, FIELD).some(function (rc) {
      var r = rc[0], c = rc[1];
      return !A.watered[key(r, c)] && !self.wither[r][c] &&
             self.stage[r][c] >= HARVEST_STAGE && (A.cover[key(r, c)] || 0) > 0;
    });
  };
  Sim.prototype.run_cycle = function (max_grow_days, max_dry_ticks, rain) {
    max_grow_days = max_grow_days || 10; max_dry_ticks = max_dry_ticks || 400;
    this.gate_open = true;
    var gdays = 0;
    while (!this._all_mature() && gdays < max_grow_days) { this.grow_day(); gdays++; }
    this.gate_open = false;
    var dticks = 0;
    while (this._dry_remaining() && dticks < max_dry_ticks) { this.dry_tick(rain); dticks++; }
    this.gate_open = true;
    var got = this.collect();
    return { grow_days: gdays, dry_ticks: dticks, dry_sec: dticks * 5, yield_: got };
  };

  function simulatePayload(grid, crop, cycles, seed, rain, params) {
    var n = Math.max(1, Math.min(cycles || 20, 200));
    var sim = new Sim(grid, crop, params, seed);
    var cyc = [];
    for (var i = 0; i < n; i++) cyc.push(sim.run_cycle(10, 400, rain));
    var dry = cyc.map(function (c) { return c.dry_sec; });
    var ys = cyc.map(function (c) { return c.yield_; });
    var gd = cyc.map(function (c) { return c.grow_days; });
    var dry_sorted = dry.slice().sort(function (a, b) { return a - b; });
    var p90 = dry_sorted[Math.min(dry_sorted.length - 1, Math.floor(0.9 * dry_sorted.length))];
    var sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
    var g = parseGrid(grid, crop);
    var p = Object.assign(defParams(), params || {});
    var summary = {
      cycles: n,
      yield_total: sum(ys),
      yield_per_cycle: Math.round((sum(ys) / n) * 100) / 100,
      grow_days_avg: Math.round((sum(gd) / n) * 100) / 100,
      dry_sec_avg: Math.round((sum(dry) / n) * 10) / 10,
      dry_sec_p90: p90,
      fields: analyze(g, true, false, p).fields
    };
    return { summary: summary, cycles: cyc };
  }

  global.PokopiaEngine = {
    analyzePayload: analyzePayload,
    simulatePayload: simulatePayload,
    parseGrid: parseGrid, analyze: analyze, toStr: toStr
  };
})(window);
