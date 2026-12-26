/* WildCode 获客雷达 · 雷达动效 + 图形组件（无依赖，Canvas 2D + SVG）
 * HudRadar：圆形扫描雷达。慢速待机 / 快速扫描两种模式；扫描线扫到光点会点亮并留下余辉，
 *           新抓到的线索用 addBlip 打点（带扩散圈），扫描中自动补随机回波。
 * HudCharts：纯 SVG/HTML 图表：趋势柱、横向条形、分布柱、环形占比。
 */
(function () {
  'use strict';
  var TAU = Math.PI * 2;

  function parseAccent() {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb') || '';
      var p = v.split(',').map(function (x) { return parseInt(x, 10); });
      if (p.length === 3 && p.every(function (n) { return isFinite(n); })) return p;
    } catch (e) {}
    return [138, 149, 166];
  }
  function rgba(rgb, a) { return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')'; }
  function colorA(color, a) {
    var c = String(color || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(c)) {
      var n = parseInt(c.slice(1), 16);
      return rgba([(n >> 16) & 255, (n >> 8) & 255, n & 255], a);
    }
    if (/^#[0-9a-fA-F]{3}$/.test(c)) {
      var n2 = parseInt(c.slice(1).split('').map(function (x) { return x + x; }).join(''), 16);
      return rgba([(n2 >> 16) & 255, (n2 >> 8) & 255, n2 & 255], a);
    }
    var m = c.match(/^rgba?\(([^)]+)\)$/);
    if (m) { var q = m[1].split(',').map(function (x) { return parseFloat(x); }); return rgba([q[0] | 0, q[1] | 0, q[2] | 0], a); }
    return 'rgba(236,237,239,' + a + ')';
  }

  // ---------------- 雷达 ----------------
  function HudRadar(canvas, opts) {
    opts = opts || {};
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = opts.mode === 'active' ? 'active' : 'idle';
    this.size = opts.size || 240;
    this.angle = opts.startAngle != null ? opts.startAngle : -0.7;
    this.speed = this.mode === 'active' ? 2.3 : 0.42;
    this.blips = [];
    this.pulses = [];
    this.alive = true;
    this.last = performance.now();
    this.accent = parseAccent();
    this.accentAt = 0;
    this.autoAt = 0;
    this.pulseAt = 0;
    this.palette = opts.palette || ['#ff8a7c', '#e0bf7f', '#7cc2a3', '#9fe8ff', '#c9a8ff'];
    this._loop = this._loop.bind(this);
    this._resize();
    var self = this;
    try { this._ro = new ResizeObserver(function () { self._resize(); }); this._ro.observe(canvas); } catch (e) {}
    this.raf = requestAnimationFrame(this._loop);
    if (Array.isArray(opts.seed)) opts.seed.forEach(function (b) { self.blip(b, { quiet: true }); });
  }
  HudRadar.prototype._resize = function () {
    var w = this.cv.clientWidth || this.size, h = this.cv.clientHeight || w;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h; this.dpr = dpr;
    this.cv.width = Math.max(1, Math.round(w * dpr));
    this.cv.height = Math.max(1, Math.round(h * dpr));
  };
  HudRadar.prototype.setMode = function (m) { this.mode = m === 'active' ? 'active' : 'idle'; return this; };
  HudRadar.prototype.blip = function (o, extra) {
    o = o || {};
    var now = performance.now();
    var b = {
      ang: o.ang != null ? o.ang : (Math.random() * TAU),
      r: o.r != null ? Math.max(0.12, Math.min(0.94, o.r)) : (0.25 + Math.random() * 0.62),
      color: o.color || null,
      strong: !!o.strong,
      born: now,
      hit: (extra && extra.quiet) || o.quiet ? now - 3200 : now,
      ping: (extra && extra.quiet) || o.quiet ? 0 : now,
    };
    this.blips.push(b);
    if (this.blips.length > 48) this.blips.splice(0, this.blips.length - 48);
    return b;
  };
  HudRadar.prototype.burst = function (n, color) {
    n = n || 4;
    for (var i = 0; i < n; i++) {
      this.blip({ color: color || this.palette[i % this.palette.length], r: 0.22 + Math.random() * 0.66, strong: i === 0 });
    }
    return this;
  };
  HudRadar.prototype.destroy = function () {
    this.alive = false;
    try { cancelAnimationFrame(this.raf); } catch (e) {}
    try { if (this._ro) this._ro.disconnect(); } catch (e) {}
  };
  HudRadar.prototype._crossed = function (prev, cur, ang) {
    var moved = ((cur - prev) % TAU + TAU) % TAU;
    var d = ((ang - prev) % TAU + TAU) % TAU;
    return moved > 0 && d > 0 && d <= moved + 0.001;
  };
  HudRadar.prototype._loop = function (now) {
    if (!this.alive) return;
    if (!this.cv.isConnected) { this.destroy(); return; }
    var dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    if (now - this.accentAt > 600) { this.accent = parseAccent(); this.accentAt = now; }
    var target = this.mode === 'active' ? 2.35 : 0.42;
    this.speed += (target - this.speed) * Math.min(1, dt * 3.2);
    var prev = this.angle;
    this.angle = (this.angle + this.speed * dt) % TAU;

    // 回波：扫描中自动补一些弱回波，待机时更稀疏
    if (!this.blips.length || now - this.autoAt > (this.mode === 'active' ? 460 + Math.random() * 360 : 2100 + Math.random() * 1200)) {
      this.autoAt = now;
      this.blip({ color: this.mode === 'active' && Math.random() < 0.45 ? this.palette[(Math.random() * this.palette.length) | 0] : null, strong: false, r: 0.2 + Math.random() * 0.68 });
    }
    if (this.mode === 'active' && now - this.pulseAt > 1050) { this.pulseAt = now; this.pulses.push({ t: now }); }
    for (var i = 0; i < this.blips.length; i++) {
      var b = this.blips[i];
      if (this._crossed(prev, this.angle, b.ang)) b.hit = now;
    }
    this.pulses = this.pulses.filter(function (p) { return now - p.t < 2200; });
    this.blips = this.blips.filter(function (b) { return now - b.hit < 9000 && now - b.born < 60000; });
    if (document.hidden) { this.raf = requestAnimationFrame(this._loop); return; }
    this._draw(now);
    this.raf = requestAnimationFrame(this._loop);
  };
  HudRadar.prototype._draw = function (now) {
    var ctx = this.ctx, w = this.w, h = this.h, dpr = this.dpr || 1;
    if (!w || !h) { this._resize(); w = this.w; h = this.h; }
    var acc = this.accent;
    var cx = w / 2, cy = h / 2, R = Math.max(20, Math.min(w, h) / 2 - 7);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 底盘
    var bg = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
    bg.addColorStop(0, 'rgba(7,11,15,0.62)');
    bg.addColorStop(0.72, 'rgba(7,11,15,0.46)');
    bg.addColorStop(1, 'rgba(7,11,15,0.18)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();

    // 距离圈
    for (var k = 1; k <= 4; k++) {
      ctx.beginPath(); ctx.arc(cx, cy, R * k / 4, 0, TAU);
      ctx.strokeStyle = rgba(acc, k === 4 ? 0.42 : 0.16);
      ctx.lineWidth = k === 4 ? 1.3 : 1;
      ctx.stroke();
    }
    // 刻度
    for (var deg = 0; deg < 360; deg += 5) {
      var a = (deg - 90) * Math.PI / 180;
      var big = deg % 30 === 0;
      var r1 = R - (big ? 8 : 4), r2 = R - 1;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.strokeStyle = rgba(acc, big ? 0.55 : 0.24); ctx.lineWidth = 1; ctx.stroke();
    }
    // 十字准线
    ctx.strokeStyle = rgba(acc, 0.1); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

    // 扫描扇面（拖尾靠 conic gradient）
    var arcFrac = 0.22;
    if (typeof ctx.createConicGradient === 'function') {
      var g = ctx.createConicGradient(this.angle - arcFrac * TAU, cx, cy);
      g.addColorStop(0, rgba(acc, 0));
      g.addColorStop(1 - arcFrac, rgba(acc, 0));
      g.addColorStop(1 - arcFrac * 0.6, rgba(acc, 0.05));
      g.addColorStop(1 - arcFrac * 0.22, rgba(acc, 0.14));
      g.addColorStop(1, rgba(acc, 0.34));
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R - 0.5, 0, TAU); ctx.clip();
      ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R - 0.5, this.angle - arcFrac * TAU, this.angle); ctx.closePath();
      ctx.fillStyle = rgba(acc, 0.14); ctx.fill();
    }
    // 扫描前沿亮线
    var ax = Math.cos(this.angle), ay = Math.sin(this.angle);
    ctx.save();
    ctx.strokeStyle = rgba(acc, 0.95); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.shadowColor = rgba(acc, 0.9); ctx.shadowBlur = 9;
    ctx.beginPath(); ctx.moveTo(cx + ax * 3, cy + ay * 3); ctx.lineTo(cx + ax * (R - 1), cy + ay * (R - 1)); ctx.stroke();
    ctx.restore();

    // 扫描中：中心向外扩散的脉冲圈
    for (var pi = 0; pi < this.pulses.length; pi++) {
      var p = (now - this.pulses[pi].t) / 2200;
      if (p < 0 || p > 1) continue;
      ctx.beginPath(); ctx.arc(cx, cy, R * (0.14 + 0.86 * p), 0, TAU);
      ctx.strokeStyle = rgba(acc, (1 - p) * 0.3); ctx.lineWidth = 1.2; ctx.stroke();
    }

    // 光点
    for (var i = 0; i < this.blips.length; i++) {
      var b = this.blips[i];
      var bx = cx + Math.cos(b.ang) * b.r * R, by = cy + Math.sin(b.ang) * b.r * R;
      var col = b.color || ('rgb(' + acc.join(',') + ')');
      var persist = Math.exp(-(now - b.hit) / 2600);
      if (now - b.hit > 0 && persist > 0.03) {
        ctx.save();
        ctx.shadowColor = colorA(col, 0.9); ctx.shadowBlur = (b.strong ? 12 : 7) * persist;
        ctx.fillStyle = colorA(col, 0.25 + 0.75 * persist);
        ctx.beginPath(); ctx.arc(bx, by, b.strong ? 3.4 : 2.3, 0, TAU); ctx.fill();
        ctx.restore();
      }
      if (b.ping) {
        var pt = now - b.ping;
        var dur = b.strong ? 1200 : 850;
        if (pt >= 0 && pt < dur) {
          var pp = pt / dur;
          ctx.beginPath(); ctx.arc(bx, by, 4 + (b.strong ? 18 : 11) * pp, 0, TAU);
          ctx.strokeStyle = colorA(col, (1 - pp) * 0.65); ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
    }

    // 中心
    ctx.fillStyle = rgba(acc, 0.95);
    ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(acc, 0.35); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, TAU); ctx.stroke();
  };

  // ---------------- 图表 ----------------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function fmt(n) { return Number(n || 0).toLocaleString('zh-CN'); }

  // 竖向柱（近 N 天趋势）：底柱 = 总量，内柱 = 候选
  function columns(days, opts) {
    opts = opts || {};
    var list = Array.isArray(days) ? days : [];
    if (!list.length) return '<div class="empty" style="padding:14px">暂无数据</div>';
    var max = Math.max(1, Math.max.apply(null, list.map(function (d) { return d.raw || 0; })));
    var body = list.map(function (d) {
      var hRaw = d.raw ? Math.max(4, Math.round((d.raw || 0) / max * 100)) : 0;
      var hCand = d.cand ? Math.max(2, Math.round((d.cand || 0) / max * 100)) : 0;
      return '<div class="ch-col" title="' + esc(d.label) + ' · 消息 ' + d.raw + ' · 候选 ' + (d.cand || 0) + '">' +
        '<div class="ch-colbar"><i class="raw" style="--h:' + hRaw + '%"></i>' + (d.cand ? '<i class="cand" style="--h:' + hCand + '%"></i>' : '') + '</div>' +
        '<span class="ch-collb">' + esc(String(d.label || '').replace(/^\d+\//, '')) + '</span></div>';
    }).join('');
    return '<div class="ch ch-cols" style="--n:' + list.length + '">' + body + '</div>';
  }

  // 横向条形
  function bars(items, opts) {
    opts = opts || {};
    var list = Array.isArray(items) ? items : [];
    var max = opts.max || Math.max(1, Math.max.apply(null, list.map(function (i) { return i.value || 0; }).concat([1])));
    if (!list.length) return '<div class="empty" style="padding:14px">暂无数据</div>';
    var body = list.map(function (it) {
      var v = it.value || 0;
      var pct = v ? Math.max(5, Math.round(v / max * 100)) : 0;
      var col = it.color || 'var(--color-brand)';
      return '<div class="ch-bar" title="' + esc(it.label) + ' ' + fmt(v) + (it.sub ? ' · ' + esc(it.sub) : '') + '">' +
        '<span class="ch-bl">' + esc(it.label) + '</span>' +
        '<div class="ch-bt"><i style="--w:' + pct + '%;--c:' + col + '"></i></div>' +
        '<b class="ch-bv">' + fmt(v) + '</b></div>';
    }).join('');
    return '<div class="ch ch-bars">' + body + '</div>';
  }

  // 分布柱（得分五档等）
  function histogram(values, opts) {
    opts = opts || {};
    var labels = opts.labels || [];
    var list = Array.isArray(values) ? values : [];
    var cols = opts.colors || [];
    var max = Math.max(1, Math.max.apply(null, list.concat([1])));
    var body = list.map(function (v, i) {
      var pct = v ? Math.max(5, Math.round(v / max * 100)) : 0;
      var col = cols[i] || 'var(--color-brand)';
      return '<div class="ch-hcol" title="' + esc(labels[i] || '') + ' · ' + fmt(v) + ' 条">' +
        '<span class="ch-hv">' + (v || '') + '</span>' +
        '<div class="ch-hbar"><i style="--h:' + pct + '%;--c:' + col + '"></i></div>' +
        '<span class="ch-hl">' + esc(labels[i] || '') + '</span></div>';
    }).join('');
    return '<div class="ch ch-hist" style="--n:' + Math.max(1, list.length) + '">' + body + '</div>';
  }

  // 环形占比
  function donut(segs, opts) {
    opts = opts || {};
    var list = (Array.isArray(segs) ? segs : []).map(function (s) { return { label: s.label, value: Number(s.value) || 0, color: s.color || 'var(--color-brand)' }; });
    var total = opts.total != null ? opts.total : list.reduce(function (a, s) { return a + s.value; }, 0);
    var size = opts.size || 124, sw = opts.stroke || 12;
    var r = (size - sw) / 2, c = size / 2, C = TAU * r;
    var off = 0, arcs = '';
    list.forEach(function (s) {
      if (!s.value || !total) return;
      var len = s.value / total * C;
      var dash = Math.max(0, len - 1.5);
      arcs += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + s.color + '" stroke-width="' + sw + '" stroke-dasharray="' + dash + ' ' + (C - dash) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>';
      off += len;
    });
    var cv = opts.centerValue != null ? opts.centerValue : fmt(total);
    var svg = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="' + sw + '"/>' + arcs +
      '<text x="' + c + '" y="' + (c + (opts.caption ? -1 : 4)) + '" text-anchor="middle" class="ch-dnum">' + esc(cv) + '</text>' +
      (opts.caption ? '<text x="' + c + '" y="' + (c + 15) + '" text-anchor="middle" class="ch-dcap">' + esc(opts.caption) + '</text>' : '') +
      '</svg>';
    var legend = list.map(function (s) {
      return '<div class="ch-lgi"><em style="background:' + s.color + '"></em><span>' + esc(s.label) + '</span><b>' + fmt(s.value) + '</b></div>';
    }).join('');
    return '<div class="ch ch-donut">' + svg + '<div class="ch-lgd2">' + legend + '</div></div>';
  }

  // 得分数组（0–1 或 0–100）分五档
  function scoreBuckets(scores, scale) {
    var out = [0, 0, 0, 0, 0];
    (scores || []).forEach(function (s) {
      var v = Number(s) || 0;
      if (scale === 100) v = v / 100;
      out[Math.min(4, Math.max(0, Math.floor(v / 0.2)))]++;
    });
    return out;
  }

  window.HudRadar = HudRadar;
  window.HudCharts = { columns: columns, bars: bars, histogram: histogram, donut: donut, scoreBuckets: scoreBuckets, colorA: colorA };
})();