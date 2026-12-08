// DELIVERY ROBOT v1.2 — Real-Time 2D Occupancy Grid SLAM + A* Costmap Path Planner
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  const GRID_W = 64;
  const GRID_H = 48;
  const X_MIN = -2.60, X_MAX = 3.60;
  const Y_MIN = -2.30, Y_MAX = 2.30;
  const CELL_X = (X_MAX - X_MIN) / GRID_W;
  const CELL_Y = (Y_MAX - Y_MIN) / GRID_H;

  // Log-odds grid: 0 = unknown, <0 = free, >0 = occupied
  const grid = new Float32Array(GRID_W * GRID_H);
  let activePath = []; // Array of { x, y } world waypoints

  function worldToCell(x, y) {
    const gx = Math.floor((x - X_MIN) / CELL_X);
    const gy = Math.floor((y - Y_MIN) / CELL_Y);
    return [
      gx < 0 ? 0 : (gx >= GRID_W ? GRID_W - 1 : gx),
      gy < 0 ? 0 : (gy >= GRID_H ? GRID_H - 1 : gy)
    ];
  }

  function cellToWorld(gx, gy) {
    return [
      X_MIN + (gx + 0.5) * CELL_X,
      Y_MIN + (gy + 0.5) * CELL_Y
    ];
  }

  function resetMap() {
    grid.fill(0);
    activePath = [];
  }

  // Real Bresenham ray-marching update from 64 RPLIDAR C1 beams!
  function updateFromLidar(hits) {
    if (!hits || !hits.length) return;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const [x0, y0] = worldToCell(h.ox, h.oy);
      const [x1, y1] = worldToCell(h.hx, h.hy);
      let cx = x0, cy = y0;
      const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      let guard = 0;
      while (guard++ < 140) {
        if (cx === x1 && cy === y1) break;
        const idx = cy * GRID_W + cx;
        grid[idx] = Math.max(-4.5, grid[idx] - 0.35); // Free space
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; cx += sx; }
        if (e2 < dx) { err += dx; cy += sy; }
      }
      if (h.hitWall) {
        const endIdx = y1 * GRID_W + x1;
        grid[endIdx] = Math.min(6.0, grid[endIdx] + 1.35); // Occupied obstacle
      }
    }
  }

  // Build inflated static + dynamic obstacle costmap for safe A* routing
  function buildCostmap(P) {
    const cost = new Uint8Array(GRID_W * GRID_H);
    const pad = 0.36; // Robot safety clearance radius (m)
    const props = P.CLINIC_PROPS;
    const people = P.people || [];

    for (let gy = 0; gy < GRID_H; gy++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const [wx, wy] = cellToWorld(gx, gy);
        const idx = gy * GRID_W + gx;
        // Room boundary margin
        if (wx < P.ARENA_BOUNDS.xMin + pad || wx > P.ARENA_BOUNDS.xMax - pad ||
            wy < P.ARENA_BOUNDS.yMin + pad || wy > P.ARENA_BOUNDS.yMax - pad) {
          cost[idx] = 255;
          continue;
        }
        // Obstacles: Alpine Pine Trees on 'field' vs Clinic Props indoors
        let blocked = false;
        if (P.cfg.obsType === 'field') {
          const trees = P.FIELD_TREES || [];
          for (let i = 0; i < trees.length; i++) {
            const tr = trees[i];
            if (Math.hypot(wx - tr.x, wy - tr.y) < 0.50) { blocked = true; break; }
          }
          if (!blocked && P.fieldHeightAt && P.getStreamWaterZ && P.fieldHeightAt(wx, wy) < P.getStreamWaterZ()) {
            cost[idx] = 16; // Stream crossing passable for 6x6, slight cost preference for shallow ford
          }
        } else {
          for (let i = 0; i < props.length; i++) {
            const pr = props[i];
            if (P.cfg.obsType !== 'clinic' && pr.tag !== 'beacon') continue;
            if (wx >= pr.x0 - pad && wx <= pr.x1 + pad && wy >= pr.y0 - pad && wy <= pr.y1 + pad) {
              blocked = true; break;
            }
          }
        }
        if (blocked) { cost[idx] = 255; continue; }

        // Dynamic people (keep safe 0.45m social HRI bubble around nurse/patient!)
        for (let i = 0; i < people.length; i++) {
          const pe = people[i];
          if (!pe.active) continue;
          const d = Math.hypot(wx - pe.x, wy - pe.y);
          if (d < 0.42) { cost[idx] = pe.role === 'nurse' ? 40 : 220; }
        }

        // Tall un-climbable walls / extreme obstacles (>185 mm)
        if (P.cfg.obsH > 0.185) {
          const blocks = P.getObstacleBlocks();
          for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            if (b.h > 0.185 && wx >= b.x0 - 0.30 && wx <= b.x1 + 0.30 && wy >= b.y0 - 0.30 && wy <= b.y1 + 0.30) {
              cost[idx] = 255; break;
            }
          }
        }
      }
    }
    return cost;
  }

  // Real 8-connected A* Path Planner returning world waypoints
  function planPath(sx, sy, tx, ty, P) {
    const cost = buildCostmap(P);
    const [sgx, sgy] = worldToCell(sx, sy);
    let [tgx, tgy] = worldToCell(tx, ty);

    // If target cell is slightly inside inflated margin, snap to nearest free cell
    if (cost[tgy * GRID_W + tgx] >= 250) {
      let bestD = 1e9, bx = tgx, by = tgy;
      for (let r = 1; r <= 6; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = tgx + dx, ny = tgy + dy;
            if (nx < 1 || nx >= GRID_W - 1 || ny < 1 || ny >= GRID_H - 1) continue;
            if (cost[ny * GRID_W + nx] < 200) {
              const d = dx * dx + dy * dy;
              if (d < bestD) { bestD = d; bx = nx; by = ny; }
            }
          }
        }
        if (bestD < 1e9) break;
      }
      tgx = bx; tgy = by;
    }

    const total = GRID_W * GRID_H;
    const gScore = new Float32Array(total).fill(1e9);
    const fScore = new Float32Array(total).fill(1e9);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const open = [];

    const startIdx = sgy * GRID_W + sgx;
    const goalIdx = tgy * GRID_W + tgx;
    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(tgx - sgx, tgy - sgy);
    open.push(startIdx);

    const dirs = [
      [1,0,1.0],[-1,0,1.0],[0,1,1.0],[0,-1,1.0],
      [1,1,1.414],[1,-1,1.414],[-1,1,1.414],[-1,-1,1.414]
    ];

    let found = false;
    while (open.length > 0) {
      let bestI = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[bestI]]) bestI = i;
      }
      const cur = open.splice(bestI, 1)[0];
      if (cur === goalIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;

      const cx = cur % GRID_W, cy = (cur - cx) / GRID_W;
      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0], ny = cy + dirs[d][1];
        if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
        const nIdx = ny * GRID_W + nx;
        if (closed[nIdx]) continue;
        const cVal = cost[nIdx];
        if (cVal >= 250 && nIdx !== goalIdx) continue;
        const stepPenalty = 1.0 + (cVal / 45.0);
        const tentG = gScore[cur] + dirs[d][2] * stepPenalty;
        if (tentG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentG;
          fScore[nIdx] = tentG + Math.hypot(tgx - nx, tgy - ny);
          open.push(nIdx);
        }
      }
    }

    if (!found) {
      activePath = [{ x: tx, y: ty }];
      return activePath;
    }

    const raw = [];
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx) {
      const cx = cur % GRID_W, cy = (cur - cx) / GRID_W;
      const [wx, wy] = cellToWorld(cx, cy);
      raw.push({ x: wx, y: wy });
      cur = cameFrom[cur];
    }
    raw.reverse();

    // Downsample / smooth waypoints every ~22 cm so Nav2 steering is silky smooth
    const smooth = [];
    for (let i = 0; i < raw.length; i++) {
      if (i === raw.length - 1 || smooth.length === 0) {
        smooth.push(raw[i]);
      } else {
        const prev = smooth[smooth.length - 1];
        if (Math.hypot(raw[i].x - prev.x, raw[i].y - prev.y) >= 0.24) smooth.push(raw[i]);
      }
    }
    if (smooth.length > 0) smooth[smooth.length - 1] = { x: tx, y: ty };
    activePath = smooth;
    return activePath;
  }

  function clearPath() {
    activePath = [];
  }

  function renderSlamCanvas(ctx, w, h, sim, hits) {
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, w, h);
    const cw = w / GRID_W, ch = h / GRID_H;
    // Flip Y so +Y is UP and +X is RIGHT on top-down SLAM map
    for (let gy = 0; gy < GRID_H; gy++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const v = grid[gy * GRID_W + gx];
        if (Math.abs(v) < 0.08) continue;
        if (v > 0) {
          const a = Math.min(1, v / 3.0);
          ctx.fillStyle = `rgba(239,68,68,${(0.45 + a * 0.55).toFixed(2)})`;
        } else {
          const a = Math.min(0.45, -v / 6.0);
          ctx.fillStyle = `rgba(56,189,248,${a.toFixed(2)})`;
        }
        ctx.fillRect(gx * cw, h - (gy + 1) * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
    // Draw active A* path in emerald green
    if (activePath.length > 0) {
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const [rx0, ry0] = worldToCell(sim.x, sim.y);
      ctx.moveTo((rx0 + 0.5) * cw, h - (ry0 + 0.5) * ch);
      for (let i = 0; i < activePath.length; i++) {
        const [px, py] = worldToCell(activePath[i].x, activePath[i].y);
        ctx.lineTo((px + 0.5) * cw, h - (py + 0.5) * ch);
      }
      ctx.stroke();
    }
    // Draw robot arrow
    const rx = ((sim.x - X_MIN) / (X_MAX - X_MIN)) * w;
    const ry = h - ((sim.y - Y_MIN) / (Y_MAX - Y_MIN)) * h;
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(-sim.yaw);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.moveTo(6, 0); ctx.lineTo(-4, -3.5); ctx.lineTo(-4, 3.5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  MB.Slam = {
    GRID_W, GRID_H,
    get activePath() { return activePath; },
    resetMap, updateFromLidar, planPath, clearPath, renderSlamCanvas
  };
})(window.MedBot);
