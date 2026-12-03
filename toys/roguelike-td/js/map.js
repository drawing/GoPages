// 地图生成：自由地形（草地/山脉/矿脉）+ 多出怪门 + 天然隘口
// 没有固定路径：敌人按代价场（Dijkstra）自行寻路，塔/墙可挡路塑造路线

const MapGen = {
  generate(cols, rows) {
    const grid = []; // 0=草地(可建塔/墙) 1=山(不可通行) 2=矿脉(只可建金矿)
    for (let y = 0; y < rows; y++) grid.push(new Array(cols).fill(0));

    const base = { x: cols - 3, y: Math.floor(rows / 2) };
    const portals = [
      { x: 0, y: Math.floor(rows / 2), name: '西门' },
      { x: Math.floor(cols / 2) - 1, y: 0, name: '北门' },
      { x: Math.floor(cols / 2) - 1, y: rows - 1, name: '南门' },
    ];

    // 1) 两条纵向山脉，留缺口形成天然隘口（必经之地）
    const gapRows = [];
    const candidates = [];
    for (let y = 1; y <= rows - 2; y++) candidates.push(y);
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    gapRows.push(candidates[0]);
    for (const y of candidates.slice(1)) {
      if (Math.abs(y - gapRows[0]) >= 3) { gapRows.push(y); break; }
    }
    if (gapRows.length < 2) gapRows.push(gapRows[0] >= rows / 2 ? 1 : rows - 2);

    const ridge = (x, y0, y1, gaps) => {
      for (let y = y0; y <= y1; y++) grid[y][x] = 1;
      for (const gy of gaps) if (gy >= y0 && gy <= y1) grid[gy][x] = 0;
    };
    ridge(3, 0, rows - 1, gapRows);
    ridge(7, 1, rows - 2, [1 + Math.floor(Math.random() * (rows - 2))]);

    // 2) 随机山岩簇，增加地形变化
    for (let i = 0; i < 3; i++) {
      const cx = 1 + Math.floor(Math.random() * (cols - 2));
      const cy = 1 + Math.floor(Math.random() * (rows - 2));
      const cells = [[cx, cy], [cx + 1, cy], [cx, cy + 1]];
      for (const [x, y] of cells) {
        if (x >= 0 && x < cols && y >= 0 && y < rows && Math.random() < 0.7) grid[y][x] = 1;
      }
    }

    // 3) 清空基地周围 3x3 与出怪门及其四邻
    const clear = (x, y) => {
      if (x >= 0 && x < cols && y >= 0 && y < rows) grid[y][x] = 0;
    };
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) clear(base.x + dx, base.y + dy);
    for (const p of portals) {
      clear(p.x, p.y);
      clear(p.x + 1, p.y); clear(p.x - 1, p.y); clear(p.x, p.y + 1); clear(p.x, p.y - 1);
    }

    // 4) 连通性兜底：从基地 BFS，任何不可达的门沿 L 形挖通
    const reach = this.bfs(grid, base);
    for (const p of portals) {
      if (reach[p.y][p.x]) continue;
      for (let x = Math.min(p.x, base.x); x <= Math.max(p.x, base.x); x++) clear(x, p.y);
      for (let y = Math.min(p.y, base.y); y <= Math.max(p.y, base.y); y++) clear(base.x, y);
    }

    // 5) 矿脉：越靠近出怪侧越富（富矿 x1.6），安全区矿少且贫
    const ores = {};
    const reserved = new Set([`${base.x},${base.y}`]);
    for (const p of portals) reserved.add(`${p.x},${p.y}`);
    const zones = [
      { x0: 0, x1: 2, rich: true, n: 3 },
      { x0: 4, x1: 6, rich: false, n: 3 },
      { x0: 8, x1: cols - 1, rich: false, n: 2 },
    ];
    const leftover = [];
    for (const z of zones) {
      const cand = [];
      for (let y = 0; y < rows; y++) {
        for (let x = z.x0; x <= z.x1; x++) {
          if (grid[y][x] !== 0) continue;
          if (reserved.has(`${x},${y}`)) continue;
          if (Math.abs(x - base.x) <= 1 && Math.abs(y - base.y) <= 1) continue;
          cand.push({ x, y });
        }
      }
      for (let i = cand.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cand[i], cand[j]] = [cand[j], cand[i]];
      }
      for (const c of cand.slice(0, z.n)) {
        grid[c.y][c.x] = 2;
        ores[`${c.x},${c.y}`] = z.rich ? 1.6 : 1;
      }
      leftover.push(...cand.slice(z.n));
    }
    // 区域空格不足时从其余候选补齐到 8 个
    let total = Object.keys(ores).length;
    for (const c of leftover) {
      if (total >= 8) break;
      if (grid[c.y][c.x] !== 0) continue;
      grid[c.y][c.x] = 2;
      ores[`${c.x},${c.y}`] = 1;
      total++;
    }

    return { grid, cols, rows, base, portals, ores };
  },

  // 纯地形 BFS 可达性（山为墙），用于生成期连通性校验
  bfs(grid, from) {
    const rows = grid.length, cols = grid[0].length;
    const seen = Array.from({ length: rows }, () => new Array(cols).fill(false));
    const q = [from];
    seen[from.y][from.x] = true;
    while (q.length) {
      const { x, y } = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        if (seen[ny][nx] || grid[ny][nx] === 1) continue;
        seen[ny][nx] = true;
        q.push({ x: nx, y: ny });
      }
    }
    return seen;
  },

  // 代价场：从 sources 反向 Dijkstra。空格代价 1，建筑格按 entryCost 计
  // （拆墙比绕路便宜时敌人会拆墙；entryCost=Infinity 表示完全不可入，供工程兵场用）
  computeField(grid, sources, entryCost) {
    const rows = grid.length, cols = grid[0].length;
    const dist = Array.from({ length: rows }, () => new Array(cols).fill(Infinity));
    const pq = [];
    for (const s of sources) {
      dist[s.y][s.x] = 0;
      pq.push({ x: s.x, y: s.y, d: 0 });
    }
    while (pq.length) {
      let bi = 0;
      for (let i = 1; i < pq.length; i++) if (pq[i].d < pq[bi].d) bi = i;
      const cur = pq.splice(bi, 1)[0];
      if (cur.d > dist[cur.y][cur.x]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        if (grid[ny][nx] === 1) continue;
        const ec = entryCost ? entryCost[`${nx},${ny}`] : undefined;
        const step = ec === undefined ? 1 : ec;
        if (!isFinite(step)) continue;
        const nd = cur.d + step;
        if (nd < dist[ny][nx]) {
          dist[ny][nx] = nd;
          pq.push({ x: nx, y: ny, d: nd });
        }
      }
    }
    return dist;
  },
};