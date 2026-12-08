// DELIVERY ROBOT v1.2 — High-Detail Procedural CAD Geometry & High-Res PBR Textures
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  function makeCanvasTex(gl, w, h, drawFn, repeat) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    drawFn(c.getContext('2d'), w, h);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const isPow2 = v => (v & (v - 1)) === 0;
    if (isPow2(w) && isPow2(h)) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.generateMipmap(gl.TEXTURE_2D);
    } else {
      // WebGL 1 requires LINEAR + CLAMP_TO_EDGE (no mipmap) for NPOT textures — prevents black render!
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    return t;
  }

  function createMesh(gl, v, n, u, idx) {
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const nb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(n), gl.STATIC_DRAW);
    const ub = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ub);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(u), gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    return { vb, nb, ub, ib, count: idx.length };
  }

  function buildBeveledBox(gl, b) {
    b = b || 0.055;
    const p = [], n = [], u = [], idx = [], h = 0.5, i = h - b;
    function q(v0, v1, v2, v3) {
      const e1 = [v1[0]-v0[0], v1[1]-v0[1], v1[2]-v0[2]];
      const e2 = [v2[0]-v0[0], v2[1]-v0[1], v2[2]-v0[2]];
      let nx = e1[1]*e2[2] - e1[2]*e2[1];
      let ny = e1[2]*e2[0] - e1[0]*e2[2];
      let nz = e1[0]*e2[1] - e1[1]*e2[0];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const bs = p.length / 3;
      [v0, v1, v2, v3].forEach(v => { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); });
      u.push(0, 1, 1, 1, 1, 0, 0, 0);
      idx.push(bs, bs+1, bs+2, bs, bs+2, bs+3);
    }
    q([-i,-i,h],[i,-i,h],[i,i,h],[-i,i,h]);
    q([-i,i,-h],[i,i,-h],[i,-i,-h],[-i,-i,-h]);
    q([h,-i,-i],[h,i,-i],[h,i,i],[h,-i,i]);
    q([-h,i,-i],[-h,-i,-i],[-h,-i,i],[-h,i,i]);
    q([i,h,-i],[-i,h,-i],[-i,h,i],[i,h,i]);
    q([-i,-h,-i],[i,-h,-i],[i,-h,i],[-i,-h,i]);
    q([-i,-h,i],[i,-h,i],[i,-i,h],[-i,-i,h]);
    q([i,h,i],[-i,h,i],[-i,i,h],[i,i,h]);
    q([h,-i,i],[h,i,i],[i,i,h],[i,-i,h]);
    q([-h,i,i],[-h,-i,i],[-i,-i,h],[-i,i,h]);
    q([i,-h,-i],[-i,-h,-i],[-i,-i,-h],[i,-i,-h]);
    q([-i,h,-i],[i,h,-i],[i,i,-h],[-i,i,-h]);
    q([h,i,-i],[h,-i,-i],[i,-i,-h],[i,i,-h]);
    q([-h,-i,-i],[-h,i,-i],[-i,i,-h],[-i,-i,-h]);
    q([h,-i,-i],[i,-h,-i],[i,-h,i],[h,-i,i]);
    q([i,h,-i],[h,i,-i],[h,i,i],[i,h,i]);
    q([-i,-h,-i],[-h,-i,-i],[-h,-i,i],[-i,-h,i]);
    q([-h,i,-i],[-i,h,-i],[-i,h,i],[-h,i,i]);
    return createMesh(gl, p, n, u, idx);
  }

  // Continuous 3D Mountain Proving Ground Heightmap Mesh (1:1 exact match with MB.Physics.fieldHeightAt!)
  function buildFieldTerrainMesh(gl) {
    const hFn = (MB.Physics && MB.Physics.fieldHeightAt) ? MB.Physics.fieldHeightAt : (() => 0);
    const nx = 72, ny = 56;
    const x0 = -4.6, x1 = 4.6, y0 = -3.6, y1 = 3.6;
    const p = [], n = [], u = [], idx = [];
    const eps = 0.035;
    for (let iy = 0; iy <= ny; iy++) {
      const ty = iy / ny;
      const y = y0 + (y1 - y0) * ty;
      for (let ix = 0; ix <= nx; ix++) {
        const tx = ix / nx;
        const x = x0 + (x1 - x0) * tx;
        const z = hFn(x, y);
        const dzdx = (hFn(x + eps, y) - hFn(x - eps, y)) / (2 * eps);
        const dzdy = (hFn(x, y + eps) - hFn(x, y - eps)) / (2 * eps);
        const nl = Math.hypot(-dzdx, -dzdy, 1) || 1;
        p.push(x, y, z);
        n.push(-dzdx / nl, -dzdy / nl, 1 / nl);
        u.push(x * 0.48, y * 0.48);
      }
    }
    const stride = nx + 1;
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Curved Mountain Stream Water Surface Ribbon following MB.Physics.streamCenterX(y)
  function buildStreamWaterMesh(gl) {
    const scFn = (MB.Physics && MB.Physics.streamCenterX) ? MB.Physics.streamCenterX : (() => -0.55);
    const ny = 48, nx = 6;
    const y0 = -3.5, y1 = 3.5, halfW = 0.64;
    const p = [], n = [], u = [], idx = [];
    for (let iy = 0; iy <= ny; iy++) {
      const ty = iy / ny;
      const y = y0 + (y1 - y0) * ty;
      const cx = scFn(y);
      for (let ix = 0; ix <= nx; ix++) {
        const tx = ix / nx;
        const x = cx + (tx - 0.5) * 2 * halfW;
        // Slight 3mm natural water meniscus ripple across channel
        const z = Math.sin(tx * Math.PI) * 0.003;
        p.push(x, y, z);
        n.push(0, 0, 1);
        u.push(tx * 1.2, y * 1.35);
      }
    }
    const stride = nx + 1;
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Alpine Conifer Tree Cone (radius 0.5 at z=-0.5 tapering to tip at z=+0.5)
  function buildConeMesh(gl, segs) {
    segs = segs || 14;
    const p = [], n = [], u = [], idx = [];
    const slope = 0.5 / Math.hypot(0.5, 1.0);
    const nz = 0.5 / Math.hypot(0.5, 1.0);
    const nr = 1.0 / Math.hypot(0.5, 1.0);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = 0.5 * (a0 + a1);
      const bs = p.length / 3;
      p.push(
        Math.cos(a0) * 0.5, Math.sin(a0) * 0.5, -0.5,
        Math.cos(a1) * 0.5, Math.sin(a1) * 0.5, -0.5,
        0, 0, 0.5
      );
      n.push(
        Math.cos(a0) * nr, Math.sin(a0) * nr, nz,
        Math.cos(a1) * nr, Math.sin(a1) * nr, nz,
        Math.cos(am) * nr, Math.sin(am) * nr, nz
      );
      u.push(i / segs, 1, (i + 1) / segs, 1, (i + 0.5) / segs, 0);
      idx.push(bs, bs + 1, bs + 2);
    }
    // Bottom cap
    const bc = p.length / 3;
    p.push(0, 0, -0.5); n.push(0, 0, -1); u.push(0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      p.push(Math.cos(a) * 0.5, Math.sin(a) * 0.5, -0.5);
      n.push(0, 0, -1);
      u.push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
    }
    for (let i = 0; i < segs; i++) idx.push(bc, bc + 1 + i + 1, bc + 1 + i);
    void slope;
    return createMesh(gl, p, n, u, idx);
  }

  // Organic Faceted Alpine Granite Boulder Mesh (radius ~0.5)
  function buildRockMesh(gl) {
    const latS = 7, lonS = 10;
    const p = [], n = [], u = [], idx = [];
    function rockR(th, ph) {
      const bump = 1.0 + 0.14 * Math.sin(th * 3.1 + 0.5) * Math.cos(ph * 2.7)
        + 0.09 * Math.cos(th * 5.0 - ph * 3.0)
        + 0.06 * Math.sin(ph * 4.3 + 1.1);
      return 0.48 * bump;
    }
    const grid = [];
    for (let j = 0; j <= latS; j++) {
      const v = j / latS;
      const th = v * Math.PI;
      const row = [];
      for (let i = 0; i <= lonS; i++) {
        const uu = i / lonS;
        const ph = uu * Math.PI * 2;
        const r = rockR(th, ph);
        const sx = Math.sin(th) * Math.cos(ph) * r;
        const sy = Math.sin(th) * Math.sin(ph) * r;
        const sz = Math.cos(th) * r * 0.82;
        row.push([sx, sy, sz, uu, v]);
      }
      grid.push(row);
    }
    for (let j = 0; j < latS; j++) {
      for (let i = 0; i < lonS; i++) {
        const v0 = grid[j][i], v1 = grid[j + 1][i], v2 = grid[j + 1][i + 1], v3 = grid[j][i + 1];
        const tris = [[v0, v1, v2], [v0, v2, v3]];
        for (const t of tris) {
          const e1 = [t[1][0]-t[0][0], t[1][1]-t[0][1], t[1][2]-t[0][2]];
          const e2 = [t[2][0]-t[0][0], t[2][1]-t[0][1], t[2][2]-t[0][2]];
          let nx = e1[1]*e2[2] - e1[2]*e2[1], ny = e1[2]*e2[0] - e1[0]*e2[2], nz = e1[0]*e2[1] - e1[1]*e2[0];
          const l = Math.hypot(nx, ny, nz);
          if (l < 1e-6) continue;
          nx /= l; ny /= l; nz /= l;
          const bs = p.length / 3;
          for (const v of t) { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); u.push(v[3] * 2, v[4] * 2); }
          idx.push(bs, bs + 1, bs + 2);
        }
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Tall Alpine Grass Tuft (5 crossed tapered blades rooted at z=0, height=1.0, double-sided!)
  function buildGrassTuftMesh(gl) {
    const p = [], n = [], u = [], idx = [];
    const blades = [
      { ox:  0.00, oy:  0.00, ang: 0.2,  lean: 0.14, h: 1.00, w: 0.075 },
      { ox:  0.05, oy:  0.04, ang: 1.45, lean: 0.22, h: 0.92, w: 0.068 },
      { ox: -0.05, oy:  0.03, ang: 2.60, lean: 0.20, h: 0.86, w: 0.068 },
      { ox:  0.03, oy: -0.05, ang: 3.90, lean: 0.25, h: 0.95, w: 0.070 },
      { ox: -0.04, oy: -0.04, ang: 5.15, lean: 0.18, h: 0.82, w: 0.065 }
    ];
    for (const b of blades) {
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
      const px = -sa * b.w * 0.5, py = ca * b.w * 0.5;
      const lx = ca * b.lean, ly = sa * b.lean;
      const v0 = [b.ox - px, b.oy - py, 0];
      const v1 = [b.ox + px, b.oy + py, 0];
      const v2 = [b.ox + lx, b.oy + ly, b.h];
      // Front face + Back face so grass is rich from every 360° camera angle
      const bs = p.length / 3;
      p.push(...v0, ...v1, ...v2, ...v1, ...v0, ...v2);
      n.push(ca, sa, 0.35, ca, sa, 0.35, ca, sa, 0.55, -ca, -sa, 0.35, -ca, -sa, 0.35, -ca, -sa, 0.55);
      u.push(0, 1, 1, 1, 0.5, 0, 1, 1, 0, 1, 0.5, 0);
      idx.push(bs, bs + 1, bs + 2, bs + 3, bs + 4, bs + 5);
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Sculpted Curved 3D-Printed PETG Wheel Mudguard / Splash Fender Arch (fits Ø150 mm off-road tires!)
  function buildMudguardMesh(gl) {
    const segs = 14;
    const rIn = 0.086, rOut = 0.090, halfW = 0.040;
    const aStart = -Math.PI * 0.44, aEnd = Math.PI * 0.56; // Covers front edge to extended rear mudflap!
    const p = [], n = [], u = [], idx = [];
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const a0 = aStart + (aEnd - aStart) * t0;
      const a1 = aStart + (aEnd - aStart) * t1;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      // Outer arch surface (in XZ wheel plane, width along Y)
      let bs = p.length / 3;
      p.push(
        s0*rOut, -halfW, c0*rOut,  s1*rOut, -halfW, c1*rOut,
        s1*rOut,  halfW, c1*rOut,  s0*rOut,  halfW, c0*rOut
      );
      n.push(s0,0,c0, s1,0,c1, s1,0,c1, s0,0,c0);
      u.push(t0,0, t1,0, t1,1, t0,1);
      idx.push(bs,bs+1,bs+2, bs,bs+2,bs+3);
      // Inner arch surface
      bs = p.length / 3;
      p.push(
        s0*rIn,  halfW, c0*rIn,  s1*rIn,  halfW, c1*rIn,
        s1*rIn, -halfW, c1*rIn,  s0*rIn, -halfW, c0*rIn
      );
      n.push(-s0,0,-c0, -s1,0,-c1, -s1,0,-c1, -s0,0,-c0);
      u.push(t0,1, t1,1, t1,0, t0,0);
      idx.push(bs,bs+1,bs+2, bs,bs+2,bs+3);
      // Side walls (left & right rim edges of fender)
      for (const sgn of [-1, 1]) {
        bs = p.length / 3;
        const y = sgn * halfW;
        if (sgn > 0) {
          p.push(s0*rIn,y,c0*rIn, s0*rOut,y,c0*rOut, s1*rOut,y,c1*rOut, s1*rIn,y,c1*rIn);
        } else {
          p.push(s0*rOut,y,c0*rOut, s0*rIn,y,c0*rIn, s1*rIn,y,c1*rIn, s1*rOut,y,c1*rOut);
        }
        n.push(0,sgn,0, 0,sgn,0, 0,sgn,0, 0,sgn,0);
        u.push(t0,0, t0,1, t1,1, t1,0);
        idx.push(bs,bs+1,bs+2, bs,bs+2,bs+3);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Exact CNC Laser-Cut 2D Polygon Extruded Sheet-Metal Plate (zero protruding corners, true flush chamfer fit!)
  function buildFlatPlatePoly(gl, pts, thick) {
    const hz = (thick || 0.0025) * 0.5;
    const p = [], n = [], u = [], idx = [];
    // Compute centroid for clean fan triangulation of convex polygon top & bottom faces
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= pts.length; cy /= pts.length;

    // Top face (+Z)
    const topC = p.length / 3;
    p.push(cx, cy, hz); n.push(0, 0, 1); u.push((cx - 0.09) * 5.0, (cy + 0.20) * 2.5);
    for (let i = 0; i < pts.length; i++) {
      p.push(pts[i][0], pts[i][1], hz); n.push(0, 0, 1);
      u.push((pts[i][0] - 0.09) * 5.0, (pts[i][1] + 0.20) * 2.5);
    }
    for (let i = 0; i < pts.length; i++) {
      idx.push(topC, topC + 1 + i, topC + 1 + ((i + 1) % pts.length));
    }

    // Bottom face (-Z)
    const botC = p.length / 3;
    p.push(cx, cy, -hz); n.push(0, 0, -1); u.push((cx - 0.09) * 5.0, (cy + 0.20) * 2.5);
    for (let i = 0; i < pts.length; i++) {
      p.push(pts[i][0], pts[i][1], -hz); n.push(0, 0, -1);
      u.push((pts[i][0] - 0.09) * 5.0, (pts[i][1] + 0.20) * 2.5);
    }
    for (let i = 0; i < pts.length; i++) {
      idx.push(botC, botC + 1 + ((i + 1) % pts.length), botC + 1 + i);
    }

    // Vertical laser-cut perimeter edge walls
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      // Outward normal for CCW polygon is (dy/l, -dx/l, 0)
      const nx = dy / l, ny = -dx / l;
      const bs = p.length / 3;
      p.push(a[0], a[1], -hz, b[0], b[1], -hz, b[0], b[1], hz, a[0], a[1], hz);
      for (let t = 0; t < 4; t++) n.push(nx, ny, 0);
      u.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(bs, bs + 1, bs + 2, bs, bs + 2, bs + 3);
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Multi-polygon extruded laser-cut CNC sheet-metal plate with REAL PHYSICAL THROUGH-SLOTS (light & internals visible through slots!)
  function buildMultiPolyPlate(gl, polys, thick) {
    const hz = (thick || 0.0028) * 0.5;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let pi = 0; pi < polys.length; pi++) {
      for (let i = 0; i < polys[pi].length; i++) {
        const px = polys[pi][i][0], py = polys[pi][i][1];
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
    }
    const spanX = (maxX - minX) || 1, spanY = (maxY - minY) || 1;
    const p = [], n = [], u = [], idx = [];
    for (let pi = 0; pi < polys.length; pi++) {
      const pts = polys[pi];
      let cx = 0, cy = 0;
      for (let i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; }
      cx /= pts.length; cy /= pts.length;
      const topC = p.length / 3;
      p.push(cx, cy, hz); n.push(0, 0, 1); u.push((cx - minX) / spanX, (cy - minY) / spanY);
      for (let i = 0; i < pts.length; i++) {
        p.push(pts[i][0], pts[i][1], hz); n.push(0, 0, 1);
        u.push((pts[i][0] - minX) / spanX, (pts[i][1] - minY) / spanY);
      }
      for (let i = 0; i < pts.length; i++) idx.push(topC, topC + 1 + i, topC + 1 + ((i + 1) % pts.length));

      const botC = p.length / 3;
      p.push(cx, cy, -hz); n.push(0, 0, -1); u.push((cx - minX) / spanX, (cy - minY) / spanY);
      for (let i = 0; i < pts.length; i++) {
        p.push(pts[i][0], pts[i][1], -hz); n.push(0, 0, -1);
        u.push((pts[i][0] - minX) / spanX, (pts[i][1] - minY) / spanY);
      }
      for (let i = 0; i < pts.length; i++) idx.push(botC, botC + 1 + ((i + 1) % pts.length), botC + 1 + i);

      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const nx = dy / l, ny = -dx / l, bs = p.length / 3;
        p.push(a[0], a[1], -hz, b[0], b[1], -hz, b[0], b[1], hz, a[0], a[1], hz);
        for (let t = 0; t < 4; t++) n.push(nx, ny, 0);
        u.push(0, 0, 1, 0, 1, 1, 0, 1);
        idx.push(bs, bs + 1, bs + 2, bs, bs + 2, bs + 3);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Exact Laser-Cut 2.8 mm Steel Rear Fan Wall Tile (44×44 mm in YZ plane) with TRUE 32-Segment Circular Ø38 mm Through-Hole!
  function buildFanWallHole(gl, halfY, halfZ, rHole, thick) {
    const hx = (thick || 0.0028) * 0.5;
    const segs = 32;
    const p = [], n = [], u = [], idx = [];
    const ringIn = [], ringOut = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const tY = Math.abs(ca) > 1e-6 ? halfY / Math.abs(ca) : 1e9;
      const tZ = Math.abs(sa) > 1e-6 ? halfZ / Math.abs(sa) : 1e9;
      const sc = Math.min(tY, tZ);
      ringIn.push([ca * rHole, sa * rHole]);
      ringOut.push([ca * sc, sa * sc]);
    }
    // Outer (-X) and Inner (+X) faces
    for (const dirX of [-1, 1]) {
      const xF = dirX * hx;
      const bs = p.length / 3;
      for (let i = 0; i <= segs; i++) {
        const iy = ringIn[i][0], iz = ringIn[i][1];
        const oy = ringOut[i][0], oz = ringOut[i][1];
        p.push(xF, iy, iz, xF, oy, oz);
        n.push(dirX, 0, 0, dirX, 0, 0);
        u.push(iy / (halfY * 2) + 0.5, iz / (halfZ * 2) + 0.5, oy / (halfY * 2) + 0.5, oz / (halfZ * 2) + 0.5);
      }
      for (let i = 0; i < segs; i++) {
        const k = bs + i * 2;
        if (dirX < 0) idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
        else idx.push(k, k + 3, k + 1, k, k + 2, k + 3);
      }
    }
    // Smooth cylindrical inner bore cut-wall (normals pointing radially inward toward fan center!)
    const bsB = p.length / 3;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const iy = ringIn[i][0], iz = ringIn[i][1];
      p.push(-hx, iy, iz, hx, iy, iz);
      n.push(0, -ca, -sa, 0, -ca, -sa);
      u.push(i / segs, 0, i / segs, 1);
    }
    for (let i = 0; i < segs; i++) {
      const k = bsB + i * 2;
      idx.push(k, k + 2, k + 3, k, k + 3, k + 1);
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Smooth Real-Life 40×40 mm Welded Chrome Wire Fan Finger Guard (3 smooth 32-seg torus rings + 4 radial struts + 4 M3 mounting eyelets!)
  function buildFanGuard40Mesh(gl) {
    const p = [], n = [], u = [], idx = [];
    function addTorusYZ(xOff, cy, cz, R, rWire, segU, segV) {
      const bs = p.length / 3;
      for (let i = 0; i <= segU; i++) {
        const th = (i / segU) * Math.PI * 2, ct = Math.cos(th), st = Math.sin(th);
        for (let j = 0; j <= segV; j++) {
          const ph = (j / segV) * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
          const rr = R + rWire * cp;
          p.push(xOff + rWire * sp, cy + rr * ct, cz + rr * st);
          n.push(sp, cp * ct, cp * st);
          u.push(i / segU, j / segV);
        }
      }
      const stride = segV + 1;
      for (let i = 0; i < segU; i++) {
        for (let j = 0; j < segV; j++) {
          const a = bs + i * stride + j;
          const b = bs + (i + 1) * stride + j;
          idx.push(a, b, b + 1, a, b + 1, a + 1);
        }
      }
    }
    function addWireSeg(pA, pB, rWire, segV) {
      let dx = pB[0] - pA[0], dy = pB[1] - pA[1], dz = pB[2] - pA[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len; dy /= len; dz /= len;
      let rx = 1, ry = 0, rz = 0;
      if (Math.abs(dx) > 0.9) { rx = 0; ry = 1; rz = 0; }
      let bx = dy * rz - dz * ry, by = dz * rx - dx * rz, bz = dx * ry - dy * rx;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const ux = by * dz - bz * dy, uy = bz * dx - bx * dz, uz = bx * dy - by * dx;
      const bs = p.length / 3;
      for (let e = 0; e < 2; e++) {
        const pt = e === 0 ? pA : pB;
        for (let j = 0; j <= segV; j++) {
          const ph = (j / segV) * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
          const nx = bx * cp + ux * sp, ny = by * cp + uy * sp, nz = bz * cp + uz * sp;
          p.push(pt[0] + nx * rWire, pt[1] + ny * rWire, pt[2] + nz * rWire);
          n.push(nx, ny, nz);
          u.push(e, j / segV);
        }
      }
      const stride = segV + 1;
      for (let j = 0; j < segV; j++) {
        idx.push(bs + j, bs + stride + j, bs + stride + j + 1, bs + j, bs + stride + j + 1, bs + j + 1);
      }
    }
    // 3 smooth concentric chrome rings sitting 2.2 mm proud of the fan face (-X)
    addTorusYZ(-0.0022, 0, 0, 0.0070, 0.00068, 28, 7);
    addTorusYZ(-0.0022, 0, 0, 0.0126, 0.00068, 32, 7);
    addTorusYZ(-0.0022, 0, 0, 0.0178, 0.00072, 36, 7);
    // 4 welded diagonal chrome wire ribs + 4 circular M3 corner screw eyelet loops (32×32 mm exact 4010 bolt spacing!)
    for (const [sy, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const k = 0.7071;
      addWireSeg([-0.0014, sy * 0.0070 * k, sz * 0.0070 * k], [-0.0014, sy * 0.0178 * k, sz * 0.0178 * k], 0.00072, 7);
      addWireSeg([-0.0014, sy * 0.0178 * k, sz * 0.0178 * k], [-0.0003, sy * 0.0160, sz * 0.0160], 0.00072, 7);
      addTorusYZ(-0.0003, sy * 0.0160, sz * 0.0160, 0.0028, 0.00065, 16, 6);
    }
    return createMesh(gl, p, n, u, idx);
  }

  function buildExtrusion2020(gl) {
    const c = 0.45, o = 0.50, sw = 0.16, sd = 0.30;
    const ring = [
      [c,o],[sw,o],[sw,sd],[-sw,sd],[-sw,o],[-c,o],
      [-o,c],[-o,sw],[-sd,sw],[-sd,-sw],[-o,-sw],[-o,-c],
      [-c,-o],[-sw,-o],[-sw,-sd],[sw,-sd],[sw,-o],[c,-o],
      [o,-c],[o,-sw],[sd,-sw],[sd,sw],[o,sw],[o,c]
    ];
    const p = [], n = [], u = [], idx = [];
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      const dy = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dy, dz) || 1;
      const ny = -dz / l, nz = dy / l, bs = p.length / 3;
      p.push(-0.5, a[0], a[1], 0.5, a[0], a[1], 0.5, b[0], b[1], -0.5, b[0], b[1]);
      for (let t = 0; t < 4; t++) n.push(0, ny, nz);
      u.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(bs, bs+1, bs+2, bs, bs+2, bs+3);
    }
    return createMesh(gl, p, n, u, idx);
  }

  function buildRevolveMesh(gl, prof, segs) {
    const p = [], n = [], u = [], idx = [];
    for (let r = 0; r < prof.length - 1; r++) {
      const r0 = prof[r][0], z0 = prof[r][1], nr0 = prof[r][2], nz0 = prof[r][3];
      const r1 = prof[r+1][0], z1 = prof[r+1][1], nr1 = prof[r+1][2], nz1 = prof[r+1][3];
      const bs = p.length / 3;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        p.push(ca*r0, sa*r0, z0, ca*r1, sa*r1, z1);
        n.push(ca*nr0, sa*nr0, nz0, ca*nr1, sa*nr1, nz1);
        u.push(i / segs, 0, i / segs, 1);
      }
      for (let i = 0; i < segs; i++) {
        const k = bs + i * 2;
        idx.push(k, k+2, k+3, k, k+3, k+1);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  function buildBeveledCyl(gl, segs, bev) {
    segs = segs || 28; bev = bev || 0.055;
    return buildRevolveMesh(gl, [
      [0,-0.5,0,-1],[0.5-bev,-0.5,0,-1],[0.5,-0.5+bev,0.7,-0.7],[0.5,-0.5+bev,1,0],
      [0.5,0.5-bev,1,0],[0.5,0.5-bev,0.7,0.7],[0.5-bev,0.5,0,1],[0,0.5,0,1]
    ], segs);
  }

  // Deep-dish RC beadlock rim profile (matches glossy black recessed 5-spoke wheel in real photo!)
  function buildDeepDishRim(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.14,-0.46, 0,-1],[0.47,-0.46, 0,-1],[0.50,-0.42, 1,0],[0.50,0.42, 1,0],
      [0.47,0.48, 0,1],[0.40,0.48, 0,1],[0.38,0.16, -0.95,0.3],[0.15,0.12, 0,1],
      [0.14,-0.12, 0,-1],[0.38,-0.16, -0.95,-0.3],[0.40,-0.46, 0,-1]
    ], segs || 28);
  }

  // Sculpted bulbous off-road tire carcass with realistic bead + rounded shoulder
  function buildRoundedTire(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.26,-0.40, 0,-1],[0.32,-0.47, 0.1,-0.99],[0.41,-0.49, 0.35,-0.93],
      [0.47,-0.43, 0.72,-0.69],[0.50,-0.28, 0.96,-0.28],[0.505,0, 1,0],
      [0.50,0.28, 0.96,0.28],[0.47,0.43, 0.72,0.69],[0.41,0.49, 0.35,0.93],
      [0.32,0.47, 0.1,0.99],[0.26,0.40, 0,1]
    ], segs || 34);
  }

  // Chamfered Slamtec RPLIDAR C1 top dome turret profile
  function buildLidarCap(gl, segs) {
    return buildRevolveMesh(gl, [
      [0,-0.5,0,-1],[0.50,-0.5,0,-1],[0.50,0.15,1,0],
      [0.44,0.42,0.68,0.73],[0.36,0.50,0,1],[0,0.50,0,1]
    ], segs || 30);
  }

  // Real 1:1 CNC-Turned 4-Fin Anodized Aluminum 3W LED Headlight Housing (axis along Z: -0.5 rear cap -> +0.5 front optics rim)
  function buildHeadlightBody(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.00,-0.50, 0,-1],[0.34,-0.50, 0,-1],[0.42,-0.43, 0.71,-0.71],
      [0.42,-0.43, 1, 0],[0.42,-0.28, 1, 0],
      // Fin 1
      [0.42,-0.28, 0,-1],[0.48,-0.27, 0.4,-0.9],[0.50,-0.25, 1,0],[0.50,-0.20, 1,0],[0.48,-0.18, 0.4,0.9],[0.38,-0.18, 0,1],
      [0.38,-0.18, 1, 0],[0.38,-0.13, 1, 0],
      // Fin 2
      [0.38,-0.13, 0,-1],[0.48,-0.12, 0.4,-0.9],[0.50,-0.10, 1,0],[0.50,-0.05, 1,0],[0.48,-0.03, 0.4,0.9],[0.38,-0.03, 0,1],
      [0.38,-0.03, 1, 0],[0.38, 0.02, 1, 0],
      // Fin 3
      [0.38, 0.02, 0,-1],[0.48, 0.03, 0.4,-0.9],[0.50, 0.05, 1,0],[0.50, 0.10, 1,0],[0.48, 0.12, 0.4,0.9],[0.38, 0.12, 0,1],
      [0.38, 0.12, 1, 0],[0.38, 0.17, 1, 0],
      // Fin 4
      [0.38, 0.17, 0,-1],[0.48, 0.18, 0.4,-0.9],[0.50, 0.20, 1,0],[0.50, 0.25, 1,0],[0.48, 0.27, 0.4,0.9],[0.43, 0.27, 0,1],
      // Flared optics bezel head + recessed inner barrel cavity
      [0.43, 0.27, 1, 0],[0.48, 0.34, 0.85,-0.52],[0.48, 0.48, 1, 0],[0.46, 0.50, 0.7, 0.7],
      [0.40, 0.50, 0, 1],[0.40, 0.14,-1, 0],[0.00, 0.14, 0, 1]
    ], segs || 32);
  }

  // Hollow Machined Silver Aluminum Headlight Retaining Bezel Ring (axis along Z)
  function buildHeadlightBezel(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.42,-0.50, 0,-1],[0.49,-0.50, 0,-1],[0.50,-0.36, 1,0],[0.50, 0.32, 1,0],
      [0.46, 0.50, 0.6,0.8],[0.40, 0.50, 0,1],[0.38, 0.34,-0.7,0.7],[0.38,-0.50,-1,0]
    ], segs || 32);
  }

  // Deep Mirror-Chrome Parabolic LED Reflector Cup (axis along Z, opens toward +Z)
  function buildHeadlightReflector(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.49, 0.50, 0, 1],[0.46, 0.48,-0.65, 0.76],[0.40, 0.32,-0.80, 0.60],
      [0.32, 0.08,-0.86, 0.51],[0.23,-0.18,-0.82, 0.57],[0.15,-0.44,-0.65, 0.76],
      [0.00,-0.44, 0, 1]
    ], segs || 28);
  }

  // Curved Top Aluminum Anti-Glare Visor Hood (in local +X forward, +Z up frame, spans ±72° top arc)
  function buildHeadlightVisor(gl, segs) {
    segs = segs || 18;
    const p = [], n = [], u = [], idx = [];
    const rOut = 0.505, rIn = 0.435, aMax = 1.26;
    function frontX(t) { return 0.22 + 0.78 * Math.pow(Math.cos(t * Math.PI * 0.5), 1.35); }
    function addQuad(v0, v1, v2, v3, n0, n1, n2, n3) {
      const bs = p.length / 3;
      const vs = [v0, v1, v2, v3], ns = [n0, n1, n2, n3];
      for (let k = 0; k < 4; k++) {
        p.push(vs[k][0], vs[k][1], vs[k][2]);
        n.push(ns[k][0], ns[k][1], ns[k][2]);
      }
      u.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(bs, bs + 1, bs + 2, bs, bs + 2, bs + 3);
    }
    for (let i = 0; i < segs; i++) {
      const t0 = -1 + (2 * i) / segs, t1 = -1 + (2 * (i + 1)) / segs;
      const a0 = t0 * aMax, a1 = t1 * aMax;
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1);
      const x0 = frontX(t0), x1 = frontX(t1);
      const oB0 = [0, s0 * rOut, c0 * rOut], oB1 = [0, s1 * rOut, c1 * rOut];
      const oF0 = [x0, s0 * rOut, c0 * rOut], oF1 = [x1, s1 * rOut, c1 * rOut];
      const iB0 = [0, s0 * rIn,  c0 * rIn],  iB1 = [0, s1 * rIn,  c1 * rIn];
      const iF0 = [x0, s0 * rIn,  c0 * rIn],  iF1 = [x1, s1 * rIn,  c1 * rIn];
      const nO0 = [0, s0, c0], nO1 = [0, s1, c1];
      const nI0 = [0, -s0, -c0], nI1 = [0, -s1, -c1];
      // Outer shell, inner shell, front bevel lip, rear rim
      addQuad(oB0, oF0, oF1, oB1, nO0, nO0, nO1, nO1);
      addQuad(iB1, iF1, iF0, iB0, nI1, nI1, nI0, nI0);
      addQuad(oF0, iF0, iF1, oF1, [1,0,0], [1,0,0], [1,0,0], [1,0,0]);
      addQuad(iB0, oB0, oB1, iB1, [-1,0,0], [-1,0,0], [-1,0,0], [-1,0,0]);
      if (i === 0) addQuad(iB0, iF0, oF0, oB0, [0,-c0,s0], [0,-c0,s0], [0,-c0,s0], [0,-c0,s0]);
      if (i === segs - 1) addQuad(oB1, oF1, iF1, iB1, [0,c1,-s1], [0,c1,-s1], [0,c1,-s1], [0,c1,-s1]);
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Real 1:1 Hollow Keyed D-Shaped Amass XT60E-M Yellow Shroud (extrudes from x=0 back to x=-1 mouth; +Y square +, -Y chamfered -)
  function buildXt60Shroud(gl) {
    const outer = [[0.50,-0.50],[-0.26,-0.50],[-0.50,-0.20],[-0.50,0.20],[-0.26,0.50],[0.50,0.50]];
    const inner = [[0.38,-0.34],[-0.20,-0.34],[-0.38,-0.14],[-0.38,0.14],[-0.20,0.34],[0.38,0.34]];
    const p = [], n = [], u = [], idx = [];
    function q(v0, v1, v2, v3, nx, ny, nz) {
      const bs = p.length / 3;
      [v0, v1, v2, v3].forEach(v => { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); });
      u.push(0,0, 1,0, 1,1, 0,1);
      idx.push(bs, bs+1, bs+2, bs, bs+2, bs+3);
    }
    for (let k = 0; k < outer.length; k++) {
      const nk = (k + 1) % outer.length;
      const o0 = outer[k], o1 = outer[nk], i0 = inner[k], i1 = inner[nk];
      const dy = o1[0] - o0[0], dz = o1[1] - o0[1], l = Math.hypot(dy, dz) || 1;
      // Outer face normal = (0, -dz/l, dy/l) verified for CCW outward winding!
      const ony = -dz / l, onz = dy / l;
      q([0, o0[0], o0[1]], [0, o1[0], o1[1]], [-1, o1[0], o1[1]], [-1, o0[0], o0[1]], 0, ony, onz);
      // Inner cavity wall
      const idy = i1[0] - i0[0], idz = i1[1] - i0[1], il = Math.hypot(idy, idz) || 1;
      q([-1, i0[0], i0[1]], [-1, i1[0], i1[1]], [0, i1[0], i1[1]], [0, i0[0], i0[1]], 0, idz / il, -idy / il);
      // Front mouth rim (-X normal) & Rear base rim (+X normal)
      q([-1, o0[0], o0[1]], [-1, o1[0], o1[1]], [-1, i1[0], i1[1]], [-1, i0[0], i0[1]], -1, 0, 0);
      q([0, i0[0], i0[1]], [0, i1[0], i1[1]], [0, o1[0], o1[1]], [0, o0[0], o0[1]], 1, 0, 0);
    }
    return createMesh(gl, p, n, u, idx);
  }

  // Real 1:1 Low-Profile Molded L-Channel EPDM Rubber Deck Corner Guard (smooth rounded outer radius, zero chunky cubes!)
  function buildCornerGuard(gl) {
    const outer = [[0.0000, -0.0280], [0.0034, -0.0245], [0.0034, -0.0028]];
    const cx = -0.0028, cy = -0.0028, r = 0.0062, arcSegs = 7;
    for (let k = 1; k <= arcSegs; k++) {
      const a = (k / arcSegs) * (Math.PI * 0.5);
      outer.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    outer.push([-0.0245, 0.0034], [-0.0280, 0.0000]);
    const inner = [[-0.0012, -0.0280], [-0.0012, -0.0245]];
    for (let k = 0; k <= arcSegs; k++) inner.push([-0.0012, -0.0012]);
    inner.push([-0.0245, -0.0012], [-0.0280, -0.0012]);
    const p = [], n = [], u = [], idx = [], z0 = -0.5, z1 = 0.5;
    function pushTri(a, b, c, nx, ny, nz) {
      const bs = p.length / 3;
      [a, b, c].forEach(v => { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); });
      u.push(0,0, 1,0, 1,1);
      idx.push(bs, bs+1, bs+2);
    }
    function pushQuad(v0, v1, v2, v3, nx, ny, nz) {
      const bs = p.length / 3;
      [v0, v1, v2, v3].forEach(v => { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); });
      u.push(0,0, 1,0, 1,1, 0,1);
      idx.push(bs, bs+1, bs+2, bs, bs+2, bs+3);
    }
    for (let k = 0; k < outer.length - 1; k++) {
      const o0 = outer[k], o1 = outer[k + 1], i0 = inner[k], i1 = inner[k + 1];
      // Top (+Z) & Bottom (-Z) caps
      const sameI = (i0[0] === i1[0] && i0[1] === i1[1]);
      if (sameI) {
        pushTri([o0[0],o0[1],z1], [o1[0],o1[1],z1], [i0[0],i0[1],z1], 0, 0, 1);
        pushTri([o1[0],o1[1],z0], [o0[0],o0[1],z0], [i0[0],i0[1],z0], 0, 0, -1);
      } else {
        pushQuad([o0[0],o0[1],z1], [o1[0],o1[1],z1], [i1[0],i1[1],z1], [i0[0],i0[1],z1], 0, 0, 1);
        pushQuad([o1[0],o1[1],z0], [o0[0],o0[1],z0], [i0[0],i0[1],z0], [i1[0],i1[1],z0], 0, 0, -1);
      }
      // Outer smooth curved wall
      const dx = o1[0] - o0[0], dy = o1[1] - o0[1], l = Math.hypot(dx, dy) || 1;
      pushQuad([o0[0],o0[1],z0], [o1[0],o1[1],z0], [o1[0],o1[1],z1], [o0[0],o0[1],z1], dy/l, -dx/l, 0);
      // Inner hugging wall (where non-degenerate)
      if (!sameI) {
        const idx2 = i1[0] - i0[0], idy2 = i1[1] - i0[1], il2 = Math.hypot(idx2, idy2) || 1;
        pushQuad([i1[0],i1[1],z0], [i0[0],i0[1],z0], [i0[0],i0[1],z1], [i1[0],i1[1],z1], -idy2/il2, idx2/il2, 0);
      }
    }
    // Two end caps
    pushQuad([inner[0][0],inner[0][1],z0], [outer[0][0],outer[0][1],z0], [outer[0][0],outer[0][1],z1], [inner[0][0],inner[0][1],z1], 0, -1, 0);
    const L = outer.length - 1;
    pushQuad([outer[L][0],outer[L][1],z0], [inner[L][0],inner[L][1],z0], [inner[L][0],inner[L][1],z1], [outer[L][0],outer[L][1],z1], -1, 0, 0);
    return createMesh(gl, p, n, u, idx);
  }

  // Real 1:1 Logitech C270 HD 720p Optical Lens Barrel + Chrome Accent Ring + Multi-Coated Convex Glass Lens Dome!
  function buildC270LensBarrel(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.36,-0.50, 0,-1],[0.50,-0.50, 0,-1],[0.50, 0.24, 1, 0],[0.46, 0.46, 0.72, 0.69],
      [0.42, 0.50, 0, 1],[0.38, 0.46,-0.70, 0.71],[0.35, 0.16,-0.96, 0.28],
      [0.27,-0.12,-0.92, 0.39],[0.21,-0.24, 0, 1],[0.00,-0.24, 0, 1]
    ], segs || 32);
  }
  function buildC270ChromeRing(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.40,-0.50, 0,-1],[0.46,-0.50, 0,-1],[0.46, 0.30, 1, 0],[0.43, 0.50, 0.6, 0.8],
      [0.40, 0.50, 0, 1],[0.39, 0.30,-0.7, 0.7],[0.39,-0.50,-1, 0]
    ], segs || 32);
  }
  function buildC270GlassDome(gl, segs) {
    return buildRevolveMesh(gl, [
      [0.48,-0.50, 0,-1],[0.48,-0.12, 1, 0],[0.44, 0.12, 0.55, 0.83],
      [0.32, 0.34, 0.38, 0.92],[0.16, 0.46, 0.20, 0.98],[0.00, 0.50, 0, 1]
    ], segs || 28);
  }

  function buildTubeMesh(gl, rawPts, radius, radSegs) {
    radSegs = radSegs || 8;
    // Smooth Catmull-Rom spline subdivision -> realistic curved silicone wires with zero sharp kinks!
    let pts = rawPts;
    if (rawPts.length >= 3) {
      pts = [];
      const sub = 5;
      for (let i = 0; i < rawPts.length - 1; i++) {
        const p0 = rawPts[Math.max(0, i - 1)];
        const p1 = rawPts[i];
        const p2 = rawPts[i + 1];
        const p3 = rawPts[Math.min(rawPts.length - 1, i + 2)];
        for (let s = 0; s < sub; s++) {
          const t = s / sub, t2 = t * t, t3 = t2 * t;
          const x = 0.5 * ((2*p1[0]) + (-p0[0]+p2[0])*t + (2*p0[0]-5*p1[0]+4*p2[0]-p3[0])*t2 + (-p0[0]+3*p1[0]-3*p2[0]+p3[0])*t3);
          const y = 0.5 * ((2*p1[1]) + (-p0[1]+p2[1])*t + (2*p0[1]-5*p1[1]+4*p2[1]-p3[1])*t2 + (-p0[1]+3*p1[1]-3*p2[1]+p3[1])*t3);
          const z = 0.5 * ((2*p1[2]) + (-p0[2]+p2[2])*t + (2*p0[2]-5*p1[2]+4*p2[2]-p3[2])*t2 + (-p0[2]+3*p1[2]-3*p2[2]+p3[2])*t3);
          pts.push([x, y, z]);
        }
      }
      pts.push(rawPts[rawPts.length - 1]);
    }
    const p = [], n = [], u = [], idx = [];
    // Parallel-transport frame prevents sudden twisting on 90-degree vertical bends!
    let bx = 0, by = 0, bz = 1;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[Math.max(0, i-1)], next = pts[Math.min(pts.length-1, i+1)];
      let tx = next[0]-prev[0], ty = next[1]-prev[1], tz = next[2]-prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      if (i === 0) {
        let rx = 0, ry = 0, rz = 1;
        if (Math.abs(tz) > 0.88) { rx = 1; ry = 0; rz = 0; }
        bx = ty*rz - tz*ry; by = tz*rx - tx*rz; bz = tx*ry - ty*rx;
      } else {
        const dot = bx*tx + by*ty + bz*tz;
        bx -= tx*dot; by -= ty*dot; bz -= tz*dot;
      }
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const nx = by*tz - bz*ty, ny = bz*tx - bx*tz, nz = bx*ty - by*tx;
      for (let j = 0; j <= radSegs; j++) {
        const a = (j / radSegs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const vx = bx*ca + nx*sa, vy = by*ca + ny*sa, vz = bz*ca + nz*sa;
        p.push(cur[0] + vx*radius, cur[1] + vy*radius, cur[2] + vz*radius);
        n.push(vx, vy, vz);
        u.push(j / radSegs, i / (pts.length - 1));
      }
    }
    const st = radSegs + 1;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = 0; j < radSegs; j++) {
        const k = i * st + j;
        idx.push(k, k+st, k+st+1, k, k+st+1, k+1);
      }
    }
    return createMesh(gl, p, n, u, idx);
  }

  function buildFlatBox(gl) {
    const p = [], n = [], u = [], idx = [];
    const faces = [
      { n:[0,0,1],  v:[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]] },
      { n:[0,0,-1], v:[[-.5,.5,-.5],[.5,.5,-.5],[.5,-.5,-.5],[-.5,-.5,-.5]] },
      { n:[1,0,0],  v:[[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5],[.5,-.5,.5]] },
      { n:[-1,0,0], v:[[-.5,.5,-.5],[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5]] },
      { n:[0,1,0],  v:[[.5,.5,-.5],[-.5,.5,-.5],[-.5,.5,.5],[.5,.5,.5]] },
      { n:[0,-1,0], v:[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]] }
    ];
    faces.forEach((f, fi) => {
      const b = fi * 4;
      f.v.forEach(v => { p.push(v[0], v[1], v[2]); n.push(f.n[0], f.n[1], f.n[2]); });
      u.push(0, 1, 1, 1, 1, 0, 0, 0);
      idx.push(b, b+1, b+2, b, b+2, b+3);
    });
    return createMesh(gl, p, n, u, idx);
  }

  function initAssets(gl) {
    const meshes = {
      bevBox: buildBeveledBox(gl, 0.055),
      lidBox: buildBeveledBox(gl, 0.12),
      flatBox: buildFlatBox(gl),
      cyl: buildBeveledCyl(gl, 28, 0.055),
      hexNut: buildBeveledCyl(gl, 6, 0.08),
      lidarCap: buildLidarCap(gl, 32),
      extr2020: buildExtrusion2020(gl),
      tire: buildRoundedTire(gl, 34),
      rim: buildDeepDishRim(gl, 28),
      floor: createMesh(
        gl,
        [-6.5,-5.5,0, 6.5,-5.5,0, 6.5,5.5,0, -6.5,5.5,0],
        [0,0,1, 0,0,1, 0,0,1, 0,0,1],
        [0,0, 26,0, 26,22, 0,22],
        [0,1,2, 0,2,3]
      ),
      // ==================== UPPER DECK & EXTERNAL SENSOR WIRING (TRUE 1:1 REAL AWG SCALE + SMOOTH SPLINES!) ====================
      // Shielded USB cables (Ø3.0 mm -> r=0.00150): RPLIDAR C1 & Logitech C270 -> RPi 5 USB ports
      cableLidar:   buildTubeMesh(gl, [[0.148,-0.055,0.405],[0.145,-0.046,0.340],[0.148,-0.044,0.250],[0.148,-0.044,0.165],[0.156,-0.032,0.084],[0.194,0.015,0.082],[0.198,0.056,0.085],[0.184,0.056,0.085]], 0.00155, 8),
      cableCam:     buildTubeMesh(gl, [[0.203,-0.032,0.352],[0.188,-0.025,0.335],[0.154,-0.030,0.295],[0.150,-0.036,0.250],[0.150,-0.036,0.165],[0.162,-0.015,0.082],[0.200,0.038,0.082],[0.200,0.075,0.085],[0.184,0.075,0.085]], 0.00145, 8),
      cornerGuard:    buildCornerGuard(gl),
      c270LensBarrel: buildC270LensBarrel(gl, 32),
      c270ChromeRing: buildC270ChromeRing(gl, 32),
      c270GlassDome:  buildC270GlassDome(gl, 28),
      // Front tray braided silicone power/data harness loops (routed strictly INBOARD of 45° chamfer x+|y|<=0.326 so ZERO wires ever poke through walls!)
      cableRedLoop: buildTubeMesh(gl, [[0.035,0.168,0.064],[0.042,0.172,0.084],[0.132,0.170,0.092],[0.166,0.148,0.092],[0.194,0.112,0.092],[0.206,0.040,0.092],[0.204,-0.088,0.092],[0.186,-0.122,0.092],[0.142,-0.166,0.092],[0.042,-0.172,0.084],[0.035,-0.168,0.064]], 0.00240, 8),
      cableRedLoop2:buildTubeMesh(gl, [[0.048,0.164,0.064],[0.055,0.166,0.092],[0.130,0.164,0.102],[0.162,0.142,0.102],[0.188,0.108,0.102],[0.200,0.040,0.102],[0.198,-0.085,0.102],[0.180,-0.118,0.102],[0.138,-0.160,0.102],[0.055,-0.166,0.092],[0.048,-0.164,0.064]], 0.00200, 8),
      cableBlueLoop:buildTubeMesh(gl, [[0.022,0.162,0.064],[0.030,0.162,0.082],[0.128,0.158,0.084],[0.158,0.136,0.084],[0.184,0.104,0.084],[0.194,0.040,0.084],[0.192,-0.082,0.084],[0.174,-0.114,0.084],[0.134,-0.154,0.084],[0.030,-0.162,0.082],[0.022,-0.162,0.064]], 0.00220, 8),
      // Fine 26 AWG MC-38 twin white lead (Ø1.4 mm), 20 AWG DS18B20 PVC probe (Ø2.8 mm), 26 AWG W3230 NTC/pwr (Ø1.4 mm)
      wireReedMc38: buildTubeMesh(gl, [[0.036,0.129,0.256],[0.026,0.131,0.244],[0.024,0.131,0.165],[0.024,0.132,0.082],[0.040,0.148,0.072],[0.058,0.156,0.071],[0.058,0.156,0.062]], 0.00072, 6),
      wireDs18b20:  buildTubeMesh(gl, [[0.099,-0.052,0.232],[0.114,-0.054,0.222],[0.116,-0.060,0.155],[0.112,-0.072,0.082],[0.112,-0.102,0.072],[0.112,-0.105,0.062]], 0.00140, 7),
      wireW3230Prb: buildTubeMesh(gl, [[0.095,0.042,0.250],[0.094,0.042,0.264],[0.082,0.042,0.267],[0.068,0.042,0.254]], 0.00072, 6),
      wireW3230Pwr: buildTubeMesh(gl, [[0.096,0.042,0.214],[0.100,0.042,0.150],[0.102,0.042,0.080],[0.102,0.042,0.062]], 0.00078, 6),
      // 24 AWG 4-wire HC-SR04 ribbons (Ø1.8 mm) & RG174 Wi-Fi coax (Ø2.4 mm)
      wireSonarL:   buildTubeMesh(gl, [[0.273,0.164,0.074],[0.260,0.157,0.071],[0.246,0.148,0.071],[0.246,0.148,0.062]], 0.00090, 6),
      wireSonarC:   buildTubeMesh(gl, [[0.290,0.000,0.074],[0.272,0.000,0.071],[0.252,0.000,0.071],[0.252,0.000,0.062]], 0.00090, 6),
      wireSonarR:   buildTubeMesh(gl, [[0.273,-0.164,0.074],[0.260,-0.157,0.071],[0.246,-0.148,0.071],[0.246,-0.148,0.062]], 0.00090, 6),
      wireWifiCoax: buildTubeMesh(gl, [[-0.262,0.168,0.105],[-0.250,0.172,0.102],[-0.246,0.175,0.075],[-0.165,0.172,0.072],[-0.160,0.168,0.062]], 0.00120, 6),

      // ==================== 1:1 INTERNAL POWER BAY WIRING (TRUE AWG SILICONE GAUGES, EXACT PIN-TO-PIN & FLOOR-ROUTED!) ====================
      // 12 AWG (4.0 mm², Ø4.3 mm -> r=0.00215) Main Battery +12V & GND High-Current Bus Feeds (clears battery front edge x=+0.038 cleanly!)
      wireBatPos:    buildTubeMesh(gl, [[0.004,0.032,0.039],[0.045,0.032,0.035],[0.054,0.026,-0.012],[0.062,0.018,-0.044],[0.076,0.016,-0.043]], 0.00220, 8),
      wireFuseBus:   buildTubeMesh(gl, [[0.076,0.040,-0.043],[0.077,0.064,-0.050],[0.078,0.087,-0.043]], 0.00220, 8),
      wireBatNeg:    buildTubeMesh(gl, [[0.004,-0.032,0.039],[0.045,-0.032,0.035],[0.054,-0.026,-0.012],[0.064,-0.021,-0.042],[0.076,-0.020,-0.041]], 0.00220, 8),
      wireShuntGnd:  buildTubeMesh(gl, [[0.076,-0.060,-0.041],[0.077,-0.074,-0.048],[0.078,-0.087,-0.043]], 0.00220, 8),
      // 26 AWG (Ø1.3 mm -> r=0.00065) INA226 Kelvin sense leads & I2C ribbon
      wireInaSensA:  buildTubeMesh(gl, [[0.068,-0.027,-0.043],[0.056,-0.052,-0.049],[0.046,-0.081,-0.043]], 0.00065, 6),
      wireInaSensB:  buildTubeMesh(gl, [[0.068,-0.053,-0.043],[0.058,-0.069,-0.049],[0.042,-0.081,-0.043]], 0.00065, 6),
      wireInaI2c:    buildTubeMesh(gl, [[0.032,-0.088,-0.047],[-0.015,-0.118,-0.054],[-0.115,-0.116,-0.054],[-0.155,-0.020,-0.054],[-0.172,0.066,-0.042]], 0.00078, 6),
      // 12-14 AWG (Ø3.8 mm -> r=0.00190) BTS7960 B+/B- Power Feeds — Floor-hugging & terminating EXACTLY into KF128 green screw holes (x=0.130, z=-0.025)!
      wireBusBtsLP:  buildTubeMesh(gl, [[0.078,0.115,-0.043],[0.098,0.123,-0.053],[0.118,0.123,-0.042],[0.130,0.123,-0.025]], 0.00195, 7),
      wireBusBtsLN:  buildTubeMesh(gl, [[0.078,-0.099,-0.043],[0.090,-0.072,-0.056],[0.092,0.062,-0.056],[0.112,0.112,-0.050],[0.130,0.113,-0.025]], 0.00185, 7),
      wireBusBtsRP:  buildTubeMesh(gl, [[0.078,0.099,-0.043],[0.094,0.062,-0.055],[0.094,-0.064,-0.055],[0.114,-0.093,-0.048],[0.130,-0.093,-0.025]], 0.00185, 7),
      wireBusBtsRN:  buildTubeMesh(gl, [[0.078,-0.115,-0.043],[0.098,-0.122,-0.053],[0.118,-0.105,-0.042],[0.130,-0.103,-0.025]], 0.00195, 7),
      // 14 AWG (Ø3.4 mm -> r=0.00170) Motor Output M+/M- Pairs: Exact KF128 screw holes (x=0.130, z=-0.025) -> Side Wall Grommets (0.060, ±0.168, -0.018)!
      wireMotOutL1:  buildTubeMesh(gl, [[0.130,0.103,-0.025],[0.120,0.134,-0.036],[0.096,0.152,-0.030],[0.060,0.168,-0.017]], 0.00170, 7),
      wireMotOutL2:  buildTubeMesh(gl, [[0.130,0.093,-0.025],[0.116,0.130,-0.042],[0.092,0.148,-0.034],[0.060,0.168,-0.021]], 0.00170, 7),
      wireMotOutR1:  buildTubeMesh(gl, [[0.130,-0.113,-0.025],[0.120,-0.134,-0.036],[0.096,-0.152,-0.030],[0.060,-0.168,-0.017]], 0.00170, 7),
      wireMotOutR2:  buildTubeMesh(gl, [[0.130,-0.123,-0.025],[0.116,-0.130,-0.042],[0.092,-0.148,-0.034],[0.060,-0.168,-0.021]], 0.00170, 7),
      // 18 AWG (Ø2.6 mm -> r=0.00135) DC-DC 12V->5V Input routed EXACTLY into INA219 green VIN+/VIN- screw terminals + Twin Regulated +5V/GND Pair -> RPi 5 Grommet!
      wireBusDcdcR:  buildTubeMesh(gl, [[0.078,0.104,-0.043],[0.088,0.048,-0.052],[0.096,0.002,-0.050],[0.101,-0.002,-0.044]], 0.00135, 7),
      wireIna219Out: buildTubeMesh(gl, [[0.109,-0.002,-0.044],[0.115,0.005,-0.047],[0.123,0.014,-0.045]], 0.00135, 7),
      wireIna219I2c: buildTubeMesh(gl, [[0.106,0.019,-0.050],[0.078,0.056,-0.056],[-0.015,0.068,-0.056],[-0.118,0.072,-0.055],[-0.172,0.066,-0.042]], 0.00068, 6),
      wireBusDcdcB:  buildTubeMesh(gl, [[0.078,-0.104,-0.043],[0.098,-0.052,-0.054],[0.114,-0.020,-0.050],[0.123,-0.014,-0.045]], 0.00140, 7),
      wireDcdcRpi:   buildTubeMesh(gl, [[0.187,0.014,-0.045],[0.194,0.044,-0.042],[0.184,0.056,-0.010],[0.168,0.056,0.048],[0.168,0.056,0.072],[0.158,0.056,0.075]], 0.00145, 7),
      wireDcdcRpiGnd:buildTubeMesh(gl, [[0.187,-0.014,-0.045],[0.192,0.034,-0.048],[0.181,0.052,-0.012],[0.168,0.054,0.048],[0.168,0.054,0.072],[0.158,0.054,0.075]], 0.00140, 7),
      // User's Real Hardware Wiring: 2× MH Mini-360 (4.1V GSM & 5.0V ESP32), SIM800L UART, NRF24L01+ short SPI, & Helical Spring Antenna!
      wireMiniIn:    buildTubeMesh(gl, [[0.114,0.002,-0.048],[0.050,-0.055,-0.056],[-0.115,-0.052,-0.056],[-0.156,-0.032,-0.053]], 0.00105, 6),
      wireMiniSim:   buildTubeMesh(gl, [[-0.174,-0.022,-0.053],[-0.196,-0.004,-0.055],[-0.214,0.034,-0.053],[-0.220,0.022,-0.049]], 0.00110, 6),
      wireSimUart:   buildTubeMesh(gl, [[-0.220,0.033,-0.049],[-0.216,0.048,-0.053],[-0.208,0.065,-0.042]], 0.00065, 6),
      wireMiniEsp:   buildTubeMesh(gl, [[-0.174,-0.042,-0.053],[-0.175,0.015,-0.055],[-0.182,0.065,-0.042]], 0.00095, 6),
      wireNrfSpi:    buildTubeMesh(gl, [[-0.145,0.088,-0.047],[-0.154,0.088,-0.048],[-0.162,0.088,-0.042]], 0.00085, 6),
      simHelix:      buildTubeMesh(gl, (function () {
        const hp = [[0, 0, 0], [0, 0, 0.004]];
        for (let k = 0; k <= 28; k++) {
          const a = k * (Math.PI * 0.5);
          hp.push([Math.cos(a) * 0.0026, Math.sin(a) * 0.0026, 0.005 + k * 0.00062]);
        }
        return hp;
      })(), 0.00048, 6),
      // 22 AWG Signal Looms (routed flat on floor through cable-tie anchors -> exact 8-pin Dupont plugs at x=0.176, z=-0.024!) & Floor-Routed ESP32 USB-C -> RPi 5 Grommet (0.122, 0.095)!
      wireEspPwm:    buildTubeMesh(gl, [[-0.165,0.110,-0.042],[-0.115,0.146,-0.053],[0.015,0.148,-0.054],[0.105,0.145,-0.052],[0.176,0.144,-0.044],[0.176,0.108,-0.024]], 0.00105, 7),
      wireEspPwmR:   buildTubeMesh(gl, [[-0.165,0.066,-0.042],[-0.138,-0.072,-0.054],[-0.115,-0.146,-0.054],[0.015,-0.148,-0.054],[0.112,-0.145,-0.052],[0.176,-0.144,-0.044],[0.176,-0.108,-0.024]], 0.00105, 7),
      wireEspUsb:    buildTubeMesh(gl, [[-0.160,0.088,-0.041],[-0.135,0.138,-0.052],[-0.115,0.145,-0.053],[0.015,0.146,-0.053],[0.105,0.140,-0.052],[0.122,0.095,-0.042],[0.122,0.095,0.068],[0.145,0.094,0.082],[0.180,0.094,0.085]], 0.00145, 8),
      wireImuI2c:    buildTubeMesh(gl, [[-0.190,-0.007,-0.051],[-0.190,0.025,-0.054],[-0.190,0.065,-0.042]], 0.00072, 6),
      wireHallL:     buildTubeMesh(gl, [[-0.135,0.168,-0.018],[-0.128,0.146,-0.048],[-0.053,0.132,-0.048],[-0.115,0.136,-0.052],[-0.180,0.111,-0.042]], 0.00095, 6),
      wireHallR:     buildTubeMesh(gl, [[-0.135,-0.168,-0.018],[-0.128,-0.146,-0.048],[-0.053,-0.132,-0.048],[-0.125,-0.135,-0.053],[-0.168,-0.045,-0.054],[-0.182,0.065,-0.042]], 0.00095, 6),
      // TB-1504 Left & Right Barrier Terminal Block Distribution Taps (connects barrier screws cleanly to floor bus!)
      wireTbTapL:    buildTubeMesh(gl, [[-0.017,0.132,-0.048],[0.020,0.144,-0.053],[0.078,0.112,-0.044]], 0.00105, 6),
      wireTbTapR:    buildTubeMesh(gl, [[-0.017,-0.132,-0.048],[0.020,-0.144,-0.053],[0.078,-0.112,-0.044]], 0.00105, 6),
      // 14 AWG Safety, Rear XT60E-M Charge Port & Rear KCD4 Main Power Switch Lines + 24 AWG Dual 40mm Fan Leads
      wireEstopA:    buildTubeMesh(gl, [[-0.224,0.006,0.006],[-0.195,-0.028,-0.050],[-0.128,-0.072,-0.055],[0.035,-0.060,-0.055],[0.070,0.016,-0.044]], 0.00165, 7),
      wireEstopB:    buildTubeMesh(gl, [[-0.224,-0.006,0.006],[-0.198,-0.044,-0.050],[-0.128,-0.088,-0.055],[0.032,-0.070,-0.055],[0.072,0.040,-0.044]], 0.00165, 7),
      wireXt60Pos:   buildTubeMesh(gl, [[-0.246,0.118,-0.034],[-0.232,0.146,-0.050],[-0.120,0.154,-0.053],[0.025,0.152,-0.053],[0.078,0.124,-0.043]], 0.00160, 7),
      wireXt60Neg:   buildTubeMesh(gl, [[-0.246,0.110,-0.034],[-0.240,0.070,-0.055],[-0.236,-0.088,-0.055],[-0.140,-0.146,-0.054],[0.025,-0.144,-0.054],[0.078,-0.124,-0.043]], 0.00160, 7),
      wireSwIn:      buildTubeMesh(gl, [[-0.238,-0.110,-0.031],[-0.225,-0.146,-0.050],[-0.125,-0.150,-0.053],[0.025,-0.150,-0.053],[0.072,-0.045,-0.053],[0.078,0.095,-0.044]], 0.00150, 7),
      wireSwOut:     buildTubeMesh(gl, [[-0.238,-0.118,-0.041],[-0.220,-0.150,-0.053],[-0.172,-0.130,-0.048]], 0.00150, 7),
      wireXt60Cap:   buildTubeMesh(gl, [[-0.262,0.125,-0.039],[-0.266,0.128,-0.046],[-0.265,0.120,-0.052]], 0.00090, 6),
      xt60Shroud:    buildXt60Shroud(gl),
      wireFanPwr:    buildTubeMesh(gl, [[-0.244,0.102,-0.004],[-0.236,0.138,-0.048],[-0.115,0.144,-0.053],[-0.041,0.132,-0.048]], 0.00078, 6),
      wireFanPwrR:   buildTubeMesh(gl, [[-0.244,-0.102,-0.004],[-0.232,-0.136,-0.050],[-0.168,-0.126,-0.049]], 0.00078, 6),
      // 26 AWG Sensor Leads (NTC 10K exact heatsink lug z=-0.042, DHT22, DS3231, BMS Balance into lid grommet!)
      wireNtcL:      buildTubeMesh(gl, [[0.155,0.080,-0.042],[0.118,0.078,-0.054],[0.010,0.136,-0.055],[-0.120,0.134,-0.055],[-0.175,0.068,-0.042]], 0.00065, 6),
      wireNtcR:      buildTubeMesh(gl, [[0.155,-0.080,-0.042],[0.118,-0.078,-0.054],[0.010,-0.140,-0.055],[-0.125,-0.135,-0.055],[-0.172,0.068,-0.042]], 0.00065, 6),
      wireDht22:     buildTubeMesh(gl, [[-0.215,-0.132,-0.044],[-0.212,-0.055,-0.055],[-0.188,0.066,-0.042]], 0.00070, 6),
      wireRtcI2c:    buildTubeMesh(gl, [[-0.195,-0.056,-0.048],[-0.195,0.005,-0.055],[-0.195,0.065,-0.042]], 0.00070, 6),
      wireBmsBal:    buildTubeMesh(gl, [[-0.035,0.008,0.0365],[-0.022,0.008,0.0360],[-0.012,0.008,0.0315]], 0.00110, 6),
      wireLockPwr:  buildTubeMesh(gl, [[0.112,-0.095,0.078],[0.104,-0.094,0.132],[0.098,-0.092,0.205],[0.092,-0.092,0.244]], 0.00080, 6),
      wireSpkI2s:   buildTubeMesh(gl, [[0.145,0.050,0.078],[0.184,0.012,0.084],[0.190,-0.065,0.084],[0.190,-0.118,0.086]], 0.00082, 6),
      // Side Pocket Wiring: Off-the-Shelf M22 USB 3.0 Panel Cable -> RPi 5, M16 Pushbutton -> IRF520 Lock, 2× M8 LEDs -> Deck Grommet, & 2× VL53L0X ToF I2C!
      wireSrvUsb:   buildTubeMesh(gl, [[-0.118,-0.162,0.115],[-0.118,-0.172,0.098],[-0.098,-0.176,0.082],[0.030,-0.176,0.082],[0.094,-0.174,0.086],[0.152,-0.160,0.086],[0.196,-0.055,0.084],[0.198,0.030,0.084],[0.186,0.075,0.085]], 0.00175, 7),
      wireSrvBtn:   buildTubeMesh(gl, [[-0.060,-0.162,0.114],[-0.056,-0.173,0.096],[-0.032,-0.176,0.082],[0.075,-0.175,0.082],[0.102,-0.156,0.082],[0.114,-0.098,0.078]], 0.00090, 6),
      wireSrvCtrl:  buildTubeMesh(gl, [[-0.016,-0.162,0.119],[-0.008,-0.171,0.101],[0.024,-0.174,0.084],[0.035,-0.168,0.063]], 0.00085, 6),
      wireSrvLed2:  buildTubeMesh(gl, [[0.012,-0.162,0.119],[0.018,-0.171,0.101],[0.032,-0.173,0.084],[0.035,-0.168,0.063]], 0.00085, 6),
      wireSrvUsbCap:buildTubeMesh(gl, [[-0.130,-0.162,0.139],[-0.136,-0.162,0.143],[-0.143,-0.162,0.140]], 0.00085, 6),
      wireTofL:     buildTubeMesh(gl, [[-0.085,0.188,0.104],[-0.085,0.176,0.082],[0.028,0.174,0.080],[0.035,0.168,0.064]], 0.00072, 6),
      wireTofR:     buildTubeMesh(gl, [[-0.085,-0.188,0.104],[-0.085,-0.176,0.082],[0.028,-0.174,0.080],[0.035,-0.168,0.064]], 0.00072, 6),
      // External 14.6V 4A LiFePO4 Charger Cable plugged into Rear XT60E-M port when charging!
      wireCharger:  buildTubeMesh(gl, [[-0.296,0.114,-0.034],[-0.336,0.118,-0.044],[-0.398,0.138,-0.095],[-0.460,0.165,-0.165]], 0.00230, 8),
      // Natural Mountain Proving Ground Meshes (Terrain Heightmap, Stream Water, Boulders, Conifers, Swaying Tall Grass)
      fieldTerrain: buildFieldTerrainMesh(gl),
      streamWater:  buildStreamWaterMesh(gl),
      cone:         buildConeMesh(gl, 14),
      rock:         buildRockMesh(gl),
      grassTuft:    buildGrassTuftMesh(gl),
      // New Sensor Harnesses: Bay Floor Water Leak Sensor, 2× Front TCRT5000 Cliff Sensors (Full Routed External + Internal -> ESP32!), 2× Front 3W Headlights (External + Internal -> 12V Bus!), & HX711 5kg Load Cell!
      wireWaterSens:buildTubeMesh(gl, [[-0.120,-0.024,-0.056],[-0.145,0.015,-0.056],[-0.172,0.064,-0.044]], 0.00072, 6),
      // 2× TCRT5000 Cliff Sensor 4-core PVC cables: Dupont plug (x=0.246, y=±0.148) -> under-deck P-clip -> front steel wall IP67 PG7 cable gland (x=0.220, y=±0.128, z=0.0445)
      wireCliffL:   buildTubeMesh(gl, [[0.246, 0.148, 0.0588],[0.238, 0.146, 0.0622],[0.234, 0.136, 0.0605],[0.235, 0.130, 0.0510],[0.231, 0.129, 0.0452],[0.219, 0.129, 0.0448]], 0.00118, 7),
      wireCliffR:   buildTubeMesh(gl, [[0.246,-0.148, 0.0588],[0.238,-0.146, 0.0622],[0.234,-0.136, 0.0605],[0.235,-0.130, 0.0510],[0.231,-0.129, 0.0452],[0.219,-0.129, 0.0448]], 0.00118, 7),
      // Internal power-bay continuations of Cliff Sensor cables: PG7 gland back -> front-corner drop -> floor wire corridor -> ESP32 KF301 screw terminals!
      wireCliffInL: buildTubeMesh(gl, [[0.219, 0.129, 0.0448],[0.205, 0.146, 0.0390],[0.198, 0.149,-0.0150],[0.195, 0.149,-0.0510],[0.105, 0.151,-0.0520],[0.015, 0.152,-0.0530],[-0.115, 0.149,-0.0510],[-0.172, 0.110,-0.0420]], 0.00110, 6),
      wireCliffInR: buildTubeMesh(gl, [[0.219,-0.129, 0.0448],[0.205,-0.146, 0.0390],[0.198,-0.149,-0.0150],[0.195,-0.149,-0.0510],[0.105,-0.151,-0.0520],[0.015,-0.152,-0.0530],[-0.115,-0.149,-0.0530],[-0.144,-0.068,-0.0530],[-0.176, 0.066,-0.0420]], 0.00110, 6),
      // 2× Front 3W LED Headlight 20 AWG Silicone Power Cables: Tail-cap boot (x=0.283, y=±0.112, z=0.041) -> under-deck P-clips -> IP67 PG7 bulkhead gland!
      wireHeadL:    buildTubeMesh(gl, [[0.284, 0.112, 0.0408],[0.273, 0.112, 0.0490],[0.262, 0.116, 0.0620],[0.244, 0.123, 0.0618],[0.235, 0.127, 0.0520],[0.231, 0.127, 0.0432],[0.219, 0.127, 0.0432]], 0.00115, 7),
      wireHeadR:    buildTubeMesh(gl, [[0.284,-0.112, 0.0408],[0.273,-0.112, 0.0490],[0.262,-0.116, 0.0620],[0.244,-0.123, 0.0618],[0.235,-0.127, 0.0520],[0.231,-0.127, 0.0432],[0.219,-0.127, 0.0432]], 0.00115, 7),
      // Internal power-bay continuations of Headlight 12V power leads: PG7 gland back -> front-corner drop -> +12V / GND busbars!
      wireHeadInL:  buildTubeMesh(gl, [[0.219, 0.127, 0.0432],[0.203, 0.144, 0.0360],[0.196, 0.146,-0.0180],[0.192, 0.146,-0.0490],[0.120, 0.143,-0.0500],[0.078, 0.114,-0.0420]], 0.00110, 6),
      wireHeadInR:  buildTubeMesh(gl, [[0.219,-0.127, 0.0432],[0.203,-0.144, 0.0360],[0.196,-0.146,-0.0180],[0.192,-0.146,-0.0490],[0.120,-0.143,-0.0500],[0.078,-0.114,-0.0420]], 0.00110, 6),
      // CNC Headlight Procedural CAD Meshes (4-fin aluminum barrel, silver bezel, parabolic chrome reflector, anti-glare top visor!)
      headlightBody:      buildHeadlightBody(gl, 32),
      headlightBezel:     buildHeadlightBezel(gl, 32),
      headlightReflector: buildHeadlightReflector(gl, 28),
      headlightVisor:     buildHeadlightVisor(gl, 18),
      wireHx711:    buildTubeMesh(gl, [[-0.045,0.000,0.118],[0.035,0.065,0.105],[0.064,0.135,0.080],[0.035,0.165,0.066]], 0.00078, 6),
      // Smooth Real-Life 40×40 mm Welded Chrome Wire Fan Finger Guard + Laser-Cut Circular-Hole Rear Fan Steel Wall Tile!
      fanGuard40:   buildFanGuard40Mesh(gl),
      fanWallHole:  buildFanWallHole(gl, 0.022, 0.022, 0.0190, 0.0028),
      // Exact 1:1 CNC Laser-Cut Chamfered Octagonal Nose Top Cover Plates WITH REAL PHYSICAL THROUGH-CUT VENTILATION SLOTS!
      coverPlateL:  (() => {
        const sx0 = 0.114, sx1 = 0.188, sy0 = 0.052, sy1 = 0.120;
        const polys = [
          // Rear strip (x in [0.095, sx0])
          [[0.095,0.013],[sx0,0.013],[sx0,0.193],[0.095,0.193]],
          // Inner strip (y in [0.013, sy0])
          [[sx0,0.013],[sx1,0.013],[sx1,sy0],[sx0,sy0]],
          // Outer chamfered strip (y in [sy1, 0.193])
          [[sx0,sy1],[sx1,sy1],[sx1,0.352-sx1],[0.159,0.193],[sx0,0.193]],
          // Front chamfered strip (x in [sx1, 0.227])
          [[sx1,0.013],[0.227,0.013],[0.227,0.125],[sx1,0.352-sx1]]
        ];
        // 5 solid 6.0 mm gold ribs separating 6 REAL physical through-cut cooling slots over RPi 5 Active Cooler!
        const nSlots = 6, span = sx1 - sx0, pitch = span / nSlots, slotW = 0.0066, ribW = pitch - slotW;
        for (let i = 1; i < nSlots; i++) {
          const rx0 = sx0 + i * pitch - ribW * 0.5, rx1 = rx0 + ribW;
          polys.push([[rx0, sy0], [rx1, sy0], [rx1, sy1], [rx0, sy1]]);
        }
        return buildMultiPolyPlate(gl, polys, 0.0028);
      })(),
      coverPlateR:  (() => {
        const sx0 = 0.110, sx1 = 0.156, sy0 = -0.156, sy1 = -0.106;
        const polys = [
          // Rear strip (x in [0.095, sx0])
          [[0.095,-0.193],[sx0,-0.193],[sx0,0.011],[0.095,0.011]],
          // Inner strip (y in [sy1, 0.011] - holds Mast collar!)
          [[sx0,sy1],[sx1,sy1],[sx1,0.011],[sx0,0.011]],
          // Outer strip (y in [-0.193, sy0])
          [[sx0,-0.193],[sx1,-0.193],[sx1,sy0],[sx0,sy0]],
          // Front chamfered strip (x in [sx1, 0.227])
          [[sx1,-0.193],[0.159,-0.193],[0.227,-0.125],[0.227,0.011],[sx1,0.011]]
        ];
        // 3 solid gold ribs separating 4 REAL physical through-cut slots over Audio/IRF520 bay!
        const nSlots = 4, span = sx1 - sx0, pitch = span / nSlots, slotW = 0.0062, ribW = pitch - slotW;
        for (let i = 1; i < nSlots; i++) {
          const rx0 = sx0 + i * pitch - ribW * 0.5, rx1 = rx0 + ribW;
          polys.push([[rx0, sy0], [rx1, sy0], [rx1, sy1], [rx0, sy1]]);
        }
        return buildMultiPolyPlate(gl, polys, 0.0028);
      })(),
      // Exact 1:1 Coplanar CNC Laser-Cut Brushed-Gold Side Pocket Covers WITH REAL PHYSICAL THROUGH-CUT VENTILATION SLOT STRIPS (Rear + Front Heat-Relief Zones!)
      sideCoverL: (() => {
        const xMin = -0.2645, xMax = 0.0935, yMin = 0.131, yMax = 0.193, vy0 = 0.145, vy1 = 0.179;
        const rx0 = -0.232, rx1 = -0.172, fx0 = 0.032, fx1 = 0.074;
        const rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
        const polys = [
          rect(xMin, rx0, yMin, yMax), rect(rx1, fx0, yMin, yMax), rect(fx1, xMax, yMin, yMax),
          rect(rx0, rx1, yMin, vy0), rect(rx0, rx1, vy1, yMax),
          rect(fx0, fx1, yMin, vy0), rect(fx0, fx1, vy1, yMax)
        ];
        // Rear-Left Vent Zone (5 exact 6.4 mm through-cut slots, 4 solid 7.0 mm ribs)
        const rN = 5, rSlot = 0.0064, rRib = ((rx1 - rx0) - rN * rSlot) / (rN - 1);
        for (let i = 0; i < rN - 1; i++) {
          const a = rx0 + (i + 1) * rSlot + i * rRib;
          polys.push(rect(a, a + rRib, vy0, vy1));
        }
        // Front-Left Vent Zone over HX711 & front 12V grommet (4 exact 5.6 mm through-cut slots, 3 solid 6.53 mm ribs)
        const fN = 4, fSlot = 0.0056, fRib = ((fx1 - fx0) - fN * fSlot) / (fN - 1);
        for (let i = 0; i < fN - 1; i++) {
          const a = fx0 + (i + 1) * fSlot + i * fRib;
          polys.push(rect(a, a + fRib, vy0, vy1));
        }
        return buildMultiPolyPlate(gl, polys, 0.0028);
      })(),
      sideCoverR: (() => {
        const xMin = -0.2645, xMax = 0.0935, yMin = -0.193, yMax = -0.131, vy0 = -0.179, vy1 = -0.145;
        const rx0 = -0.232, rx1 = -0.172, fx0 = 0.032, fx1 = 0.074;
        const rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
        const polys = [
          rect(xMin, rx0, yMin, yMax), rect(rx1, fx0, yMin, yMax), rect(fx1, xMax, yMin, yMax),
          rect(rx0, rx1, yMin, vy0), rect(rx0, rx1, vy1, yMax),
          rect(fx0, fx1, yMin, vy0), rect(fx0, fx1, vy1, yMax)
        ];
        // Rear-Right Vent Zone (5 exact 6.4 mm through-cut slots symmetrical to Rear-Left!)
        const rN = 5, rSlot = 0.0064, rRib = ((rx1 - rx0) - rN * rSlot) / (rN - 1);
        for (let i = 0; i < rN - 1; i++) {
          const a = rx0 + (i + 1) * rSlot + i * rRib;
          polys.push(rect(a, a + rRib, vy0, vy1));
        }
        // Front-Right Vent Zone over front-right 12V grommet & IRF520/Audio pass-through (4 exact 5.6 mm through-cut slots!)
        const fN = 4, fSlot = 0.0056, fRib = ((fx1 - fx0) - fN * fSlot) / (fN - 1);
        for (let i = 0; i < fN - 1; i++) {
          const a = fx0 + (i + 1) * fSlot + i * fRib;
          polys.push(rect(a, a + fRib, vy0, vy1));
        }
        return buildMultiPolyPlate(gl, polys, 0.0028);
      })()
    };

    const textures = {
      // Clinic speckled vinyl tile floor (just like the real laboratory tiles in the photo!)
      floor: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#e5e7ea'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 6500; i++) {
          const shades = ['rgba(120,115,105,0.08)','rgba(165,160,150,0.09)','rgba(90,98,110,0.06)'];
          ctx.fillStyle = shades[i % 3];
          ctx.fillRect(Math.random()*w, Math.random()*h, 2 + Math.random()*3, 1.5 + Math.random()*2);
        }
        ctx.strokeStyle = '#c5cbd4'; ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
        ctx.strokeStyle = 'rgba(148,163,184,0.36)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(w/2, 0); ctx.lineTo(w/2, h); ctx.moveTo(0, h/2); ctx.lineTo(w, h/2); ctx.stroke();
      }, true),

      zoneBase: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#dfe5ec'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 14; ctx.setLineDash([28, 16]);
        ctx.strokeRect(12, 12, w - 24, h - 24); ctx.setLineDash([]);
        ctx.fillStyle = '#0f172a'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('БАЗА', w / 2, h / 2 - 4);
        ctx.font = 'bold 20px monospace'; ctx.fillStyle = '#b45309';
        ctx.fillText('ЗАРЯДКА 12V', w / 2, h / 2 + 30);
      }, false),

      zonePost1: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#dcfce7'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 14;
        ctx.strokeRect(12, 12, w - 24, h - 24);
        ctx.fillStyle = '#14532d'; ctx.font = 'bold 38px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('ПОСТ 1', w / 2, h / 2 - 4);
        ctx.font = 'bold 20px monospace'; ctx.fillStyle = '#15803d';
        ctx.fillText('МЕД. ДОСТАВКА', w / 2, h / 2 + 30);
      }, false),

      // Glossy freshly-mopped slippery hospital floor patch (μ = 0.22)
      wetFloor: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        const g = ctx.createRadialGradient(w/2, h/2, 18, w/2, h/2, w*0.52);
        g.addColorStop(0, '#9bd8f5'); g.addColorStop(0.65, '#bae6fd'); g.addColorStop(1, '#dbeafe');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Glossy specular water sheen streaks
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(28, 64); ctx.quadraticCurveTo(128, 36, 220, 74); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(46, 174); ctx.quadraticCurveTo(138, 198, 224, 152); ctx.stroke();
        ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 6; ctx.setLineDash([16, 12]);
        ctx.strokeRect(8, 8, w - 16, h - 16); ctx.setLineDash([]);
        ctx.fillStyle = '#0369a1'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('МОКРЫЙ ПОЛ', w / 2, h / 2 - 2);
        ctx.font = 'bold 20px monospace';
        ctx.fillText('μ = 0.22 (СКОЛЬЗКО)', w / 2, h / 2 + 28);
      }, false),

      // Brushed Anodized Gold Sheet Aluminum (real 2.0-3.0 mm bent metal finish, directional micro-brushing!)
      goldGrain: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#e5bc54'); g.addColorStop(0.32, '#cfa036'); g.addColorStop(0.68, '#dcb045'); g.addColorStop(1, '#b88622');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Fine directional anodized aluminum brush lines
        for (let y = 0; y < h; y += 1) {
          const a = (y % 3 === 0) ? 0.065 : ((y % 2 === 0) ? 0.03 : 0.045);
          ctx.fillStyle = (y % 2 === 0) ? `rgba(255,250,225,${a})` : `rgba(85,52,10,${a * 0.75})`;
          ctx.fillRect(0, y, w, 1);
        }
        // Subtle metallic flake sheen & machined border bevel
        for (let i = 0; i < 1600; i++) {
          ctx.fillStyle = `rgba(255,248,210,${Math.random()*0.06})`;
          ctx.fillRect(Math.random()*w, Math.random()*h, 6 + Math.random()*16, 1);
        }
        ctx.strokeStyle = 'rgba(255,245,200,0.22)'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, w - 4, h - 4);
      }, false),

      // Slim Laser-Etched Brushed-Gold Service Legend Strip (mounted flush on outer margin of Right Side Cover beside the 4 buyable components!)
      srvLabels: makeCanvasTex(gl, 512, 64, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#d8ac42'); g.addColorStop(0.5, '#cea037'); g.addColorStop(1, '#c4942e');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(24,18,10,0.45)'; ctx.lineWidth = 2;
        ctx.strokeRect(2, 2, w - 4, h - 4);
        ctx.fillStyle = 'rgba(18,14,10,0.88)';
        ctx.font = 'bold 26px monospace'; ctx.textAlign = 'center';
        ctx.fillText('USB 3.0', 106, 42);
        ctx.fillText('UNLOCK',  267, 42);
        ctx.fillText('WI-FI',   390, 42);
        ctx.fillText('ROS 2',   467, 42);
      }, false),

      // Fine Black Woven PVC / Stainless Dust-Filter Mesh Texture (32×32 fine micro-mesh with real alpha-cutout pores!)
      ventMesh: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const step = 8;
        for (let y = 0; y < h; y += step) {
          ctx.fillStyle = '#171b23';
          ctx.fillRect(0, y, w, 3);
          ctx.fillStyle = '#323a4a';
          ctx.fillRect(0, y + 1, w, 1);
        }
        for (let x = 0; x < w; x += step) {
          ctx.fillStyle = '#12161d';
          ctx.fillRect(x, 0, 3, h);
          ctx.fillStyle = '#394356';
          ctx.fillRect(x + 1, 0, 1, h);
        }
      }, true),

      // Industrial ISO Yellow-Black Diagonal Safety Hazard Stripe Tape (Cliff Edge, Tilt Table, Cobblestone Borders)
      hazardStripe: makeCanvasTex(gl, 256, 64, (ctx, w, h) => {
        ctx.fillStyle = '#f5b800'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#14171f';
        for (let x = -h; x < w + h; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, h); ctx.lineTo(x + 24, h); ctx.lineTo(x + 24 + h * 0.75, 0); ctx.lineTo(x + h * 0.75, 0);
          ctx.closePath(); ctx.fill();
        }
      }, true),

      // Brushed Stainless Steel Hospital Elevator Sliding Door Texture
      elevDoor: makeCanvasTex(gl, 256, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#9aa4b2'); g.addColorStop(0.5, '#cbd4e0'); g.addColorStop(1, '#8c96a4');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 2) {
          ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
          ctx.fillRect(0, y, w, 1);
        }
        // Recessed vertical safety vision glass panel + dark rubber seal strip
        ctx.fillStyle = '#1e293b'; ctx.fillRect(72, 46, 112, 168);
        ctx.fillStyle = '#38bdf8'; ctx.globalAlpha = 0.24; ctx.fillRect(80, 54, 96, 152); ctx.globalAlpha = 1.0;
        ctx.strokeStyle = '#475569'; ctx.lineWidth = 6; ctx.strokeRect(72, 46, 112, 168);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
      }, false),

      // Anti-Slip Rubber Tilt-Table Deck Mat with ISO Alignment Crosshairs
      tiltDeck: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#1b2029'; ctx.fillRect(0, 0, w, h);
        // Molded anti-slip diamond-plate ridges
        ctx.fillStyle = '#262d3a';
        for (let y = 8; y < h; y += 16) {
          for (let x = 8; x < w; x += 16) {
            ctx.fillRect(x, y, 6, 3);
            ctx.fillRect(x + 7, y + 6, 3, 6);
          }
        }
        // Crisp yellow center alignment crosshairs + perimeter border
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 6; ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.strokeStyle = 'rgba(245,158,11,0.55)'; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
        ctx.beginPath(); ctx.moveTo(w/2, 24); ctx.lineTo(w/2, h - 24); ctx.moveTo(24, h/2); ctx.lineTo(w - 24, h/2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#f59e0b'; ctx.font = 'bold 24px monospace'; ctx.textAlign = 'center';
        ctx.fillText('ISO TILT TABLE  0° – 45°', w / 2, 54);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 18px monospace';
        ctx.fillText('ANTI-SLIP μ=1.05 · STATIC STABILITY', w / 2, h - 34);
      }, false),

      // European Granite Cobblestone Paver Texture
      cobbleStone: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3a3f47'; ctx.fillRect(0, 0, w, h);
        const bw = 64, bh = 32;
        for (let r = 0; r < h / bh; r++) {
          const off = (r % 2) * (bw / 2);
          for (let c = -1; c <= w / bw; c++) {
            const shade = 112 + ((r * 31 + c * 17) & 31);
            ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
            ctx.fillRect(c * bw + off + 3, r * bh + 3, bw - 6, bh - 6);
            ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2;
            ctx.strokeRect(c * bw + off + 4, r * bh + 4, bw - 8, bh - 8);
          }
        }
      }, true),

      // Crinkled iridescent/metallic thermal foil (exact photo look!)
      foil: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#d8e0e8'); g.addColorStop(0.5, '#c2ccd6'); g.addColorStop(1, '#dfe6ee');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Crinkled micro-facets with subtle pearlescent thermal shimmer
        for (let i = 0; i < 1600; i++) {
          const x = Math.random()*w, y = Math.random()*h, sz = 4 + Math.random()*14;
          const cols = [
            'rgba(255,255,255,0.28)','rgba(100,116,139,0.20)','rgba(226,232,240,0.26)',
            'rgba(186,230,253,0.14)','rgba(233,213,255,0.10)','rgba(71,85,105,0.16)'
          ];
          ctx.fillStyle = cols[i % cols.length];
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + sz, y + (Math.random()-0.5)*sz);
          ctx.lineTo(x + (Math.random()-0.5)*sz, y + sz);
          ctx.closePath();
          ctx.fill();
        }
        for (let i = 0; i < 260; i++) {
          ctx.strokeStyle = i % 2 ? 'rgba(255,255,255,0.34)' : 'rgba(51,65,85,0.20)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          const x = Math.random()*w, y = Math.random()*h;
          ctx.moveTo(x, y); ctx.lineTo(x + (Math.random()-0.5)*50, y + (Math.random()-0.5)*50); ctx.stroke();
        }
      }, false),

      // Realistic expanded polystyrene (EPS) beaded foam texture!
      foam: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#f4f6f9'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 2400; i++) {
          const x = Math.random()*w, y = Math.random()*h, r = 2.5 + Math.random()*4.5;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(226,232,240,0.45)';
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
          ctx.strokeStyle = 'rgba(148,163,184,0.24)'; ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }, false),

      // Blue masking tape exactly like the photo: "REFRIGERATED / DELIVERY - DO NOT OPEN"
      blueTape: makeCanvasTex(gl, 1024, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#2563c2'); g.addColorStop(0.5, '#1d56b0'); g.addColorStop(1, '#194a99');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Subtle crepe masking tape vertical grain
        for (let x = 0; x < w; x += 3) {
          ctx.fillStyle = (x % 6 === 0) ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
          ctx.fillRect(x, 0, 1.5, h);
        }
        ctx.fillStyle = '#09152b';
        ctx.font = 'bold 66px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('REFRIGERATED', w / 2, 104);
        ctx.font = 'bold 46px "Segoe UI", sans-serif';
        ctx.fillText('DELIVERY - DO NOT OPEN', w / 2, 186);
      }, false),

      // High-res side tray decal: exact navy ROS 2 sticker + cream marker-style "DELIVERY ROBOT v1.2" tape!
      trayLabel: makeCanvasTex(gl, 1024, 256, (ctx, w, h) => {
        // Satin gold background
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#d8aa40'); g.addColorStop(1, '#c3902a');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

        // Navy ROS 2 square badge on the left
        ctx.fillStyle = '#243c7a';
        ctx.fillRect(42, 26, 204, 204);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 4;
        ctx.strokeRect(42, 26, 204, 204);
        ctx.fillStyle = '#f8fafc';
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            ctx.beginPath();
            ctx.arc(98 + c * 46, 66 + r * 38, 10, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.font = 'bold 42px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('ROS 2', 144, 214);

        // Cream masking-tape label "DELIVERY ROBOT v1.2" matching the photo!
        ctx.fillStyle = '#f4ebd4';
        ctx.fillRect(276, 36, 700, 174);
        ctx.strokeStyle = 'rgba(120,90,40,0.25)'; ctx.lineWidth = 4;
        ctx.strokeRect(276, 36, 700, 174);
        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 62px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DELIVERY ROBOT v1.2', 626, 144);
      }, false),

      // Matte Black Powder-Coated 2.0 mm Sheet Steel/Aluminum Lower Hull (NO plywood — real bent metal!)
      hullBlack: makeCanvasTex(gl, 512, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#1d2128'); g.addColorStop(0.5, '#15181e'); g.addColorStop(1, '#101318');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Fine matte sand-blasted powder-coat texture
        for (let i = 0; i < 3800; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
          ctx.fillRect(Math.random()*w, Math.random()*h, 2, 2);
        }
        // Bent sheet-metal flange seam lines along top/bottom & corners (real 3D M4 bolts rendered in geometry!)
        ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 2;
        ctx.strokeRect(10, 10, w - 20, h - 20);
      }, false),

      // 3D-Printed Dark-Grey PETG Micro-Layer Texture (0.2 mm FDM lines for genuine plastic mounts/collars!)
      petg: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3d434d'; ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 3) {
          ctx.fillStyle = (y % 6 === 0) ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)';
          ctx.fillRect(0, y, w, 1.5);
        }
      }, true),

      // Helical Stainless Steel M8 Threaded Rod Texture
      threadM8: makeCanvasTex(gl, 256, 64, (ctx, w, h) => {
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 6) {
          ctx.fillStyle = 'rgba(30,41,59,0.52)'; ctx.fillRect(x, 0, 2.5, h);
          ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(x + 2.5, 0, 1.5, h);
        }
      }, true),

      // Off-Road Rubber Tire Sidewall Grain + White Technical Lettering ("Ø160×65 • 6×6 ROVER")
      tireSide: makeCanvasTex(gl, 512, 128, (ctx, w, h) => {
        ctx.fillStyle = '#15181d'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 3600; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
          ctx.fillRect(Math.random()*w, Math.random()*h, 2, 2);
        }
        ctx.fillStyle = 'rgba(226,232,240,0.68)'; ctx.font = 'bold 16px monospace'; ctx.textAlign = 'center';
        ctx.fillText('Ø160×65  OFF-ROAD 6×6', 128, 30);
        ctx.fillText('DELIVERY ROBOT  M+S', 384, 30);
        ctx.fillText('Ø160×65  OFF-ROAD 6×6', 128, 108);
        ctx.fillText('DELIVERY ROBOT  M+S', 384, 108);
      }, true),

      // Embossed Blue HDPE Freezer PCM Cold-Pack Texture
      pcmPack: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#0ea5e9'); g.addColorStop(0.5, '#0284c7'); g.addColorStop(1, '#0369a1');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Molded HDPE reinforcement ribs
        for (let x = 22; x < w - 16; x += 36) {
          ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x, 18, 8, h - 36);
          ctx.fillStyle = 'rgba(3,50,90,0.22)'; ctx.fillRect(x + 8, 18, 4, h - 36);
        }
        ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('PCM +4°C', w / 2, h / 2 - 4);
        ctx.font = 'bold 15px monospace';
        ctx.fillText('MEDICAL COLD PACK', w / 2, h / 2 + 24);
      }, false),

      // Crisp Medical Vaccine Vial Wrap-Around Label + Barcode
      vialLabel: makeCanvasTex(gl, 256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0284c7'; ctx.fillRect(0, 0, w, 24);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('VACCINE • 2–8°C', w / 2, 17);
        ctx.fillStyle = '#0f172a'; ctx.font = 'bold 16px monospace';
        ctx.fillText('LOT #M26-04', w / 2, 52);
        // Crisp miniature barcode
        for (let x = 28; x < w - 28; x += 6) {
          ctx.fillRect(x, 66, (x % 12 === 0) ? 3.5 : 1.5, 42);
        }
      }, false),

      // Authentic Logitech C270 HD 720p Front Faceplate Texture (Mirrored horizontally to read crisp L->R on +X flatBox face!)
      c270Face: makeCanvasTex(gl, 512, 256, (ctx, w, h) => {
        ctx.save();
        ctx.translate(w, 0); ctx.scale(-1, 1);
        // Dark metallic brushed titanium outer accent border
        const gOut = ctx.createLinearGradient(0, 0, 0, h);
        gOut.addColorStop(0, '#3a414d'); gOut.addColorStop(0.5, '#252a33'); gOut.addColorStop(1, '#1a1e26');
        ctx.fillStyle = gOut; ctx.fillRect(0, 0, w, h);
        // Glossy piano-black inner optical panel
        const gIn = ctx.createLinearGradient(0, 14, 0, h - 14);
        gIn.addColorStop(0, '#171b22'); gIn.addColorStop(0.35, '#0b0d12'); gIn.addColorStop(1, '#11141b');
        ctx.fillStyle = gIn; ctx.fillRect(24, 14, w - 48, h - 28);
        ctx.strokeStyle = '#475569'; ctx.lineWidth = 3; ctx.strokeRect(24, 14, w - 48, h - 28);
        // Left side: RightSound acoustic microphone perforated grille (3×4 clean micro-dots!)
        ctx.fillStyle = '#030508';
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.beginPath(); ctx.arc(70 + c * 18, 96 + r * 20, 4.2, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#334155'; ctx.lineWidth = 1; ctx.stroke();
          }
        }
        // Subtle crisp 'logitech' & 'HD 720p' silkscreen print
        ctx.fillStyle = '#cbd5e1'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('logitech', 98, 56);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 17px monospace';
        ctx.fillText('HD 720p', 416, 206);
        // Right side: dark pill-shaped LED bezel frame
        ctx.fillStyle = '#07090d'; ctx.fillRect(394, 108, 44, 34);
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 2.5; ctx.strokeRect(394, 108, 44, 34);
        ctx.restore();
      }, false),

      // Rear Black Anodized Aluminum Technical Warning & Port Nameplate
      rearPlate: makeCanvasTex(gl, 512, 160, (ctx, w, h) => {
        ctx.fillStyle = '#0f131a'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(14, 14, 154, 42);
        ctx.fillStyle = '#090b10'; ctx.font = 'bold 24px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('12.8V LiFePO4', 91, 43);
        ctx.fillStyle = '#ef4444'; ctx.fillRect(344, 14, 154, 42);
        ctx.fillStyle = '#ffffff'; ctx.fillText('E-STOP 30A', 421, 43);
        ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 22px monospace';
        ctx.fillText('DELIVERY ROBOT v1.2 • 6×6 ROVER', w / 2, 102);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 16px monospace';
        ctx.fillText('XT60 CHARGE • FAN 12V • MAN 2026', w / 2, 136);
      }, false),

      rpi5: makeCanvasTex(gl, 512, 320, (ctx, w, h) => {
        ctx.fillStyle = '#136b38'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1fb55d'; ctx.lineWidth = 2;
        for (let i = 0; i < 22; i++) {
          ctx.beginPath(); ctx.moveTo(30, 32 + i*12); ctx.lineTo(w - 30, 32 + i*12); ctx.stroke();
        }
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(184, 92, 108, 108);
        ctx.fillStyle = '#1e293b'; ctx.fillRect(68, 96, 72, 96);
        // 40-pin GPIO gold header
        ctx.fillStyle = '#1e293b'; ctx.fillRect(46, 12, 412, 28);
        ctx.fillStyle = '#eab308';
        for (let i = 0; i < 20; i++) {
          ctx.fillRect(54 + i * 20, 16, 7, 8);
          ctx.fillRect(54 + i * 20, 28, 7, 8);
        }
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 26px monospace'; ctx.fillText('Raspberry Pi 5 8GB', 110, 286);
      }, false),

      // 1:1 12.8V 12Ah LiFePO4 4S Battery Shrink-Wrap Label Texture
      lifepo4: makeCanvasTex(gl, 512, 320, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#1a60c9'); g.addColorStop(0.5, '#134ea8'); g.addColorStop(1, '#0e3c82');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(28, 34, w - 56, h - 68);
        ctx.fillStyle = '#0f172a'; ctx.fillRect(28, 34, w - 56, 54);
        ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('LiFePO4  12.8V  12Ah', w / 2, 73);
        ctx.fillStyle = '#0f172a'; ctx.font = 'bold 24px monospace';
        ctx.fillText('153.6 Wh • 4S BMS 30A', w / 2, 134);
        ctx.fillStyle = '#475569'; ctx.font = 'bold 18px monospace';
        ctx.fillText('151 × 98 × 84 mm • 1.55 kg', w / 2, 174);
        ctx.fillStyle = '#dc2626'; ctx.fillRect(52, 206, 92, 46);
        ctx.fillStyle = '#111827'; ctx.fillRect(w - 144, 206, 92, 46);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 26px monospace';
        ctx.fillText('+12V', 98, 238); ctx.fillText('GND', w - 98, 238);
        ctx.fillStyle = '#16a34a'; ctx.font = 'bold 20px sans-serif';
        ctx.fillText('CE • RoHS • UN38.3', w / 2, 238);
      }, false),

      // 1:1 BTS7960 43A H-Bridge Motor Driver PCB Texture
      bts7960: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#154794'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 3; ctx.strokeRect(8, 8, w - 16, h - 16);
        // Twin Infineon BTN7960 MOSFET packages
        ctx.fillStyle = '#111827';
        ctx.fillRect(36, 42, 74, 86); ctx.fillRect(146, 42, 74, 86);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(46, 28, 54, 14); ctx.fillRect(156, 28, 54, 14);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
        ctx.fillText('BTS7960', 73, 90); ctx.fillText('BTS7960', 183, 90);
        // 74HC244 buffer IC + silkscreen
        ctx.fillStyle = '#0f172a'; ctx.fillRect(92, 148, 72, 28);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 18px monospace';
        ctx.fillText('IBT-2 43A H-BRIDGE', w / 2, 212);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 15px monospace';
        ctx.fillText('B+   B-   M+   M-', w / 2, 240);
      }, false),

      // 1:1 ESP32-WROOM-32 + Green Screw-Terminal Breakout Shield
      esp32: makeCanvasTex(gl, 512, 320, (ctx, w, h) => {
        ctx.fillStyle = '#166534'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 3; ctx.strokeRect(10, 10, w - 20, h - 20);
        // Inner dark ESP32 DevKitC PCB
        ctx.fillStyle = '#111827'; ctx.fillRect(58, 74, 396, 172);
        // Gold Wi-Fi meander PCB antenna on left
        ctx.strokeStyle = '#eab308'; ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(74, 110); ctx.lineTo(114, 110); ctx.lineTo(114, 134); ctx.lineTo(84, 134);
        ctx.lineTo(84, 158); ctx.lineTo(114, 158); ctx.lineTo(114, 184); ctx.lineTo(74, 184);
        ctx.stroke();
        // Silver RF Metal Shield Can "ESP-WROOM-32"
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(138, 96, 132, 128);
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3; ctx.strokeRect(138, 96, 132, 128);
        ctx.fillStyle = '#1e293b'; ctx.font = 'bold 18px monospace'; ctx.textAlign = 'center';
        ctx.fillText('ESP-WROOM', 204, 150); ctx.fillText('32 (WiFi/BT)', 204, 176);
        // Pin rows
        ctx.fillStyle = '#eab308';
        for (let i = 0; i < 19; i++) {
          ctx.fillRect(72 + i * 20, 56, 10, 14);
          ctx.fillRect(72 + i * 20, 250, 10, 14);
        }
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 18px monospace';
        ctx.fillText('HALL ENCODERS + PWM SHIELD', w / 2, 302);
      }, false),

      // 1:1 Waterproof Aluminum DC-DC 12V -> 5V 5A (25W) Converter Nameplate
      dcdc: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0f172a'; ctx.fillRect(16, 20, w - 32, h - 40);
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3; ctx.strokeRect(16, 20, w - 32, h - 40);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('DC-DC BUCK', w / 2, 72);
        ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 30px monospace';
        ctx.fillText('12V → 5V', w / 2, 124);
        ctx.fillStyle = '#facc15'; ctx.font = 'bold 26px monospace';
        ctx.fillText('5A / 25W', w / 2, 168);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 15px monospace';
        ctx.fillText('IP67 • RPi 5 RAIL', w / 2, 212);
      }, false),

      // 1:1 HC-SR04 Ultrasonic Module Royal-Blue PCB Silkscreen (45 × 20 mm)
      hcsr04: makeCanvasTex(gl, 512, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1246a6'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
        // 4 corner silver mounting pads
        ctx.fillStyle = '#e2e8f0';
        for (const [cx, cy] of [[24,24],[w-24,24],[24,h-24],[w-24,h-24]]) {
          ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#e2e8f0';
        }
        // Transducer footprint circles + silkscreen T / R
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(136, 128, 82, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(376, 128, 82, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 30px monospace'; ctx.textAlign = 'center';
        ctx.fillText('HC-SR04', w / 2, 46);
        ctx.font = 'bold 26px monospace';
        ctx.fillText('T', 46, 140); ctx.fillText('R', w - 46, 140);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 18px monospace';
        ctx.fillText('VCC  TRIG  ECHO  GND', w / 2, h - 18);
      }, false),

      // 1:1 INA226 36V High-Precision I2C Current/Power Monitor PCB (20 × 19 mm)
      ina226: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#4c1d95'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
        // Gold mounting holes
        ctx.fillStyle = '#eab308';
        for (const [cx, cy] of [[26,26],[w-26,26],[26,h-26],[w-26,h-26]]) {
          ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#1e1b4b'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#eab308';
        }
        // Center INA226 MSOP-10 IC silkscreen + copper traces
        ctx.fillStyle = '#0f172a'; ctx.fillRect(92, 92, 72, 58);
        ctx.fillStyle = '#cbd5e1';
        for (let p = 0; p < 5; p++) {
          ctx.fillRect(78, 98 + p * 10, 14, 5);
          ctx.fillRect(164, 98 + p * 10, 14, 5);
        }
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 28px monospace'; ctx.textAlign = 'center';
        ctx.fillText('INA226', w / 2, 58);
        ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 18px monospace';
        ctx.fillText('I2C • 16-BIT', w / 2, 188);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px monospace';
        ctx.fillText('IN+  IN-  SDA  SCL', w / 2, 224);
      }, false),

      // Black PVC Dust-Filter Intake Mesh (cheap $0.5 radio-market fan filter mesh!)
      ventMesh: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#090b10'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1e2430'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = '#1d2430';
        for (let y = 14; y < h - 10; y += 12) {
          for (let x = 14 + ((y / 12) % 2) * 6; x < w - 10; x += 12) {
            ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
        for (let i = 8; i < w; i += 12) {
          ctx.beginPath(); ctx.moveTo(i, 6); ctx.lineTo(i, h - 6); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(6, i); ctx.lineTo(w - 6, i); ctx.stroke();
        }
      }, false),

      // Green 4S 40A LiFePO4 BMS PCB (mounted on top of battery pack with MOSFET bank & JST-XH balance header!)
      bms4s: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#0f5c36'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#34d399'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
        // 8x black power MOSFETs in two neat rows
        ctx.fillStyle = '#111827';
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.fillRect(26 + c * 46, 36 + r * 44, 34, 28);
            ctx.fillStyle = '#cbd5e1'; ctx.fillRect(28 + c * 46, 64 + r * 44, 30, 5);
            ctx.fillStyle = '#111827';
          }
        }
        // Copper solder pads B- B1 B2 B3 B+
        ctx.fillStyle = '#eab308';
        for (let i = 0; i < 5; i++) ctx.fillRect(24 + i * 44, 152, 26, 22);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
        ctx.fillText('4S 40A LiFePO4 BMS', w / 2, 210);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 15px monospace';
        ctx.fillText('B-   B1   B2   B3   B+', w / 2, 236);
      }, false),

      // Iconic White DHT22 / AM2302 Digital Temp & Humidity Sensor Louver Grille!
      dht22: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f1f5f9'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
        // Classic 4x4 grid of air intake slots
        ctx.fillStyle = '#334155';
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.fillRect(28 + c * 52, 68 + r * 36, 38, 22);
          }
        }
        ctx.fillStyle = '#475569'; ctx.font = 'bold 28px monospace'; ctx.textAlign = 'center';
        ctx.fillText('AM2302 / DHT22', w / 2, 46);
        ctx.fillStyle = '#64748b'; ctx.font = 'bold 18px monospace';
        ctx.fillText('TEMP • %RH', w / 2, 236);
      }, false),

      // Royal-Blue DS3231 AT24C32 High-Precision RTC PCB!
      ds3231: makeCanvasTex(gl, 256, 160, (ctx, w, h) => {
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, w - 12, h - 12);
        // DS3231 SOIC-16 IC chip
        ctx.fillStyle = '#0f172a'; ctx.fillRect(26, 44, 62, 72);
        ctx.fillStyle = '#cbd5e1';
        for (let p = 0; p < 8; p++) {
          ctx.fillRect(16, 48 + p * 8, 10, 4);
          ctx.fillRect(88, 48 + p * 8, 10, 4);
        }
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center';
        ctx.fillText('DS3231 RTC', 175, 42);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px monospace';
        ctx.fillText('CR2032 3V', 175, 136);
      }, false),

      // Dark-Blue XY-MOS Dual-MOSFET Electronic Switch Module (30A peak E-Stop switch!)
      xymos: makeCanvasTex(gl, 256, 160, (ctx, w, h) => {
        ctx.fillStyle = '#1e3a8a'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, w - 12, h - 12);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(72, 24, 48, 46);
        ctx.fillRect(136, 24, 48, 46);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(84, 70, 24, 14);
        ctx.fillRect(148, 70, 24, 14);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 24px monospace'; ctx.textAlign = 'center';
        ctx.fillText('XY-MOS 400W', w / 2, 118);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px monospace';
        ctx.fillText('TRIG • VIN • VOUT', w / 2, 144);
      }, false),

      // Laser-Engraved Anodized Black Aluminum Service Panel Faceplate (USB 3.0 + MANUAL UNLOCK + WIFI / ROS2!)
      servicePanel: makeCanvasTex(gl, 512, 160, (ctx, w, h) => {
        ctx.fillStyle = '#11151d'; ctx.fillRect(0, 0, w, h);
        // Subtle fine brushed anodized grain
        ctx.fillStyle = 'rgba(255,255,255,0.025)';
        for (let y = 0; y < h; y += 2) ctx.fillRect(0, y, w, 1);
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 5; ctx.strokeRect(5, 5, w - 10, h - 10);
        // Top header technical strip
        ctx.fillStyle = '#1e293b'; ctx.fillRect(10, 10, w - 20, 26);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 15px monospace'; ctx.textAlign = 'center';
        ctx.fillText('SERVICE PANEL  •  RPi 5 DEBUG / OVERRIDE', w / 2, 28);
        // Section dividers
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(175, 42); ctx.lineTo(175, 146); ctx.moveTo(345, 42); ctx.lineTo(345, 146); ctx.stroke();
        // Bottom crisp white laser-engraved legends under USB-A, MANUAL UNLOCK, and WIFI/ROS2 LEDs
        ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 17px monospace';
        ctx.fillText('USB 3.0', 92, 140);
        ctx.fillStyle = '#f87171';
        ctx.fillText('MANUAL UNLOCK', 260, 140);
        ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 15px monospace';
        ctx.fillText('Wi-Fi', 392, 140);
        ctx.fillText('ROS 2', 462, 140);
      }, false),

      // Purple GY-530 VL53L0X Laser ToF 940nm Breakout PCB (13 × 10.5 mm — high-res 1:1 silkscreen!)
      vl53l0x: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#4c1d95'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 6; ctx.strokeRect(6, 6, w - 12, h - 12);
        // Subtle copper PCB routing traces
        ctx.strokeStyle = 'rgba(192,132,252,0.22)'; ctx.lineWidth = 3;
        for (let i = 0; i < 6; i++) {
          const px = 38 + i * 36;
          ctx.beginPath(); ctx.moveTo(px, 224); ctx.lineTo(px, 168); ctx.stroke();
        }
        // Left & right gold-plated M2.5 mounting pads
        for (const cx of [28, w - 28]) {
          ctx.fillStyle = '#eab308'; ctx.beginPath(); ctx.arc(cx, 128, 16, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#1e1b4b'; ctx.beginPath(); ctx.arc(cx, 128, 8, 0, Math.PI * 2); ctx.fill();
        }
        // 6 gold-plated I2C header solder pads along bottom edge
        for (let i = 0; i < 6; i++) {
          const px = 38 + i * 36;
          ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(px, 224, 11, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(px, 224, 5, 0, Math.PI * 2); ctx.fill();
        }
        // SMD 2.8V SOT-23 LDO voltage regulator & 0402 pull-up resistors
        ctx.fillStyle = '#0f172a'; ctx.fillRect(46, 56, 24, 18);
        ctx.fillStyle = '#94a3b8'; ctx.fillRect(184, 58, 18, 10); ctx.fillRect(184, 74, 18, 10);
        // Center LGA-12 optical VL53L0X package silkscreen outline + dark IR window
        ctx.fillStyle = '#090d16'; ctx.fillRect(68, 92, 120, 72);
        ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.strokeRect(66, 90, 124, 76);
        // Left VCSEL emitter (crimson-ruby) & right SPAD receiver (deep sapphire)
        ctx.fillStyle = '#991b1b'; ctx.beginPath(); ctx.arc(102, 128, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e3a8a'; ctx.beginPath(); ctx.arc(154, 128, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 24px monospace'; ctx.textAlign = 'center';
        ctx.fillText('GY-530 VL53L0X', w / 2, 38);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px monospace';
        ctx.fillText('VIN GND SCL SDA', w / 2, 198);
      }, false),

      // Matte Dark-Graphite Side Cable-Duct Snap-Cover Texture (realistic molded PVC/PETG longitudinal ridges & slot marks!)
      cableDuct: makeCanvasTex(gl, 512, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1b1f27'; ctx.fillRect(0, 0, w, h);
        // Longitudinal snap-lid bevel grooves
        ctx.fillStyle = '#262c37'; ctx.fillRect(0, 10, w, 8); ctx.fillRect(0, h - 18, w, 8);
        ctx.fillStyle = '#101319'; ctx.fillRect(0, 18, w, 3); ctx.fillRect(0, h - 21, w, 3);
        // Subtle fine matte texture + periodic service clip ticks
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        for (let x = 24; x < w; x += 64) ctx.fillRect(x, 26, 4, h - 52);
        ctx.fillStyle = '#64748b'; ctx.font = 'bold 16px monospace'; ctx.textAlign = 'center';
        ctx.fillText('CABLE DUCT  26x22  •  12V / I2C / USB', w / 2, h / 2 + 6);
      }, false),

      // Iconic Crimson-Red SIM800L GSM/GPRS Module PCB (25 × 23 mm)
      sim800l: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b91c1c'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
        // Gold header pins along left & right edges
        ctx.fillStyle = '#eab308';
        for (let i = 0; i < 6; i++) {
          ctx.beginPath(); ctx.arc(22, 36 + i * 36, 7, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(w - 22, 36 + i * 36, 7, 0, Math.PI * 2); ctx.fill();
        }
        // Center metallic SIM800L RF module can
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(58, 52, 140, 146);
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 4; ctx.strokeRect(58, 52, 140, 146);
        ctx.fillStyle = '#1e293b'; ctx.font = 'bold 24px monospace'; ctx.textAlign = 'center';
        ctx.fillText('SIM800L', w / 2, 118);
        ctx.font = 'bold 15px monospace';
        ctx.fillText('GSM / GPRS', w / 2, 146);
        ctx.fillStyle = '#fef08a'; ctx.font = 'bold 14px monospace';
        ctx.fillText('4.1V  TX  RX  NET', w / 2, 232);
      }, false),

      // Iconic Matte-Black NRF24L01+ 2.4 GHz Transceiver PCB with Gold Zigzag PCB Trace Antenna!
      nrf24: makeCanvasTex(gl, 256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#0f131a'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#475569'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, w - 8, h - 8);
        // Bright gold PCB meander trace antenna on left third
        ctx.strokeStyle = '#eab308'; ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(18, 108); ctx.lineTo(18, 22); ctx.lineTo(36, 22); ctx.lineTo(36, 98);
        ctx.lineTo(54, 98); ctx.lineTo(54, 22); ctx.lineTo(72, 22); ctx.lineTo(72, 98);
        ctx.lineTo(86, 98); ctx.stroke();
        // Center QFN-20 nRF24L01+ chip & silver 16MHz crystal
        ctx.fillStyle = '#1e293b'; ctx.fillRect(108, 36, 48, 48);
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(166, 22, 22, 46);
        ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 15px monospace'; ctx.textAlign = 'center';
        ctx.fillText('nRF24L01+', 164, 112);
      }, false),

      // Tiny Emerald-Green MH Mini-360 (MP2307) Buck Converter PCB (17 × 11 mm)
      mini360: makeCanvasTex(gl, 192, 128, (ctx, w, h) => {
        ctx.fillStyle = '#15803d'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#86efac'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
        // 4 corner solder pads (IN+/IN-/OUT+/OUT-)
        ctx.fillStyle = '#eab308';
        for (const [cx, cy] of [[18,18],[18,h-18],[w-18,18],[w-18,h-18]]) {
          ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#1e293b'; ctx.fillRect(52, 24, 58, 58);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
        ctx.fillText('4R7', 81, 60);
        ctx.fillStyle = '#fef08a'; ctx.font = 'bold 13px monospace';
        ctx.fillText('MINI-360', w / 2, 112);
      }, false),

      // Classic Royal-Blue INA219 I2C Current Sensor PCB (25.5 × 22.3 mm) with Bold R100 Shunt!
      ina219: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
        // Large black SMD R100 (0.1 Ohm) precision current-sense resistor
        ctx.fillStyle = '#0f172a'; ctx.fillRect(68, 72, 120, 62);
        ctx.fillStyle = '#cbd5e1'; ctx.fillRect(58, 72, 12, 62); ctx.fillRect(186, 72, 12, 62);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 34px monospace'; ctx.textAlign = 'center';
        ctx.fillText('R100', w / 2, 114);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 26px monospace';
        ctx.fillText('INA219', w / 2, 48);
        ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px monospace';
        ctx.fillText('LOGIC  3.2A MAX', w / 2, 174);
        ctx.fillText('VCC GND SCL SDA', w / 2, 224);
      }, false),

      // Lush Alpine Mountain Meadow + Gravel Soil Texture (for 'field' Mountain Proving Ground)
      terrainGrass: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#4b6636'; ctx.fillRect(0, 0, w, h);
        // Organic soil & moss mottling patches
        for (let i = 0; i < 180; i++) {
          const x = (i * 73) % w, y = (i * 137) % h, r = 18 + (i % 34);
          ctx.fillStyle = i % 3 === 0 ? 'rgba(92,78,52,0.24)' : (i % 3 === 1 ? 'rgba(56,96,42,0.26)' : 'rgba(104,132,58,0.20)');
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
        // Fine grass blade strokes & tiny mountain gravel pebbles
        for (let i = 0; i < 2400; i++) {
          const x = (i * 97 + (i % 7) * 13) % w;
          const y = (i * 193 + (i % 11) * 17) % h;
          ctx.fillStyle = i % 4 === 0 ? 'rgba(138,168,78,0.34)' : (i % 4 === 1 ? 'rgba(42,64,28,0.38)' : (i % 4 === 2 ? 'rgba(122,108,82,0.28)' : 'rgba(72,110,48,0.32)'));
          ctx.fillRect(x, y, 2, 7 + (i % 6));
        }
        for (let i = 0; i < 280; i++) {
          const x = (i * 151) % w, y = (i * 223) % h;
          ctx.fillStyle = i % 2 ? 'rgba(162,158,148,0.36)' : 'rgba(84,78,68,0.34)';
          ctx.fillRect(x, y, 3 + (i % 3), 2 + (i % 3));
        }
      }, true),

      // Crisp Alpine Winter Snow Texture (for Snow weather -4°C)
      terrainSnow: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#dde7f2'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 160; i++) {
          const x = (i * 89) % w, y = (i * 149) % h, r = 24 + (i % 42);
          ctx.fillStyle = i % 2 ? 'rgba(182,202,226,0.26)' : 'rgba(255,255,255,0.42)';
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
        for (let i = 0; i < 1400; i++) {
          const x = (i * 103) % w, y = (i * 179) % h;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(148,176,208,0.22)';
          ctx.fillRect(x, y, 2, 2);
        }
      }, true),

      // Crystal Mountain Stream Water Surface (flowing ripples & white foam streaks)
      streamWater: makeCanvasTex(gl, 512, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0.00, '#5a8ea0');
        g.addColorStop(0.18, '#287a98');
        g.addColorStop(0.50, '#186384');
        g.addColorStop(0.82, '#287a98');
        g.addColorStop(1.00, '#5a8ea0');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Flowing longitudinal current streaks & foamy eddies
        for (let i = 0; i < 140; i++) {
          const x = 32 + ((i * 59) % (w - 64));
          const y = (i * 83) % h;
          const len = 36 + (i % 70);
          ctx.strokeStyle = i % 3 === 0 ? 'rgba(220,248,255,0.42)' : 'rgba(125,211,252,0.28)';
          ctx.lineWidth = 2 + (i % 3);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + Math.sin(i) * 14, y + len * 0.5, x, y + len);
          ctx.stroke();
        }
        // Subtle foam along banks
        ctx.fillStyle = 'rgba(235,250,255,0.28)';
        for (let y = 0; y < h; y += 16) {
          ctx.fillRect(4 + (y % 12), y, 16, 6);
          ctx.fillRect(w - 24 - (y % 10), y + 4, 16, 6);
        }
      }, true),

      // Rugged Grey Alpine Granite Rock Texture
      graniteRock: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6c727a'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1200; i++) {
          const x = (i * 67) % w, y = (i * 113) % h;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(215,220,226,0.34)' : (i % 3 === 1 ? 'rgba(42,46,52,0.42)' : 'rgba(98,108,84,0.24)');
          ctx.fillRect(x, y, 3 + (i % 4), 2 + (i % 4));
        }
        ctx.strokeStyle = 'rgba(30,34,40,0.45)'; ctx.lineWidth = 2;
        for (let i = 0; i < 16; i++) {
          const x = (i * 47) % w, y = (i * 71) % h;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 28, y + 18); ctx.stroke();
        }
      }, true),

      // Deep Alpine Spruce / Pine Needles Texture
      pineNeedles: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1e4228'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1600; i++) {
          const x = (i * 53) % w, y = (i * 97) % h;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(54,104,58,0.48)' : (i % 3 === 1 ? 'rgba(18,40,24,0.55)' : 'rgba(72,124,68,0.32)');
          ctx.fillRect(x, y, 2, 9);
        }
      }, true),

      // Crisp Medical Supply Cabinet Front (for realistic Clinic 360° interior)
      clinicCabinet: makeCanvasTex(gl, 256, 512, (ctx, w, h) => {
        ctx.fillStyle = '#eef2f6'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
        // Upper glass display door
        ctx.fillStyle = '#dbeafe'; ctx.fillRect(22, 26, w - 44, 210);
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 4; ctx.strokeRect(22, 26, w - 44, 210);
        // Shelves & sterile boxes inside glass door
        ctx.fillStyle = '#94a3b8'; ctx.fillRect(26, 94, w - 52, 6); ctx.fillRect(26, 164, w - 52, 6);
        ctx.fillStyle = '#38bdf8'; ctx.fillRect(44, 52, 46, 40); ctx.fillRect(102, 58, 42, 34);
        ctx.fillStyle = '#22c55e'; ctx.fillRect(156, 48, 52, 44);
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(42, 114, 62, 48); ctx.fillRect(120, 120, 82, 42);
        // Red medical cross emblem on lower cabinet door
        ctx.fillStyle = '#e2e8f0'; ctx.fillRect(22, 264, w - 44, 218);
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3; ctx.strokeRect(22, 264, w - 44, 218);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(w / 2 - 14, 314, 28, 84);
        ctx.fillRect(w / 2 - 42, 342, 84, 28);
        ctx.fillStyle = '#475569'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
        ctx.fillText('MED SUPPLY', w / 2, 444);
      }, false),

      // Iconic Red Conductive-Comb Water Leak Sensor PCB (40 × 16 mm, mounted on power bay floor!)
      waterSensor: makeCanvasTex(gl, 256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#b91c1c'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
        // 10 parallel gold-plated copper interdigitated water-sensing traces
        ctx.fillStyle = '#eab308';
        for (let i = 0; i < 10; i++) {
          ctx.fillRect(16, 12 + i * 10.5, 168, 5);
        }
        // Small SMD transistor/resistor + LED on right header end
        ctx.fillStyle = '#0f172a'; ctx.fillRect(198, 28, 22, 34);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 14px monospace'; ctx.textAlign = 'center';
        ctx.fillText('WATER', 214, 92);
        ctx.fillStyle = '#fde047'; ctx.fillText('S + -', 214, 112);
      }, false),

      // Classic Royal-Blue TCRT5000 IR Reflective Cliff Sensor Module PCB (32 × 14 mm)
      tcrt5000: makeCanvasTex(gl, 256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
        // Blue trimpot potentiometer & LM393 comparator IC
        ctx.fillStyle = '#2563eb'; ctx.fillRect(72, 26, 56, 56);
        ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.arc(100, 54, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.fillRect(142, 34, 46, 42);
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 18px monospace'; ctx.textAlign = 'center';
        ctx.fillText('TCRT5000 CLIFF', w / 2, 110);
      }, false),

      // Green HX711 24-Bit Load Cell Amplifier Breakout PCB (34×21 mm exact 1:1 silkscreen!)
      hx711: makeCanvasTex(gl, 256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#0f6c3d'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#86efac'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
        // SOIC-16 HX711 ADC IC in center
        ctx.fillStyle = '#11161f'; ctx.fillRect(88, 28, 80, 52);
        ctx.fillStyle = '#cbd5e1';
        for (let p = 0; p < 8; p++) {
          ctx.fillRect(92 + p * 9.5, 22, 5, 7);
          ctx.fillRect(92 + p * 9.5, 79, 5, 7);
        }
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 18px monospace'; ctx.textAlign = 'center';
        ctx.fillText('HX711 24-BIT', w / 2, 112);
        ctx.font = 'bold 14px monospace'; ctx.fillStyle = '#fde047';
        ctx.textAlign = 'left'; ctx.fillText('E+ E- A-', 12, 24);
        ctx.textAlign = 'right'; ctx.fillText('DT SCK', w - 12, 24);
      }, false),

      // Authentic Center Brushless Hub Sticker for 40x40x10 mm 12V Rear Exhaust Fan
      fanLabel: makeCanvasTex(gl, 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#11161f'; ctx.fillRect(0, 0, w, h);
        ctx.beginPath(); ctx.arc(w / 2, h / 2, 118, 0, Math.PI * 2);
        ctx.fillStyle = '#18202c'; ctx.fill();
        ctx.lineWidth = 6; ctx.strokeStyle = '#38bdf8'; ctx.stroke();
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('BRUSHLESS', w / 2, 86);
        ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 34px monospace';
        ctx.fillText('4010-12V', w / 2, 134);
        ctx.fillStyle = '#cbd5e1'; ctx.font = 'bold 22px monospace';
        ctx.fillText('0.12A · 6500RPM', w / 2, 174);
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 18px monospace';
        ctx.fillText('DC FAN · CE', w / 2, 206);
      }, false),

      // Brushed 3.0 mm AMg2 Marine Aluminum Off-Road Skid-Plate Texture (with drainage slots & subtle scuffs!)
      skidPlate: makeCanvasTex(gl, 512, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#c6ced8'); g.addColorStop(0.5, '#aeb8c5'); g.addColorStop(1, '#98a3b2');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // Brushed longitudinal metallic lines
        for (let x = 0; x < w; x += 2) {
          ctx.fillStyle = x % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(20,30,45,0.06)';
          ctx.fillRect(x, 0, 1, h);
        }
        // Milled oblong mud/water drainage slots
        ctx.fillStyle = '#1e2430';
        for (let i = 0; i < 4; i++) {
          const sx = 66 + i * 108;
          ctx.fillRect(sx, 78, 56, 18);
          ctx.fillRect(sx, 152, 56, 18);
        }
        // Subtle machined border bevel & off-road pebble scuffs
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.strokeStyle = 'rgba(40,48,58,0.22)'; ctx.lineWidth = 2;
        for (let i = 0; i < 18; i++) {
          const x = (i * 79) % w, y = (i * 53) % h;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 22, y + 6); ctx.stroke();
        }
      }, false),

      w3230: gl.createTexture(),
      oled: gl.createTexture(),
      voltLed: gl.createTexture(),
      dynoScreen: gl.createTexture()
    };

    // Real RED 7-segment style digital thermometer ("4.0°C") matching the user's actual photo!
    const ledCanvas = document.createElement('canvas');
    ledCanvas.width = 256; ledCanvas.height = 128;
    const ledCtx = ledCanvas.getContext('2d');
    let lastLedStr = '';

    function updateThermometerTex(tempC) {
      const s = tempC.toFixed(1);
      if (s === lastLedStr) return;
      lastLedStr = s;
      ledCtx.fillStyle = '#090a0f'; ledCtx.fillRect(0, 0, 256, 128);
      ledCtx.strokeStyle = '#334155'; ledCtx.lineWidth = 5; ledCtx.strokeRect(3, 3, 250, 122);
      // Glowing crimson-red LED digits just like the "4.0°C" display in the real photo!
      ledCtx.shadowColor = tempC > 8.5 ? '#ff2a2a' : '#ff3b30';
      ledCtx.shadowBlur = 12;
      ledCtx.fillStyle = tempC > 8.5 ? '#ff5555' : '#ff3b30';
      ledCtx.font = 'bold 64px monospace'; ledCtx.textAlign = 'center';
      ledCtx.fillText(s, 108, 84);
      ledCtx.shadowBlur = 0;
      ledCtx.fillStyle = '#fca5a5';
      ledCtx.font = 'bold 28px sans-serif';
      ledCtx.fillText('°C', 208, 70);
      ledCtx.fillStyle = '#64748b';
      ledCtx.font = 'bold 14px monospace';
      ledCtx.fillText('PCM 2-8°C', 128, 114);
      gl.bindTexture(gl.TEXTURE_2D, textures.w3230);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ledCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // Live 3D Dyno Monitor Tower Screen Texture (shows real-time Torque, Power, RPM & Efficiency in 3D!)
    const dynoCanvas = document.createElement('canvas');
    dynoCanvas.width = 512; dynoCanvas.height = 320;
    const dynoCtx = dynoCanvas.getContext('2d');
    let lastDynoStr = '';
    function updateDynoScreenTex(dyno, loadPct) {
      if (!dyno) return;
      const key = `${dyno.locked?1:0}_${dyno.torqueNm.toFixed(1)}_${dyno.mechPowerW.toFixed(0)}_${Math.round(dyno.wheelRpm)}_${Math.round(loadPct)}`;
      if (key === lastDynoStr) return;
      lastDynoStr = key;
      dynoCtx.fillStyle = '#070b14'; dynoCtx.fillRect(0, 0, 512, 320);
      dynoCtx.strokeStyle = dyno.locked ? '#38bdf8' : '#f59e0b'; dynoCtx.lineWidth = 6;
      dynoCtx.strokeRect(5, 5, 502, 310);
      dynoCtx.fillStyle = dyno.locked ? '#38bdf8' : '#f59e0b';
      dynoCtx.font = 'bold 26px monospace'; dynoCtx.textAlign = 'left';
      dynoCtx.fillText(dyno.locked ? 'DYNO 6x6 • LOCKED' : 'DYNO 6x6 • DRIVE ON', 24, 46);
      dynoCtx.fillStyle = '#94a3b8'; dynoCtx.font = 'bold 20px monospace';
      dynoCtx.fillText(`LOAD: ${Math.round(loadPct)}%`, 360, 46);

      dynoCtx.fillStyle = '#f59e0b'; dynoCtx.font = 'bold 56px monospace';
      dynoCtx.fillText(`${dyno.torqueNm.toFixed(1)} Nm`, 24, 126);
      dynoCtx.fillStyle = '#38bdf8'; dynoCtx.font = 'bold 56px monospace';
      dynoCtx.fillText(`${dyno.mechPowerW.toFixed(0)} W`, 290, 126);

      dynoCtx.fillStyle = '#e2e8f0'; dynoCtx.font = 'bold 34px monospace';
      dynoCtx.fillText(`${Math.round(dyno.wheelRpm)} RPM`, 24, 192);
      dynoCtx.fillStyle = '#22c55e';
      dynoCtx.fillText(`EFF ${dyno.effPct.toFixed(0)}%`, 290, 192);

      dynoCtx.fillStyle = '#94a3b8'; dynoCtx.font = 'bold 22px monospace';
      dynoCtx.fillText(`PEAK: ${dyno.peakTorqueNm.toFixed(1)} Nm | ${dyno.peakPowerW.toFixed(0)} W`, 24, 248);

      // Load bar
      dynoCtx.fillStyle = '#1e293b'; dynoCtx.fillRect(24, 272, 464, 24);
      dynoCtx.fillStyle = '#ef4444'; dynoCtx.fillRect(24, 272, 4.64 * Math.min(100, loadPct), 24);

      gl.bindTexture(gl.TEXTURE_2D, textures.dynoScreen);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dynoCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // Live 0.96" Dual-Color SSD1306 OLED Status Screen (Yellow top band + Cyan bottom band!)
    const oledCanvas = document.createElement('canvas');
    oledCanvas.width = 256; oledCanvas.height = 128;
    const oledCtx = oledCanvas.getContext('2d');
    let lastOledStr = '';
    function updateOledTex(sim, powerOff) {
      if (!sim) return;
      const sn = sim.sensors ? sim.sensors.sonar : null;
      const cCm = sn ? sn[1].cm : 120;
      const lidOk = !sim.sensors || sim.sensors.reedMc38.closed;
      const key = powerOff ? 'OFF' : `${Math.round(sim.soc)}_${sim.voltage.toFixed(1)}_${sim.current.toFixed(1)}_${Math.round(cCm/5)}_${lidOk?1:0}`;
      if (key === lastOledStr) return;
      lastOledStr = key;
      oledCtx.fillStyle = '#03060c'; oledCtx.fillRect(0, 0, 256, 128);
      if (!powerOff) {
        // Top yellow OLED pixel band (classic SSD1306 yellow/blue dual-zone OLED!)
        oledCtx.fillStyle = '#fde047';
        oledCtx.font = 'bold 22px monospace'; oledCtx.textAlign = 'left';
        oledCtx.fillText(`ROS2 OK`, 10, 26);
        oledCtx.textAlign = 'right';
        oledCtx.fillText(`${Math.round(sim.soc)}%`, 246, 26);
        oledCtx.fillStyle = '#1e293b'; oledCtx.fillRect(0, 34, 256, 3);
        // Bottom glowing cyan OLED pixel band
        oledCtx.fillStyle = '#38bdf8'; oledCtx.textAlign = 'left';
        oledCtx.font = 'bold 26px monospace';
        oledCtx.fillText(`${sim.voltage.toFixed(1)}V ${sim.current.toFixed(1)}A`, 10, 72);
        oledCtx.font = 'bold 20px monospace';
        oledCtx.fillText(`SON:${cCm}cm`, 10, 110);
        oledCtx.textAlign = 'right';
        oledCtx.fillStyle = lidOk ? '#38bdf8' : '#ef4444';
        oledCtx.fillText(lidOk ? 'LID:OK' : 'LID:OPN', 246, 110);
      }

      gl.bindTexture(gl.TEXTURE_2D, textures.oled);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, oledCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // Live 0.28" 3-Digit Red LED Mini-Voltmeter inside Power Bay ("13.2V")
    const vLedCanvas = document.createElement('canvas');
    vLedCanvas.width = 192; vLedCanvas.height = 96;
    const vLedCtx = vLedCanvas.getContext('2d');
    let lastVLedStr = '';
    function updateVoltLedTex(voltage, fuseBlown, powerOff, estop, charging) {
      const s = powerOff ? 'OFF' : (estop ? 'STP' : (fuseBlown ? 'ERR' : (charging ? 'C' + voltage.toFixed(1) : voltage.toFixed(1))));
      if (s === lastVLedStr) return;
      lastVLedStr = s;
      vLedCtx.fillStyle = '#07080c'; vLedCtx.fillRect(0, 0, 192, 96);
      vLedCtx.strokeStyle = '#334155'; vLedCtx.lineWidth = 4; vLedCtx.strokeRect(3, 3, 186, 90);
      if (!powerOff) {
        vLedCtx.shadowColor = charging ? '#22c55e' : '#ff2222'; vLedCtx.shadowBlur = 14;
        vLedCtx.fillStyle = charging ? '#4ade80' : '#ff3b30';
        vLedCtx.font = 'bold 54px monospace'; vLedCtx.textAlign = 'center';
        vLedCtx.fillText(s, 96, 68);
        vLedCtx.shadowBlur = 0;
      }
      gl.bindTexture(gl.TEXTURE_2D, textures.voltLed);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vLedCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    return { meshes, textures, updateThermometerTex, updateDynoScreenTex, updateOledTex, updateVoltLedTex };
  }

  MB.Assets = { initAssets };
})(window.MedBot);
