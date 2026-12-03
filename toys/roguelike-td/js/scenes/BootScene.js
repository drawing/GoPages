// BootScene: 程序化生成卡通手绘风格贴图（高清 2x）
class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create() {
    this.genGrassTile();
    this.genTerrain();
    this.genDecoTiles();
    this.genTowers();
    this.genBuildings();
    this.genEnemies();
    this.genProjectiles();
    this.genUI();
    this.scene.start('Game');
  }

  // 统一贴图生成：按 RS 倍生成高清纹理（绘制用设计坐标，生成前放大 RS 倍）
  // 配合精灵 setScale(CFG.IS) 显示回设计尺寸，实现 Retina 级清晰度
  _gen(g, key, w, h) {
    g.scaleX = CFG.RS;
    g.scaleY = CFG.RS;
    g.generateTexture(key, w * CFG.RS, h * CFG.RS);
    g.destroy();
  }

  genGrassTile() {
    const T = CFG.TILE;
    const g = this.make.graphics({ add: false });
    g.fillStyle(PALETTE.grass1, 1);
    g.fillRect(0, 0, T, T);
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * T, y = Math.random() * T;
      g.fillStyle(Math.random() < 0.5 ? PALETTE.grass2 : 0xa3d97a, 0.7);
      g.fillCircle(x, y, 1 + Math.random() * 2);
    }
    for (let i = 0; i < 5; i++) {
      const x = Math.random() * T, y = Math.random() * T;
      g.lineStyle(1.5, 0x4a7a2a, 0.8);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 3, y - 4 - Math.random() * 3);
      g.strokePath();
    }
    this._gen(g, 'tile_grass', T, T);
  }

  // 矿脉格（普通/富矿）与山体
  genTerrain() {
    const T = CFG.TILE;
    const oreTile = (key, nuggets, big) => {
      const g = this.make.graphics({ add: false });
      g.fillStyle(PALETTE.grass1, 1);
      g.fillRect(0, 0, T, T);
      for (let i = 0; i < 10; i++) {
        g.fillStyle(PALETTE.grass2, 0.6);
        g.fillCircle(Math.random() * T, Math.random() * T, 1 + Math.random() * 2);
      }
      // 岩盘
      g.fillStyle(0x9a9088, 0.9);
      g.fillEllipse(T/2, T/2 + 6, T * 0.72, T * 0.5);
      g.lineStyle(2, PALETTE.ink, 0.7);
      g.strokeEllipse(T/2, T/2 + 6, T * 0.72, T * 0.5);
      // 金块
      for (let i = 0; i < nuggets; i++) {
        const a = (i / nuggets) * Math.PI * 2 + 0.5;
        const r = big ? 13 : 10;
        const x = T/2 + Math.cos(a) * r, y = T/2 + 4 + Math.sin(a) * r * 0.6;
        const s = big ? 5.5 : 4;
        g.fillStyle(PALETTE.gold, 1);
        g.fillRoundedRect(x - s/2, y - s/2, s, s, 1.5);
        g.lineStyle(1.5, 0x7a5a10, 0.9);
        g.strokeRoundedRect(x - s/2, y - s/2, s, s, 1.5);
        g.fillStyle(0xffe89a, 0.9);
        g.fillCircle(x - s * 0.2, y - s * 0.2, s * 0.22);
      }
      if (big) {
        g.fillStyle(0xffffff, 0.9);
        g.fillCircle(T/2 + 14, T/2 - 10, 2);
        g.fillCircle(T/2 - 16, T/2 + 12, 1.5);
      }
      this._gen(g, key, T, T);
    };
    oreTile('tile_ore', 3, false);
    oreTile('tile_ore_rich', 5, true);

    // 山体：高贴图，底部对齐格子底边，配合 y 排序产生遮挡立体感
    const H = Math.round(T * 1.45);
    const g = this.make.graphics({ add: false });
    // 右侧副峰
    g.fillStyle(0x9a9088, 1);
    g.fillTriangle(T * 0.42, H, T * 0.74, H * 0.32, T * 1.0, H);
    g.lineStyle(2.5, PALETTE.ink, 0.9);
    g.strokeTriangle(T * 0.42, H, T * 0.74, H * 0.32, T * 1.0, H);
    // 主峰
    g.fillStyle(0x8a8078, 1);
    g.fillTriangle(T * 0.02, H, T * 0.44, H * 0.05, T * 0.88, H);
    g.lineStyle(3, PALETTE.ink, 0.95);
    g.strokeTriangle(T * 0.02, H, T * 0.44, H * 0.05, T * 0.88, H);
    // 雪顶
    g.fillStyle(0xf5f2ea, 1);
    g.fillTriangle(T * 0.30, H * 0.30, T * 0.44, H * 0.05, T * 0.58, H * 0.30);
    g.fillTriangle(T * 0.30, H * 0.30, T * 0.37, H * 0.38, T * 0.44, H * 0.30);
    g.fillTriangle(T * 0.44, H * 0.30, T * 0.51, H * 0.40, T * 0.58, H * 0.30);
    // 岩面高光与裂纹
    g.fillStyle(0xb8aea2, 0.7);
    g.fillTriangle(T * 0.30, H * 0.55, T * 0.40, H * 0.35, T * 0.42, H * 0.75);
    g.lineStyle(1.5, 0x5a524a, 0.8);
    g.beginPath();
    g.moveTo(T * 0.50, H * 0.45);
    g.lineTo(T * 0.56, H * 0.62);
    g.lineTo(T * 0.52, H * 0.80);
    g.strokePath();
    // 山脚草坡
    g.fillStyle(PALETTE.grass2, 0.9);
    g.fillEllipse(T * 0.5, H - 3, T * 0.9, 12);
    this._gen(g, 'mountain', T, H);
  }

  // 小装饰：花/碎石（透明底小贴图，铺在草地上，不挡路不挡建造）
  genDecoTiles() {
    const g = this.make.graphics({ add: false });
    const colors = [0xff8ab5, 0xffd94a, 0xc9a0ff, 0xff9a6b];
    const c = colors[Math.floor(Math.random() * colors.length)];
    g.fillStyle(c, 1);
    for (let a = 0; a < 5; a++) {
      const ang = (a / 5) * Math.PI * 2;
      g.fillCircle(9 + Math.cos(ang) * 3.5, 9 + Math.sin(ang) * 3.5, 2.8);
    }
    g.fillStyle(0xfff2b0, 1);
    g.fillCircle(9, 9, 2.2);
    this._gen(g, 'deco_flower', 18, 18);

    const g2 = this.make.graphics({ add: false });
    g2.fillStyle(0x9a9088, 1);
    g2.fillEllipse(7, 8, 11, 8);
    g2.lineStyle(1.5, PALETTE.ink, 0.7);
    g2.strokeEllipse(7, 8, 11, 8);
    g2.fillStyle(0xc9beb0, 0.8);
    g2.fillCircle(5, 6, 2);
    this._gen(g2, 'deco_pebble', 14, 12);
  }

  genTowers() {
    for (const key of TOWER_KEYS) {
      const t = TOWER_TYPES[key];
      for (let star = 1; star <= 4; star++) {
        this._genTowerSprite(key, t, star);
      }
    }
  }

  _genTowerSprite(key, t, star) {
    const S = 66;
    const g = this.make.graphics({ add: false });
    // 底座
    g.fillStyle(0x6b4a2a, 1);
    g.fillRoundedRect(S/2 - 21, S - 18, 42, 12, 4);
    g.lineStyle(3, PALETTE.ink, 0.9);
    g.strokeRoundedRect(S/2 - 21, S - 18, 42, 12, 4);

    // 塔身（随星级变高变华丽）
    const bodyH = 24 + star * 4;
    const bodyW = 27 + star;
    g.fillStyle(t.color, 1);
    g.fillRoundedRect(S/2 - bodyW/2, S - 18 - bodyH, bodyW, bodyH, 6);
    g.lineStyle(3, PALETTE.ink, 0.9);
    g.strokeRoundedRect(S/2 - bodyW/2, S - 18 - bodyH, bodyW, bodyH, 6);

    // 高光
    g.fillStyle(0xffffff, 0.25);
    g.fillRoundedRect(S/2 - bodyW/2 + 4, S - 18 - bodyH + 4, 6, bodyH - 8, 3);

    // 顶部装饰随类型不同
    const topY = S - 18 - bodyH;
    if (key === 'arrow') {
      g.fillStyle(t.accent, 1);
      g.fillTriangle(S/2 - bodyW/2 - 3, topY, S/2 + bodyW/2 + 3, topY, S/2, topY - 15 - star);
      g.lineStyle(3, PALETTE.ink, 0.9);
      g.strokeTriangle(S/2 - bodyW/2 - 3, topY, S/2 + bodyW/2 + 3, topY, S/2, topY - 15 - star);
    } else if (key === 'cannon') {
      g.fillStyle(t.accent, 1);
      g.fillCircle(S/2, topY - 3, 12 + star);
      g.lineStyle(3, PALETTE.ink, 0.9);
      g.strokeCircle(S/2, topY - 3, 12 + star);
      g.fillStyle(0x2b1e14, 1);
      g.fillCircle(S/2, topY - 3, 6);
    } else if (key === 'frost') {
      g.fillStyle(0xffffff, 0.9);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.fillTriangle(S/2, topY - 6,
          S/2 + Math.cos(a) * (9 + star), topY - 6 + Math.sin(a) * (9 + star),
          S/2 + Math.cos(a + 0.3) * (4 + star), topY - 6 + Math.sin(a + 0.3) * (4 + star));
      }
      g.fillStyle(t.accent, 1);
      g.fillCircle(S/2, topY - 6, 4 + star * 0.5);
    } else if (key === 'zap') {
      g.fillStyle(0xfff2b0, 1);
      g.fillCircle(S/2, topY - 6, 10 + star);
      g.lineStyle(3, PALETTE.ink, 0.9);
      g.strokeCircle(S/2, topY - 6, 10 + star);
      g.fillStyle(t.accent, 1);
      g.beginPath();
      g.moveTo(S/2 - 4, topY - 12);
      g.lineTo(S/2 + 3, topY - 6);
      g.lineTo(S/2 - 1, topY - 4);
      g.lineTo(S/2 + 4, topY);
      g.lineTo(S/2 - 3, topY - 1);
      g.closePath();
      g.fillPath();
    } else if (key === 'venom') {
      g.fillStyle(t.accent, 1);
      g.fillCircle(S/2, topY - 4, 10 + star);
      g.lineStyle(3, PALETTE.ink, 0.9);
      g.strokeCircle(S/2, topY - 4, 10 + star);
      g.fillStyle(0xc9ff8a, 0.9);
      g.fillCircle(S/2 - 3, topY - 7, 4);
      g.fillStyle(0xc9ff8a, 0.7);
      g.fillCircle(S/2 + 6, topY - 12 - star, 3);
    } else if (key === 'buff') {
      g.fillStyle(0x6b4a2a, 1);
      g.fillRect(S/2 - 1, topY - 21 - star * 3, 3, 21 + star * 3);
      g.fillStyle(t.color, 1);
      g.fillTriangle(S/2 + 2, topY - 21 - star * 3, S/2 + 21 + star, topY - 15 - star * 3, S/2 + 2, topY - 9 - star * 3);
      g.lineStyle(2, PALETTE.ink, 0.9);
      g.strokeTriangle(S/2 + 2, topY - 21 - star * 3, S/2 + 21 + star, topY - 15 - star * 3, S/2 + 2, topY - 9 - star * 3);
    }

    // 星级标记（底部小星星）
    for (let i = 0; i < star; i++) {
      const sx = S/2 - (star - 1) * 7 + i * 14;
      const sy = S - 6;
      g.fillStyle(PALETTE.gold, 1);
      g.fillCircle(sx, sy, 3.5);
      g.lineStyle(1.5, PALETTE.ink, 0.8);
      g.strokeCircle(sx, sy, 3.5);
    }

    this._gen(g, `tower_${key}_${star}`, S, S);
  }

  // 金矿（3 级）与石墙
  genBuildings() {
    const S = 66;
    for (let lvl = 1; lvl <= 3; lvl++) {
      const g = this.make.graphics({ add: false });
      // 土台
      g.fillStyle(0x8a6a4a, 1);
      g.fillRoundedRect(S/2 - 24, S - 16, 48, 12, 4);
      g.lineStyle(3, PALETTE.ink, 0.9);
      g.strokeRoundedRect(S/2 - 24, S - 16, 48, 12, 4);
      // 井架（A 形木架，随等级变高）
      const topY = S - 16 - (26 + lvl * 6);
      g.lineStyle(5, 0x6b4a2a, 1);
      g.beginPath();
      g.moveTo(S/2 - 16, S - 16);
      g.lineTo(S/2, topY);
      g.lineTo(S/2 + 16, S - 16);
      g.strokePath();
      g.lineStyle(3, 0x6b4a2a, 1);
      g.lineBetween(S/2 - 10, S - 30, S/2 + 10, S - 30);
      // 滑轮
      g.fillStyle(0x4a3a2a, 1);
      g.fillCircle(S/2, topY + 3, 5);
      g.lineStyle(2, PALETTE.ink, 0.9);
      g.strokeCircle(S/2, topY + 3, 5);
      g.lineStyle(1.5, 0x2b1e14, 0.8);
      g.lineBetween(S/2, topY + 8, S/2, S - 24);
      // 矿车与金块
      g.fillStyle(0x5a4a3a, 1);
      g.fillRoundedRect(S/2 - 12, S - 26, 24, 12, 3);
      g.lineStyle(2, PALETTE.ink, 0.9);
      g.strokeRoundedRect(S/2 - 12, S - 26, 24, 12, 3);
      for (let i = 0; i < lvl + 1; i++) {
        g.fillStyle(PALETTE.gold, 1);
        g.fillCircle(S/2 - 7 + i * 6, S - 27, 3.5);
        g.lineStyle(1, 0x7a5a10, 0.9);
        g.strokeCircle(S/2 - 7 + i * 6, S - 27, 3.5);
      }
      // 等级旗
      if (lvl >= 2) {
        g.fillStyle(0x6b4a2a, 1);
        g.fillRect(S/2 + 18, topY - 4, 2, 18);
        g.fillStyle(lvl === 3 ? PALETTE.gold : 0xe85d75, 1);
        g.fillTriangle(S/2 + 20, topY - 4, S/2 + 32, topY, S/2 + 20, topY + 4);
      }
      // 等级星
      for (let i = 0; i < lvl; i++) {
        const sx = S/2 - (lvl - 1) * 7 + i * 14;
        g.fillStyle(PALETTE.gold, 1);
        g.fillCircle(sx, S - 5, 3.5);
        g.lineStyle(1.5, PALETTE.ink, 0.8);
        g.strokeCircle(sx, S - 5, 3.5);
      }
      this._gen(g, `tower_mine_${lvl}`, S, S);
    }

    // 石墙
    const g = this.make.graphics({ add: false });
    const W = 50, H = 36, x0 = S/2 - W/2, y0 = S - 10 - H;
    g.fillStyle(0x9a9088, 1);
    g.fillRoundedRect(x0, y0, W, H, 4);
    g.lineStyle(3, PALETTE.ink, 0.95);
    g.strokeRoundedRect(x0, y0, W, H, 4);
    // 垛口
    for (let i = 0; i < 3; i++) {
      const mx = x0 + 4 + i * 16;
      g.fillStyle(0x9a9088, 1);
      g.fillRect(mx, y0 - 8, 10, 10);
      g.lineStyle(2.5, PALETTE.ink, 0.95);
      g.strokeRect(mx, y0 - 8, 10, 10);
    }
    // 砖缝
    g.lineStyle(1.5, 0x6a625a, 0.9);
    g.lineBetween(x0 + 3, y0 + 12, x0 + W - 3, y0 + 12);
    g.lineBetween(x0 + 3, y0 + 24, x0 + W - 3, y0 + 24);
    g.lineBetween(x0 + 16, y0 + 2, x0 + 16, y0 + 12);
    g.lineBetween(x0 + 34, y0 + 12, x0 + 34, y0 + 24);
    g.lineBetween(x0 + 20, y0 + 24, x0 + 20, y0 + H - 2);
    // 高光
    g.fillStyle(0xc9beb0, 0.6);
    g.fillRoundedRect(x0 + 3, y0 + 3, 8, 6, 2);
    this._gen(g, 'tower_wall', S, S);
  }

  genEnemies() {
    for (const key of Object.keys(ENEMY_TYPES)) {
      const e = ENEMY_TYPES[key];
      const S = e.size * 2 + 12;
      const g = this.make.graphics({ add: false });
      const cx = S / 2, cy = S / 2;

      if (e.shape === 'blob') {
        g.fillStyle(e.color, 1);
        g.fillCircle(cx, cy + 2, e.size);
        g.lineStyle(2.5, PALETTE.ink, 0.9);
        g.strokeCircle(cx, cy + 2, e.size);
        g.fillStyle(0xffffff, 0.5);
        g.fillCircle(cx - e.size * 0.35, cy - e.size * 0.3, e.size * 0.25);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(cx - 4, cy, 3);
        g.fillCircle(cx + 4, cy, 3);
        g.fillStyle(PALETTE.ink, 1);
        g.fillCircle(cx - 4, cy + 1, 1.5);
        g.fillCircle(cx + 4, cy + 1, 1.5);
      } else if (e.shape === 'wing') {
        g.fillStyle(e.color, 1);
        g.fillEllipse(cx, cy, e.size * 0.9, e.size * 1.2);
        g.lineStyle(2, PALETTE.ink, 0.9);
        g.strokeEllipse(cx, cy, e.size * 0.9, e.size * 1.2);
        g.fillStyle(e.accent, 1);
        g.fillTriangle(cx - 3, cy - 2, cx - e.size - 4, cy - 6, cx - e.size - 2, cy + 4);
        g.fillTriangle(cx + 3, cy - 2, cx + e.size + 4, cy - 6, cx + e.size + 2, cy + 4);
        g.lineStyle(1.5, PALETTE.ink, 0.9);
        g.strokeTriangle(cx - 3, cy - 2, cx - e.size - 4, cy - 6, cx - e.size - 2, cy + 4);
        g.strokeTriangle(cx + 3, cy - 2, cx + e.size + 4, cy - 6, cx + e.size + 2, cy + 4);
        g.fillStyle(0xffe04a, 1);
        g.fillCircle(cx - 3, cy - 2, 2);
        g.fillCircle(cx + 3, cy - 2, 2);
        g.fillStyle(PALETTE.ink, 1);
        g.fillCircle(cx - 3, cy - 2, 1);
        g.fillCircle(cx + 3, cy - 2, 1);
      } else if (e.shape === 'block') {
        g.fillStyle(e.color, 1);
        g.fillRoundedRect(cx - e.size, cy - e.size, e.size * 2, e.size * 2, 4);
        g.lineStyle(2.5, PALETTE.ink, 0.9);
        g.strokeRoundedRect(cx - e.size, cy - e.size, e.size * 2, e.size * 2, 4);
        g.lineStyle(1.5, e.accent, 0.9);
        g.lineBetween(cx - e.size + 3, cy - 4, cx - 2, cy + 2);
        g.lineBetween(cx - 2, cy + 2, cx + 6, cy - 3);
        g.fillStyle(0xff9a4a, 1);
        g.fillCircle(cx - 6, cy - 4, 3);
        g.fillCircle(cx + 6, cy - 4, 3);
        g.fillStyle(PALETTE.ink, 1);
        g.fillCircle(cx - 6, cy - 4, 1.5);
        g.fillCircle(cx + 6, cy - 4, 1.5);
      } else if (e.shape === 'horn') {
        g.fillStyle(e.color, 1);
        g.fillCircle(cx, cy + 2, e.size);
        g.lineStyle(2.5, PALETTE.ink, 0.9);
        g.strokeCircle(cx, cy + 2, e.size);
        g.fillStyle(0xfff2b0, 1);
        g.fillTriangle(cx - e.size * 0.7, cy - e.size * 0.4, cx - e.size * 0.4, cy - e.size * 1.3, cx - e.size * 0.2, cy - e.size * 0.5);
        g.fillTriangle(cx + e.size * 0.7, cy - e.size * 0.4, cx + e.size * 0.4, cy - e.size * 1.3, cx + e.size * 0.2, cy - e.size * 0.5);
        g.lineStyle(1.5, PALETTE.ink, 0.9);
        g.strokeTriangle(cx - e.size * 0.7, cy - e.size * 0.4, cx - e.size * 0.4, cy - e.size * 1.3, cx - e.size * 0.2, cy - e.size * 0.5);
        g.strokeTriangle(cx + e.size * 0.7, cy - e.size * 0.4, cx + e.size * 0.4, cy - e.size * 1.3, cx + e.size * 0.2, cy - e.size * 0.5);
        g.fillStyle(0xfff24a, 1);
        g.fillCircle(cx - 4, cy, 3);
        g.fillCircle(cx + 4, cy, 3);
        g.fillStyle(PALETTE.ink, 1);
        g.fillCircle(cx - 4, cy + 1, 1.5);
        g.fillCircle(cx + 4, cy + 1, 1.5);
        g.lineStyle(1.5, PALETTE.ink, 0.9);
        g.lineBetween(cx - 4, cy + 7, cx + 4, cy + 7);
      } else if (e.shape === 'sapper') {
        // 工程兵：戴安全帽、扛镐头的矮人
        g.fillStyle(e.color, 1);
        g.fillCircle(cx, cy + 3, e.size * 0.9);
        g.lineStyle(2.5, PALETTE.ink, 0.9);
        g.strokeCircle(cx, cy + 3, e.size * 0.9);
        // 安全帽
        g.fillStyle(0xf2d544, 1);
        g.fillEllipse(cx, cy - e.size * 0.45, e.size * 1.3, e.size * 0.7);
        g.lineStyle(2, PALETTE.ink, 0.9);
        g.strokeEllipse(cx, cy - e.size * 0.45, e.size * 1.3, e.size * 0.7);
        g.fillStyle(0xf2d544, 1);
        g.fillRect(cx - e.size * 0.75, cy - e.size * 0.45, e.size * 1.5, 4);
        // 眼
        g.fillStyle(0xffffff, 1);
        g.fillCircle(cx - 4, cy + 1, 3);
        g.fillCircle(cx + 4, cy + 1, 3);
        g.fillStyle(PALETTE.ink, 1);
        g.fillCircle(cx - 4, cy + 2, 1.5);
        g.fillCircle(cx + 4, cy + 2, 1.5);
        // 镐头
        g.lineStyle(3, 0x6b4a2a, 1);
        g.lineBetween(cx + e.size * 0.5, cy + e.size * 0.7, cx + e.size * 1.1, cy - e.size * 0.5);
        g.fillStyle(0x8a8078, 1);
        g.fillTriangle(cx + e.size * 0.8, cy - e.size * 0.7, cx + e.size * 1.4, cy - e.size * 0.3, cx + e.size * 1.05, cy - e.size * 0.15);
        g.lineStyle(1.5, PALETTE.ink, 0.9);
        g.strokeTriangle(cx + e.size * 0.8, cy - e.size * 0.7, cx + e.size * 1.4, cy - e.size * 0.3, cx + e.size * 1.05, cy - e.size * 0.15);
      } else if (e.shape === 'boss') {
        g.fillStyle(e.color, 1);
        g.beginPath();
        const pts = 8;
        for (let i = 0; i < pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const r = e.size * (i % 2 === 0 ? 1 : 0.85);
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.closePath();
        g.fillPath();
        g.lineStyle(3, PALETTE.ink, 0.95);
        g.strokePath();
        g.fillStyle(PALETTE.gold, 1);
        g.fillTriangle(cx - 12, cy - e.size + 2, cx - 6, cy - e.size - 10, cx, cy - e.size + 2);
        g.fillTriangle(cx - 2, cy - e.size + 2, cx + 4, cy - e.size - 12, cx + 10, cy - e.size + 2);
        g.fillTriangle(cx + 8, cy - e.size + 2, cx + 14, cy - e.size - 8, cx + 18, cy - e.size + 2);
        g.lineStyle(2, PALETTE.ink, 0.9);
        g.strokeTriangle(cx - 12, cy - e.size + 2, cx - 6, cy - e.size - 10, cx, cy - e.size + 2);
        g.strokeTriangle(cx - 2, cy - e.size + 2, cx + 4, cy - e.size - 12, cx + 10, cy - e.size + 2);
        g.strokeTriangle(cx + 8, cy - e.size + 2, cx + 14, cy - e.size - 8, cx + 18, cy - e.size + 2);
        g.fillStyle(0xff2a2a, 1);
        g.fillCircle(cx - 8, cy - 2, 5);
        g.fillCircle(cx + 8, cy - 2, 5);
        g.fillStyle(0xfff24a, 1);
        g.fillCircle(cx - 8, cy - 2, 2);
        g.fillCircle(cx + 8, cy - 2, 2);
        g.fillStyle(PALETTE.ink, 1);
        g.fillRect(cx - 10, cy + 8, 20, 4);
        g.fillStyle(0xffffff, 1);
        for (let i = 0; i < 4; i++) {
          g.fillTriangle(cx - 9 + i * 5, cy + 8, cx - 6 + i * 5, cy + 12, cx - 4 + i * 5, cy + 8);
        }
      }

      this._gen(g, `enemy_${key}`, S, S);
    }
  }

  genProjectiles() {
    const g = this.make.graphics({ add: false });
    g.fillStyle(0xffffff, 1);
    g.fillCircle(6, 6, 5);
    g.lineStyle(1.5, PALETTE.ink, 0.7);
    g.strokeCircle(6, 6, 5);
    this._gen(g, 'proj', 12, 12);

    // 粒子（命中火花/死亡爆裂/合成金光）
    const g2 = this.make.graphics({ add: false });
    g2.fillStyle(0xffffff, 1);
    g2.fillCircle(4, 4, 4);
    this._gen(g2, 'spark', 8, 8);
  }

  genUI() {
    // 心形图标（基地生命）
    const g = this.make.graphics({ add: false });
    g.fillStyle(PALETTE.hp, 1);
    g.fillCircle(7, 7, 5);
    g.fillCircle(15, 7, 5);
    g.fillTriangle(3, 9, 19, 9, 11, 20);
    g.lineStyle(1.5, PALETTE.ink, 0.8);
    g.strokeCircle(7, 7, 5);
    g.strokeCircle(15, 7, 5);
    this._gen(g, 'icon_heart', 22, 22);

    // 金币
    const g2 = this.make.graphics({ add: false });
    g2.fillStyle(PALETTE.gold, 1);
    g2.fillCircle(10, 10, 8);
    g2.lineStyle(2, PALETTE.ink, 0.85);
    g2.strokeCircle(10, 10, 8);
    g2.fillStyle(0xffe89a, 1);
    g2.fillCircle(8, 8, 3);
    this._gen(g2, 'icon_gold', 20, 20);
  }
}
