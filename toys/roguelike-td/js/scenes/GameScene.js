// GameScene: 主游戏场景（自由地形、代价场寻路、塔/经济/防御建筑、战斗）
class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    // 高清渲染：相机 zoom=RS，把世界坐标(0~GAME_W)放大填满 RS 倍的 canvas 缓冲
    // 必须 setOrigin(0,0)：否则 zoom 以视口中心为锚点，会导致可视世界偏移、地图跑出屏幕
    this.cameras.main.setOrigin(0, 0);
    this.cameras.main.setZoom(CFG.RS);
    this.cameras.main.setScroll(0, 0);

    // 独立游戏时钟（毫秒）：所有战斗计时走这里，随加速倍率缩放，
    // 与 Phaser 的 time/tweens timeScale 保持同步
    this.gameTime = 0;
    this.speed = 1;

    // 状态
    this.state = {
      gold: 150,
      hp: 20,
      baseHp: 20,
      baseLevel: 1,
      wave: 0,
      kills: 0,
      draws: 0, // 本局抽卡次数（抽卡价格递增）
      waveActive: false,
      interWave: true,
      gameOver: false,
      paused: false,
      userPaused: false, // 玩家手动暂停（区别于天赋/战利品选择的临时暂停）
      mods: {
        dmgMul: 1, rateMul: 1, rangeMul: 1,
        goldMul: 1, extraDrop: 0, mergeJump: 0,
        frostSlow: 0.45, regen: 0, splashAll: 0, crit: 0,
        upCostMul: 1, chainBonus: 0, dotMul: 1, frostDur: 0,
        cannonSplashMul: 1, arrowDouble: 0, auraRangeMul: 1,
        killHeal: 0, eliteDmgMul: 1, lootLuck: 0,
      },
      talents: [],
    };
    this._healKills = 0;

    // 生成地图
    this.mapData = MapGen.generate(CFG.MAP_COLS, CFG.MAP_ROWS);

    // 图层容器。塔与敌人共用 unitLayer，按 y 设 depth 实现正确遮挡
    this.mapLayer = this.add.container(0, 0);
    this.decoLayer = this.add.container(0, 0);
    this.unitLayer = this.add.container(0, 0);
    this.projLayer = this.add.container(0, 0);
    this.fxLayer = this.add.container(0, 0);

    this._drawMap();

    // 建筑注册表（网格索引 -> 建筑对象，含塔/金矿/墙）
    this.towers = {}; // key "x,y"
    this.towerList = []; // 仅攻击塔
    this.enemies = [];
    this.projectiles = [];

    // 寻路代价场（放/拆建筑时重算）
    this.fieldVersion = 0;
    this.incomePerWave = 0;
    this._recomputeFields();

    // 掉落塔池（等待玩家放置）
    this.pendingDrops = [];

    // 粒子发射器缓存（按 用途+颜色 复用）
    this._emitters = {};

    // 开局赠送 3 个随机塔，保证第一波有得放
    for (let i = 0; i < 3; i++) this._rollDrop();

    // 输入
    this.input.on('pointerdown', (p) => this._onPointerDown(p));
    this.input.on('pointermove', (p) => this._onPointerMove(p));
    this.input.keyboard.on('keydown-ESC', () => this._cancelSelection());

    // 拖拽/建造状态
    this.dragging = null;
    this.selectedDrop = null;
    this.selectedBuild = null; // 'mine' | 'wall'

    // 波次：预生成下一波，供 UI 预告与提前开战
    this.nextWaveDef = makeWave(1, this.mapData.portals.length);
    this.nextWaveAt = 1500;
    this.currentAffix = null;

    // UI 场景
    this.scene.launch('UI', { game: this });
  }

  update(time, delta) {
    this._update(time, delta / 1000);
  }

  // ============ 地图绘制 ============
  _drawMap() {
    const T = CFG.TILE;
    const { grid, cols, rows, ores, portals } = this.mapData;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const v = grid[y][x];
        let key = 'tile_grass';
        if (v === 2) key = ores[`${x},${y}`] > 1 ? 'tile_ore_rich' : 'tile_ore';
        const img = this.add.image(x * T + T/2, y * T + T/2, key);
        img.setScale(CFG.IS);
        this.mapLayer.add(img);

        if (v === 1) {
          // 山体：底边对齐格子底边，depth=底边 y，与单位 y 排序产生遮挡
          const m = this.add.image(x * T + T/2, (y + 1) * T, 'mountain');
          m.setOrigin(0.5, 1);
          m.setScale(CFG.IS);
          m.setDepth((y + 1) * T);
          this.unitLayer.add(m);
        } else if (v === 0 && Math.random() < 0.18) {
          // 小装饰铺在草地上（不挡路不挡建造）
          const dk = Math.random() < 0.6 ? 'deco_flower' : 'deco_pebble';
          const d = this.add.image(
            x * T + 12 + Math.random() * (T - 24),
            y * T + 12 + Math.random() * (T - 24), dk);
          d.setScale(CFG.IS);
          this.mapLayer.add(d);
        }
      }
    }

    // 出怪门（多个）
    const TS = CFG.TS;
    for (const p of portals) {
      const px = p.x * T + T/2, py = p.y * T + T/2;
      const g = this.add.graphics();
      g.fillStyle(0x6b3ad9, 0.9);
      g.fillEllipse(px, py, 34 * TS, 44 * TS);
      g.lineStyle(3, PALETTE.ink, 1);
      g.strokeEllipse(px, py, 34 * TS, 44 * TS);
      g.fillStyle(0xc9a0ff, 0.7);
      g.fillEllipse(px, py, 18 * TS, 26 * TS);
      this.decoLayer.add(g);
      const label = this.add.text(px, py - 36 * TS, p.name, {
        fontFamily: 'PingFang SC, sans-serif', fontSize: '13px', fontStyle: 'bold',
        color: '#c9a0ff', stroke: '#2b1e14', strokeThickness: 3, resolution: CFG.RS,
      }).setOrigin(0.5);
      this.decoLayer.add(label);
    }

    // 基地
    const e = this.mapData.base;
    const bx = e.x * T + T/2, by = e.y * T + T/2;
    this.baseSprite = { x: bx, y: by };
    this.baseGrid = { x: e.x, y: e.y };
    this.baseGfx = this.add.graphics();
    this.decoLayer.add(this.baseGfx);
    this._drawBase();

    // 基地血条
    this.baseBarW = 56;
    this.baseHpBg = this.add.rectangle(bx, by - 46, this.baseBarW, 8, PALETTE.hpBg).setDepth(8);
    this.baseHpBg.setStrokeStyle(2, PALETTE.ink, 0.9);
    this.baseHpFg = this.add.rectangle(bx - this.baseBarW/2, by - 46, this.baseBarW, 8, PALETTE.hp).setOrigin(0, 0.5).setDepth(9);
    this.decoLayer.add(this.baseHpBg);
    this.decoLayer.add(this.baseHpFg);

    // 基地可点击区域
    this.baseZone = this.add.zone(bx, by, 60, 60).setDepth(10);
    this.baseZone.setInteractive({ useHandCursor: true });
    this.baseZone.on('pointerover', () => { this.baseZone.setData('hover', true); this._drawBase(); });
    this.baseZone.on('pointerout', () => { this.baseZone.setData('hover', false); this._drawBase(); });
    this.baseZone.on('pointerdown', () => { this.events.emit('base-selected'); });
    this.decoLayer.add(this.baseZone);
  }

  // 绘制基地（随等级变化外观 + 悬停高亮）
  _drawBase() {
    const g = this.baseGfx;
    if (!g) return;
    g.clear();
    const bx = this.baseSprite.x, by = this.baseSprite.y;
    const lvl = this.state.baseLevel || 1;
    const hover = this.baseZone && this.baseZone.getData('hover');
    const sc = 1 + (lvl - 1) * 0.12;

    if (hover) {
      g.fillStyle(PALETTE.gold, 0.25);
      g.fillCircle(bx, by, 40 * sc);
    }

    g.fillStyle(0xd9a86b, 1);
    g.fillRoundedRect(bx - 26 * sc, by - 22 * sc, 52 * sc, 44 * sc, 5);
    g.lineStyle(3, PALETTE.ink, 1);
    g.strokeRoundedRect(bx - 26 * sc, by - 22 * sc, 52 * sc, 44 * sc, 5);
    g.fillStyle(0xa83a3a, 1);
    g.fillTriangle(bx - 31 * sc, by - 20 * sc, bx + 31 * sc, by - 20 * sc, bx, by - 44 * sc);
    g.lineStyle(3, PALETTE.ink, 1);
    g.strokeTriangle(bx - 31 * sc, by - 20 * sc, bx + 31 * sc, by - 20 * sc, bx, by - 44 * sc);
    g.fillStyle(0x4a2a1a, 1);
    g.fillRoundedRect(bx - 8 * sc, by - 4 * sc, 16 * sc, 26 * sc, 3);
    g.fillStyle(0xfff2b0, 1);
    g.fillCircle(bx - 15 * sc, by - 9 * sc, 3.5 * sc);
    g.fillCircle(bx + 15 * sc, by - 9 * sc, 3.5 * sc);

    for (let i = 0; i < lvl; i++) {
      const sx = bx - (lvl - 1) * 8 + i * 16;
      const sy = by - 50 * sc;
      g.fillStyle(PALETTE.gold, 1);
      g.fillCircle(sx, sy, 4);
      g.lineStyle(1.5, PALETTE.ink, 0.85);
      g.strokeCircle(sx, sy, 4);
    }
  }

  _updateBaseBar() {
    if (!this.baseHpFg) return;
    const ratio = Math.max(0, this.state.hp / this.state.baseHp);
    this.baseHpFg.width = this.baseBarW * ratio;
    this.baseHpFg.fillColor = ratio > 0.5 ? PALETTE.hp : (ratio > 0.25 ? 0xe89a3f : 0xff3a2a);
  }

  // ============ 寻路代价场 ============
  _recomputeFields() {
    this.fieldVersion++;
    const entry = {};
    const mines = [];
    for (const key in this.towers) {
      const b = this.towers[key];
      entry[key] = BREAK_COST[b.kind];
      if (b.kind === 'mine') mines.push({ x: b.gx, y: b.gy });
    }
    // 基地场：建筑可拆（有限代价），敌人永远有路
    this.baseField = MapGen.computeField(this.mapData.grid, [this.mapData.base], entry);
    // 工程兵场：以所有金矿为源，其它建筑视为墙（绕路去拆矿）
    if (mines.length) {
      const blocked = {};
      for (const key in this.towers) {
        if (this.towers[key].kind !== 'mine') blocked[key] = Infinity;
      }
      this.mineField = MapGen.computeField(this.mapData.grid, mines, blocked);
    } else {
      this.mineField = null;
    }
    // 每波产出预告
    let inc = 0;
    for (const m of mines) {
      const b = this.towers[`${m.x},${m.y}`];
      inc += BUILDINGS.mine.output[b.level - 1] * (this.mapData.ores[`${m.x},${m.y}`] || 1);
    }
    this.incomePerWave = Math.round(inc);
    this.events.emit('income-changed', this.incomePerWave);
  }

  // ============ 粒子 ============
  _emitter(kind, tint) {
    const key = `${kind}_${tint}`;
    if (this._emitters[key]) return this._emitters[key];
    const presets = {
      death: { speed: { min: 50, max: 190 }, lifespan: { min: 280, max: 520 }, scale: { start: 0.7 * CFG.IS, end: 0 }, gravityY: 260, quantity: 12 },
      hit:   { speed: { min: 30, max: 100 }, lifespan: { min: 120, max: 240 }, scale: { start: 0.45 * CFG.IS, end: 0 }, quantity: 5 },
      gold:  { speed: { min: 40, max: 140 }, lifespan: { min: 300, max: 600 }, scale: { start: 0.6 * CFG.IS, end: 0 }, gravityY: -60, quantity: 14 },
    };
    const em = this.add.particles(0, 0, 'spark', Object.assign({
      tint, emitting: false, blendMode: 'ADD', angle: { min: 0, max: 360 },
    }, presets[kind]));
    em.setDepth(30);
    this.fxLayer.add(em);
    this._emitters[key] = em;
    return em;
  }

  // ============ 波次 ============
  startNextWave() {
    if (this.state.gameOver) return;
    this.state.wave++;
    this.state.waveActive = true;
    this.state.interWave = false;

    if (this.state.mods.regen > 0) {
      this.state.hp = Math.min(this.state.baseHp, this.state.hp + this.state.mods.regen);
    }

    const def = this.nextWaveDef;
    this.currentAffix = def.affix;
    this.waveQueue = [];
    for (const group of def.list) {
      for (let i = 0; i < group.count; i++) {
        this.waveQueue.push({
          type: group.type,
          at: (group.delay || 0) + i * group.gap,
          hpMul: group.hpMul,
          speedMul: group.speedMul,
          portal: group.portal || 0,
          elite: false,
        });
      }
    }
    // 随机挑非 Boss 单位晋升精英
    if (def.eliteCount > 0) {
      const candidates = this.waveQueue.map((q, i) => q.type !== 'boss' ? i : -1).filter(i => i >= 0);
      for (let k = 0; k < def.eliteCount && candidates.length; k++) {
        const idx = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
        this.waveQueue[idx].elite = true;
      }
    }
    this.waveQueue.sort((a, b) => a.at - b.at);
    this.waveStart = this.gameTime;

    const portalNames = def.portalIdxs.map(i => this.mapData.portals[i].name);
    this.events.emit('wave-start', { n: this.state.wave, affix: def.affix, eliteCount: def.eliteCount, boss: def.boss, portalNames });
  }

  _spawnFromQueue() {
    const elapsed = (this.gameTime - this.waveStart) / 1000;
    while (this.waveQueue.length && this.waveQueue[0].at <= elapsed) {
      const item = this.waveQueue.shift();
      this._spawnEnemy(item);
    }
    if (this.waveQueue.length === 0 && this.enemies.length === 0 && this.state.waveActive) {
      this._endWave();
    }
  }

  _endWave() {
    this.state.waveActive = false;
    this.state.interWave = true;

    // 金矿结算产出（富矿 x1.6，点金手等金币加成生效）
    for (const key in this.towers) {
      const b = this.towers[key];
      if (b.kind !== 'mine') continue;
      const rich = this.mapData.ores[key] || 1;
      const amt = Math.round(BUILDINGS.mine.output[b.level - 1] * rich * this.state.mods.goldMul);
      this.state.gold += amt;
      this._showFloatText(b.x, b.y - 44, `+${amt} 金`, PALETTE.gold);
      this._emitter('gold', PALETTE.gold).explode(8, b.x, b.y - 10);
    }
    this.events.emit('gold-changed', this.state.gold);

    // 建筑战后修缮：回复 30% 耐久
    for (const key in this.towers) {
      const b = this.towers[key];
      if (b.hp < b.maxHp) {
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.3);
        this._updateBuildingBar(b);
      }
    }

    // 免费补给：每波战利品三选一；幸运天赋额外掉塔
    for (let i = 0; i < this.state.mods.extraDrop; i++) this._rollDrop();
    this.events.emit('offer-loot', this.rollLootOptions());
    if (this.state.wave % 3 === 0) {
      this.events.emit('offer-talent');
    }
    this.nextWaveDef = makeWave(this.state.wave + 1, this.mapData.portals.length);
    this.nextWaveAt = this.gameTime + 4000;
    this.events.emit('wave-end', this.state.wave);
  }

  // 提前开战：剩余等待秒数折算金币奖励
  callWaveEarly() {
    if (!this.state.interWave || this.state.gameOver || this.state.paused) return 0;
    const bonus = Math.max(0, Math.ceil((this.nextWaveAt - this.gameTime) / 1000)) * 3;
    this.state.gold += bonus;
    this.events.emit('gold-changed', this.state.gold);
    if (bonus > 0) {
      this._showFloatText(this.baseSprite.x, this.baseSprite.y - 50, `提前迎战 +${bonus}金`, PALETTE.gold);
    }
    this.startNextWave();
    return bonus;
  }

  toggleSpeed() {
    this.speed = this.speed === 1 ? 2 : 1;
    this.time.timeScale = this.speed;
    this.tweens.timeScale = this.speed;
    return this.speed;
  }

  // ============ 抽卡与经济 ============
  drawCost() {
    return Math.min(160, 40 + this.state.draws * 5);
  }

  buyDraw() {
    if (this.state.gameOver) return false;
    if (this.pendingDrops.length >= 6) {
      this.events.emit('hint', '待放置栏已满，先放置再抽');
      return false;
    }
    const cost = this.drawCost();
    if (this.state.gold < cost) {
      this.events.emit('hint', '金币不足，无法抽卡！');
      return false;
    }
    this.state.gold -= cost;
    this.state.draws++;
    this._rollDrop();
    this.events.emit('gold-changed', this.state.gold);
    this.events.emit('draw-cost-changed', this.drawCost());
    return true;
  }

  _rollDrop() {
    const type = TOWER_KEYS[Math.floor(Math.random() * TOWER_KEYS.length)];
    let star = 1;
    const r = Math.random();
    if (r > 0.92) star = 3;
    else if (r > 0.65) star = 2;
    this._addDrop(type, star);
  }

  // 战利品三选一选项（幸运星天赋提高高星概率）
  rollLootOptions() {
    const opts = [];
    const luck = this.state.mods.lootLuck;
    for (let i = 0; i < 3; i++) {
      const type = TOWER_KEYS[Math.floor(Math.random() * TOWER_KEYS.length)];
      let star = 1;
      const r = Math.random();
      if (r > 0.92 - luck) star = 3;
      else if (r > 0.62 - luck) star = 2;
      opts.push({ type, star, id: Math.random().toString(36).slice(2) });
    }
    return opts;
  }

  takeLoot(opt) {
    this._addDrop(opt.type, opt.star);
  }

  rerollLoot() {
    const cost = 25;
    if (this.state.gold < cost) return null;
    this.state.gold -= cost;
    this.events.emit('gold-changed', this.state.gold);
    return this.rollLootOptions();
  }

  _addDrop(type, star) {
    // 待放置栏满时折算金币，避免溢出丢失
    if (this.pendingDrops.length >= 6) {
      const refund = Math.round(this._towerValue({ star }) * 0.5);
      this.state.gold += refund;
      this.events.emit('gold-changed', this.state.gold);
      this.events.emit('hint', `待放置栏已满，战利品折算 +${refund}金`);
      return;
    }
    this.pendingDrops.push({ type, star, id: Math.random().toString(36).slice(2) });
    this.events.emit('drops-updated', this.pendingDrops);
  }

  // ============ 敌人 ============
  _spawnEnemy(item) {
    const def = ENEMY_TYPES[item.type];
    const affix = this.currentAffix || {};
    const elite = !!item.elite;
    const portal = this.mapData.portals[item.portal || 0];
    const T = CFG.TILE;
    const sx = portal.x * T + T/2, sy = portal.y * T + T/2;
    const spr = this.add.image(sx, sy, `enemy_${item.type}`);
    this.unitLayer.add(spr);

    const visualScale = elite ? 1.25 : 1;
    const hp = Math.round(def.hp * item.hpMul * (elite ? 3.2 : 1));
    const vsize = def.size * visualScale;
    const barW = vsize * 2;
    const hpBg = this.add.rectangle(sx, sy - vsize - 9, barW, 5, PALETTE.hpBg).setDepth(5000);
    hpBg.setStrokeStyle(1, PALETTE.ink, 0.8);
    const hpFg = this.add.rectangle(sx - barW/2, sy - vsize - 9, barW, 5, elite ? PALETTE.gold : PALETTE.hp).setOrigin(0, 0.5).setDepth(5001);
    this.unitLayer.add(hpBg);
    this.unitLayer.add(hpFg);

    const enemy = {
      type: item.type, def, spr, hpBg, hpFg, barW,
      hp, maxHp: hp,
      speed: def.speed * item.speedMul,
      baseSpeed: def.speed * item.speedMul,
      x: sx, y: sy,
      gx: portal.x, gy: portal.y,
      wp: null, // 当前移动目标（像素）
      state: 'walk', // walk | attack
      attackTarget: null,
      atkCd: 0,
      fieldV: -1,
      prog: Infinity, // 距基地的场距离（塔索敌用，越小越优先）
      jx: (Math.random() - 0.5) * T * 0.3, // 路径横向抖动，避免排成单行线
      jy: (Math.random() - 0.5) * T * 0.3,
      slowUntil: 0, slowFactor: 1, flashUntil: 0,
      dot: null,
      gold: Math.round(def.gold * this.state.mods.goldMul * (affix.goldMul || 1) * (elite ? 3 : 1)),
      dead: false,
      flying: !!def.flying,
      armor: Math.min(0.75, (def.armor || 0) + (affix.armorAdd || 0) + (elite ? 0.1 : 0)),
      regen: affix.regen || 0,
      elite,
      enraged: false,
      visualScale,
      phase: Math.random() * Math.PI * 2,
      spawnUntil: this.gameTime + 260,
      _tintState: '',
    };

    spr.setScale(0.3 * CFG.IS);
    this.tweens.add({ targets: spr, scaleX: CFG.IS * visualScale, scaleY: CFG.IS * visualScale, duration: 250, ease: 'Back.Out' });

    this.enemies.push(enemy);
    if (elite) this._showFloatText(sx, sy - 30, '精英!', PALETTE.gold);
  }

  // 为地面敌人挑选下一步：沿代价场梯度走；下一格有建筑则转入拆建筑
  _pickStep(e) {
    const T = CFG.TILE;
    const gx = Math.floor(e.x / T), gy = Math.floor(e.y / T);
    e.gx = gx; e.gy = gy;
    const base = this.mapData.base;
    if (gx === base.x && gy === base.y) {
      this._enemyReachBase(e);
      return;
    }

    let field = this.baseField;
    if (e.def.eco && this.mineField && isFinite(this.mineField[gy][gx])) {
      field = this.mineField;
    }
    const bd = this.baseField[gy][gx];
    e.prog = isFinite(bd) ? bd : Phaser.Math.Distance.Between(e.x, e.y, this.baseSprite.x, this.baseSprite.y) / T;

    let best = null, bestD = Infinity;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || nx >= this.mapData.cols || ny < 0 || ny >= this.mapData.rows) continue;
      if (this.mapData.grid[ny][nx] === 1) continue;
      const d = field[ny][nx];
      if (d < bestD || (d === bestD && Math.random() < 0.5)) { bestD = d; best = { x: nx, y: ny }; }
    }
    if (!best || !isFinite(bestD)) {
      // 兜底：直走基地（正常不会发生，基地场建筑可拆永远有路）
      e.wp = { x: this.baseSprite.x, y: this.baseSprite.y };
      return;
    }
    const b = this.towers[`${best.x},${best.y}`];
    if (b) {
      e.state = 'attack';
      e.attackTarget = b;
      e.wp = { x: b.x, y: b.y };
      e.atkCd = Math.min(e.atkCd, 0.3);
    } else {
      e.state = 'walk';
      e.wp = { x: best.x * T + T/2 + e.jx, y: best.y * T + T/2 + e.jy };
    }
  }

  // 朝目标移动，返回是否已到达 stopDist 内
  _moveToward(e, tx, ty, speed, sdt, stopDist) {
    const dx = tx - e.x, dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d <= stopDist) return true;
    const step = speed * sdt;
    if (step >= d - stopDist) {
      e.x = tx - dx / d * stopDist;
      e.y = ty - dy / d * stopDist;
      return true;
    }
    e.x += dx / d * step;
    e.y += dy / d * step;
    return false;
  }

  // ============ 建筑（塔/金矿/墙） ============
  // 放置校验：what = 'tower' | 'mine' | 'wall'
  canPlaceAt(gx, gy, what) {
    const { grid, cols, rows, base, portals } = this.mapData;
    if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return { ok: false, why: '超出地图' };
    const v = grid[gy][gx];
    if (v === 1) return { ok: false, why: '山地无法建造' };
    if (what === 'mine' && v !== 2) return { ok: false, why: '金矿只能建在矿脉上' };
    if (what !== 'mine' && v !== 0) return { ok: false, why: '矿脉格只能建金矿' };
    const key = `${gx},${gy}`;
    if (this.towers[key]) return { ok: false, why: '该格已有建筑' };
    if (gx === base.x && gy === base.y) return { ok: false, why: '不能建在基地上' };
    for (const p of portals) {
      if (gx === p.x && gy === p.y) return { ok: false, why: '不能堵住出怪门' };
    }
    const T = CFG.TILE;
    for (const e of this.enemies) {
      if (e.dead || e.flying) continue;
      if (Math.floor(e.x / T) === gx && Math.floor(e.y / T) === gy) return { ok: false, why: '敌人正在经过该格' };
      if (e.wp && Math.floor(e.wp.x / T) === gx && Math.floor(e.wp.y / T) === gy) return { ok: false, why: '敌人正在经过该格' };
    }
    return { ok: true };
  }

  placeTower(gx, gy, type, star) {
    const key = `${gx},${gy}`;
    if (this.towers[key]) return false;
    const T = CFG.TILE;
    const spr = this.add.image(gx * T + T/2, gy * T + T/2, `tower_${type}_${star}`);
    spr.setDepth(spr.y);
    spr.setData('gx', gx); spr.setData('gy', gy);
    this.unitLayer.add(spr);

    spr.setScale(0.3 * CFG.IS);
    this.tweens.add({ targets: spr, scaleX: CFG.IS, scaleY: CFG.IS, duration: 300, ease: 'Back.Out' });

    const def = TOWER_TYPES[type];
    const tower = {
      kind: 'tower', gx, gy, type, star, spr, def,
      x: spr.x, y: spr.y,
      hp: towerHp(star), maxHp: towerHp(star),
      invested: this._towerValue({ star }),
      cooldown: 0,
      target: null,
      auraRing: null,
      flashUntil: 0, _tintState: '',
      hpBg: null, hpFg: null,
      dead: false,
    };
    if (type === 'buff') {
      const ring = this.add.circle(tower.x, tower.y, 100, def.color, 0.07);
      ring.setStrokeStyle(2, def.color, 0.4);
      this.decoLayer.add(ring);
      this.tweens.add({ targets: ring, alpha: 0.5, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      tower.auraRing = ring;
    }
    this.towers[key] = tower;
    this.towerList.push(tower);
    this._recalcAuras();
    this._recomputeFields();
    return true;
  }

  // 建造金矿/石墙（花金币，建造模式可连续放置）
  placeBuilding(gx, gy, kind) {
    const chk = this.canPlaceAt(gx, gy, kind);
    if (!chk.ok) { this.events.emit('hint', chk.why); return false; }
    const def = BUILDINGS[kind];
    if (this.state.gold < def.cost) { this.events.emit('hint', '金币不足！'); return false; }
    this.state.gold -= def.cost;
    this.events.emit('gold-changed', this.state.gold);

    const key = `${gx},${gy}`;
    const T = CFG.TILE;
    const tex = kind === 'mine' ? 'tower_mine_1' : 'tower_wall';
    const spr = this.add.image(gx * T + T/2, gy * T + T/2, tex);
    spr.setDepth(spr.y);
    this.unitLayer.add(spr);
    spr.setScale(0.3 * CFG.IS);
    this.tweens.add({ targets: spr, scaleX: CFG.IS, scaleY: CFG.IS, duration: 300, ease: 'Back.Out' });

    const b = {
      kind, gx, gy, type: kind, star: 1, spr,
      x: spr.x, y: spr.y,
      hp: def.hp, maxHp: def.hp,
      invested: def.cost,
      level: 1,
      flashUntil: 0, _tintState: '',
      hpBg: null, hpFg: null,
      dead: false,
    };
    this.towers[key] = b;
    this._recomputeFields();
    return true;
  }

  upgradeTower(tower, newStar) {
    tower.star = newStar;
    tower.spr.setTexture(`tower_${tower.type}_${newStar}`);
    tower.maxHp = towerHp(newStar);
    tower.hp = tower.maxHp; // 升星满耐久
    tower.invested = this._towerValue({ star: newStar });
    this._updateBuildingBar(tower);
    const flash = this.add.circle(tower.x, tower.y, 30, PALETTE.gold, 0.6);
    this.fxLayer.add(flash);
    this.tweens.add({
      targets: flash, scale: 2, alpha: 0, duration: 500,
      onComplete: () => flash.destroy()
    });
    this._emitter('gold', PALETTE.gold).explode(14, tower.x, tower.y - 10);
    this._recalcAuras();
  }

  // 金矿升级（level 与 star 同步，复用贴图命名）
  upgradeMine(b) {
    const def = BUILDINGS.mine;
    if (b.level >= def.maxLevel) return false;
    const cost = def.upCosts[b.level - 1];
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    b.level++;
    b.star = b.level;
    b.invested += cost;
    b.maxHp += def.hpPerLevel;
    b.hp += def.hpPerLevel;
    b.spr.setTexture(`tower_mine_${b.level}`);
    this._updateBuildingBar(b);
    this.events.emit('gold-changed', this.state.gold);
    this._emitter('gold', PALETTE.gold).explode(14, b.x, b.y - 10);
    this._showFloatText(b.x, b.y - 44, `金矿 Lv.${b.level}!`, PALETTE.gold);
    this._recomputeFields();
    return true;
  }

  repairCost(b) {
    return Math.ceil((1 - b.hp / b.maxHp) * b.invested * 0.8);
  }

  repairBuilding(b) {
    if (b.hp >= b.maxHp) return false;
    const cost = this.repairCost(b);
    if (this.state.gold < cost) { this.events.emit('hint', '金币不足，无法修理！'); return false; }
    this.state.gold -= cost;
    b.hp = b.maxHp;
    this._updateBuildingBar(b);
    this.events.emit('gold-changed', this.state.gold);
    this._emitter('gold', PALETTE.gold).explode(8, b.x, b.y - 10);
    return true;
  }

  sellTower(b) {
    const key = `${b.gx},${b.gy}`;
    delete this.towers[key];
    this.towerList = this.towerList.filter(t => t !== b);
    const refund = Math.round(b.invested * 0.6);
    this.state.gold += refund;
    this.events.emit('gold-changed', this.state.gold);
    if (b.auraRing) {
      this.tweens.killTweensOf(b.auraRing);
      b.auraRing.destroy();
    }
    this.tweens.add({
      targets: b.spr, scale: 0, alpha: 0, duration: 250,
      onComplete: () => b.spr.destroy()
    });
    if (b.hpBg) { b.hpBg.destroy(); b.hpFg.destroy(); }
    b.dead = true;
    this._recalcAuras();
    this._recomputeFields();
  }

  _towerValue(tower) {
    return 30 * Math.pow(2.2, tower.star - 1);
  }

  // 建筑血条（受伤才显示）
  _updateBuildingBar(b) {
    if (b.hp >= b.maxHp) {
      if (b.hpBg) { b.hpBg.destroy(); b.hpFg.destroy(); b.hpBg = null; b.hpFg = null; }
      return;
    }
    const W = 44;
    if (!b.hpBg) {
      b.hpBg = this.add.rectangle(b.x, b.y - 46, W, 5, PALETTE.hpBg).setDepth(5000);
      b.hpBg.setStrokeStyle(1, PALETTE.ink, 0.8);
      b.hpFg = this.add.rectangle(b.x - W/2, b.y - 46, W, 5, 0x6ec8e8).setOrigin(0, 0.5).setDepth(5001);
      this.unitLayer.add(b.hpBg);
      this.unitLayer.add(b.hpFg);
    }
    b.hpFg.width = W * Math.max(0, b.hp / b.maxHp);
  }

  _damageBuilding(b, dmg, e) {
    if (b.dead) return;
    b.hp -= dmg;
    b.flashUntil = this.gameTime + 70;
    this._updateBuildingBar(b);
    this._showFloatText(b.x + (Math.random() - 0.5) * 10, b.y - 30, `-${Math.round(dmg)}`, 0xff9a6b);
    this._emitter('hit', 0xff9a6b).explode(4, b.x, b.y - 10);
    if (b.hp <= 0) this._destroyBuilding(b);
  }

  _destroyBuilding(b) {
    if (b.dead) return;
    b.dead = true;
    const key = `${b.gx},${b.gy}`;
    delete this.towers[key];
    this.towerList = this.towerList.filter(t => t !== b);
    if (b.auraRing) {
      this.tweens.killTweensOf(b.auraRing);
      b.auraRing.destroy();
    }
    const name = b.kind === 'tower' ? TOWER_TYPES[b.type].name : BUILDINGS[b.kind].name;
    this.events.emit('hint', `${name} 被摧毁了！`);
    this._emitter('death', 0x9a9088).explode(16, b.x, b.y);
    this.cameras.main.shake(120, 0.003);
    this.tweens.add({
      targets: b.spr, scale: 0, alpha: 0, angle: 90, duration: 300,
      onComplete: () => b.spr.destroy()
    });
    if (b.hpBg) { b.hpBg.destroy(); b.hpFg.destroy(); }
    this.events.emit('building-destroyed', b);
    this._recalcAuras();
    this._recomputeFields();
  }

  // ============ 大本营升级 ============
  baseUpgradeCost() {
    const lvl = this.state.baseLevel;
    return Math.round(80 * Math.pow(1.7, lvl - 1));
  }

  canUpgradeBase() {
    return this.state.baseLevel < 5;
  }

  upgradeBase() {
    if (!this.canUpgradeBase()) return false;
    const cost = this.baseUpgradeCost();
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    this.state.baseLevel++;
    this.state.baseHp += 10;
    this.state.hp = this.state.baseHp;
    this.state.mods.goldMul *= 1.1;
    this.events.emit('gold-changed', this.state.gold);
    this.events.emit('hp-changed', this.state.hp);
    this._drawBase();
    this._updateBaseBar();
    const flash = this.add.circle(this.baseSprite.x, this.baseSprite.y, 30, PALETTE.gold, 0.7);
    this.fxLayer.add(flash);
    this.tweens.add({ targets: flash, scale: 2.5, alpha: 0, duration: 600, onComplete: () => flash.destroy() });
    this._showFloatText(this.baseSprite.x, this.baseSprite.y - 50, `基地 Lv.${this.state.baseLevel}!`, PALETTE.gold);
    return true;
  }

  _recalcAuras() {
    for (const t of this.towerList) {
      t.auraDmg = 1;
      t.auraRate = 1;
    }
    for (const t of this.towerList) {
      if (t.type !== 'buff') continue;
      const mul = STAR_MUL[t.star];
      const range = t.def.range * mul.range * this.state.mods.rangeMul * this.state.mods.auraRangeMul;
      if (t.auraRing) t.auraRing.setRadius(range);
      const aura = t.def.aura;
      for (const other of this.towerList) {
        if (other === t) continue;
        const d = Phaser.Math.Distance.Between(t.x, t.y, other.x, other.y);
        if (d <= range) {
          other.auraDmg *= aura.dmgMul;
          other.auraRate *= aura.rateMul;
        }
      }
    }
  }

  // ============ 输入 ============
  _cancelSelection() {
    this.selectedDrop = null;
    this.selectedBuild = null;
    this.events.emit('drop-selected', null);
    this.events.emit('build-selected', null);
    this._clearGhost();
  }

  _onPointerDown(p) {
    if (this.state.gameOver) return;
    if (p.rightButtonDown()) { this._cancelSelection(); return; }
    // 相机 zoom=RS 后，p.x/p.y 是缓冲空间坐标，须用 worldX/worldY 取世界坐标
    const wx = p.worldX, wy = p.worldY;
    if (wx >= CFG.MAP_W) return;
    const gx = Math.floor(wx / CFG.TILE);
    const gy = Math.floor(wy / CFG.TILE);
    const key = `${gx},${gy}`;

    // 建造模式（金矿/墙）：校验后放置，保持模式可连续建造
    if (this.selectedBuild) {
      this.placeBuilding(gx, gy, this.selectedBuild);
      return;
    }

    if (this.selectedDrop) {
      const drop = this.selectedDrop;
      // 情况 A：点到已有塔 → 尝试合成（同类型同星级）
      const existing = this.towers[key];
      if (existing) {
        if (existing.kind === 'tower' && existing.type === drop.type && existing.star === drop.star && existing.star < 4) {
          let newStar = existing.star + 1;
          if (this.state.mods.mergeJump > 0 && Math.random() < this.state.mods.mergeJump && newStar < 4) {
            newStar = Math.min(4, newStar + 1);
            this._showFloatText(existing.x, existing.y - 40, '大成功!', PALETTE.gold);
          }
          this.upgradeTower(existing, newStar);
          this._consumeDrop(drop);
        } else {
          this.events.emit('hint', existing.kind !== 'tower' ? '该格是功能建筑，无法合成' : (existing.star >= 4 ? '已满星，无法合成' : '类型或星级不同，无法合成'));
        }
        return;
      }
      // 情况 B：空地放置
      const chk = this.canPlaceAt(gx, gy, 'tower');
      if (chk.ok) {
        this.placeTower(gx, gy, drop.type, drop.star);
        this._consumeDrop(drop);
      } else {
        this.events.emit('hint', chk.why);
      }
      return;
    }

    // 点击基地格：交给基地 zone 处理
    if (this.baseGrid && gx === this.baseGrid.x && gy === this.baseGrid.y) return;
    // 点击已有建筑：选中显示信息
    this.events.emit('tower-selected', this.towers[key] || null);
  }

  _onPointerMove(p) {
    const wx = p.worldX, wy = p.worldY;
    if (wx >= CFG.MAP_W || (!this.selectedDrop && !this.selectedBuild)) { this._clearGhost(); return; }
    const gx = Math.floor(wx / CFG.TILE);
    const gy = Math.floor(wy / CFG.TILE);
    const key = `${gx},${gy}`;
    const T = CFG.TILE;
    if (!this.ghost) {
      this.ghost = this.add.image(0, 0, '__WHITE');
      this.ghost.setScale(CFG.IS);
      this.ghost.setAlpha(0.6);
      this.ghost.setDepth(10);
      this.ghostRange = this.add.circle(0, 0, 100, 0xffffff, 0.1);
      this.ghostRange.setStrokeStyle(2, 0xffffff, 0.5);
      this.ghostRange.setDepth(9);
    }
    this.ghost.setPosition(gx * T + T/2, gy * T + T/2);
    this.ghostRange.setPosition(gx * T + T/2, gy * T + T/2);

    let ok, tex, showRange = false;
    if (this.selectedBuild) {
      const kind = this.selectedBuild;
      tex = kind === 'mine' ? 'tower_mine_1' : 'tower_wall';
      ok = this.canPlaceAt(gx, gy, kind).ok && this.state.gold >= BUILDINGS[kind].cost;
      this.ghostRange.setVisible(false);
    } else {
      const drop = this.selectedDrop;
      tex = `tower_${drop.type}_${drop.star}`;
      const existing = this.towers[key];
      if (existing) {
        ok = existing.kind === 'tower' && existing.type === drop.type && existing.star === drop.star && existing.star < 4;
        this.ghost.setAlpha(ok ? 0.4 : 0.6);
      } else {
        ok = this.canPlaceAt(gx, gy, 'tower').ok;
        this.ghost.setAlpha(0.6);
      }
      const def = TOWER_TYPES[drop.type];
      const mul = STAR_MUL[drop.star];
      this.ghostRange.setRadius(def.range * mul.range * this.state.mods.rangeMul);
      this.ghostRange.setVisible(true);
      showRange = true;
    }
    this.ghost.setTexture(tex);
    this.ghost.setTint(ok ? 0xffffff : 0xff6b6b);
    if (showRange) this.ghostRange.setStrokeStyle(2, ok ? 0xffffff : 0xff6b6b, 0.6);
  }

  _clearGhost() {
    if (this.ghost) { this.ghost.destroy(); this.ghost = null; }
    if (this.ghostRange) { this.ghostRange.destroy(); this.ghostRange = null; }
  }

  selectDrop(drop) {
    this.selectedDrop = drop;
    this.selectedBuild = null;
    this.events.emit('build-selected', null);
    this.events.emit('drop-selected', drop);
  }

  selectBuild(kind) {
    this.selectedBuild = this.selectedBuild === kind ? null : kind;
    this.selectedDrop = null;
    this.events.emit('drop-selected', null);
    this.events.emit('build-selected', this.selectedBuild);
    if (!this.selectedBuild) this._clearGhost();
  }

  _consumeDrop(drop) {
    this.pendingDrops = this.pendingDrops.filter(d => d.id !== drop.id);
    this.events.emit('drops-updated', this.pendingDrops);
    this.selectedDrop = null;
    this.events.emit('drop-selected', null);
    this._clearGhost();
  }

  // ============ 主循环 ============
  _update(time, dt) {
    this._updateBaseBar();
    if (this.state.gameOver || this.state.paused) return;

    const sdt = dt * this.speed;
    this.gameTime += sdt * 1000;
    const gt = this.gameTime;
    const T = CFG.TILE;

    if (this.state.interWave && gt >= this.nextWaveAt) this.startNextWave();
    if (this.state.waveActive) this._spawnFromQueue();

    // 敌人移动
    for (const e of this.enemies) {
      if (e.dead) continue;
      let speed = e.baseSpeed;
      if (gt < e.slowUntil) speed *= e.slowFactor;
      // 再生词缀
      if (e.regen > 0 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * e.regen * sdt);
      }
      // Boss 半血狂暴
      if (e.type === 'boss' && !e.enraged && e.hp < e.maxHp * 0.5) {
        e.enraged = true;
        e.baseSpeed *= 1.6;
        this._showFloatText(e.x, e.y - e.def.size - 20, '狂暴!', 0xff5a3a);
        this.cameras.main.shake(150, 0.004);
      }
      // DOT
      if (e.dot && gt >= e.dot.nextTick) {
        e.hp -= e.dot.dmg;
        e.dot.nextTick = gt + e.dot.tick * 1000;
        if (e.dot.nextTick > gt + e.dot.dur * 1000) e.dot = null;
        this._showFloatText(e.spr.x, e.spr.y - 20, `-${Math.round(e.dot.dmg)}`, 0xc9a0ff);
        if (e.hp <= 0) { this._killEnemy(e); continue; }
      }

      let dx = 0;
      if (e.flying) {
        // 飞行单位无视地形与建筑，直扑基地
        dx = this.baseSprite.x - e.x;
        e.prog = Phaser.Math.Distance.Between(e.x, e.y, this.baseSprite.x, this.baseSprite.y) / T;
        if (this._moveToward(e, this.baseSprite.x, this.baseSprite.y, speed, sdt, T * 0.35)) {
          this._enemyReachBase(e);
          continue;
        }
      } else {
        // 场版本变化（放/拆建筑）→ 重新决策
        if (e.fieldV !== this.fieldVersion) {
          e.fieldV = this.fieldVersion;
          if (e.state === 'attack' && (!e.attackTarget || e.attackTarget.dead)) {
            e.state = 'walk'; e.wp = null; e.attackTarget = null;
          } else if (e.state === 'walk') {
            e.wp = null;
          }
        }
        if (e.state === 'attack') {
          const b = e.attackTarget;
          if (!b || b.dead) {
            e.state = 'walk'; e.wp = null; e.attackTarget = null;
          } else {
            dx = b.x - e.x;
            if (!this._moveToward(e, b.x, b.y, speed, sdt, T * 0.62)) {
              // 还在贴近建筑
            } else {
              e.atkCd -= sdt;
              if (e.atkCd <= 0) {
                e.atkCd = e.def.atkRate;
                let dmg = e.def.atk * (e.elite ? 1.6 : 1);
                if (e.def.eco && b.kind === 'mine') dmg *= 3;
                this._damageBuilding(b, dmg, e);
              }
            }
          }
        }
        if (e.state === 'walk') {
          if (!e.wp) {
            this._pickStep(e);
            if (e.dead) continue;
          }
          // _pickStep 可能已转入拆建筑状态，当帧不再按走路移动
          if (e.state === 'walk' && e.wp) {
            dx = e.wp.x - e.x;
            if (this._moveToward(e, e.wp.x, e.wp.y, speed, sdt, 2)) {
              e.wp = null;
            }
          }
        }
      }

      e.spr.setPosition(e.x, e.y);
      e.spr.setDepth(e.y);
      const vsize = e.def.size * e.visualScale;
      e.hpBg.setPosition(e.x, e.y - vsize - 9);
      e.hpFg.setPosition(e.x - e.barW/2, e.y - vsize - 9);
      if (dx < 0) e.spr.setFlipX(true);
      else if (dx > 0) e.spr.setFlipX(false);
      const ratio = Math.max(0, e.hp / e.maxHp);
      e.hpFg.width = e.barW * ratio;

      // 走路起伏（地面单位挤压拉伸，飞行单位上下飘）
      if (gt > e.spawnUntil) {
        const b = Math.sin(gt / 110 + e.phase);
        if (e.flying) {
          e.spr.y += Math.sin(gt / 200 + e.phase) * 3;
        } else {
          const s = CFG.IS * e.visualScale;
          e.spr.setScale(s * (1 + b * 0.05), s * (1 - b * 0.05));
        }
      }

      // 受击闪白 > 减速蓝 > 狂暴红 > 精英金
      let ts = '';
      if (gt < e.flashUntil) {
        if (e._tintState !== 'flash') { e.spr.setTintFill(0xffffff); e._tintState = 'flash'; }
        ts = 'flash';
      } else if (gt < e.slowUntil) {
        if (e._tintState !== 'slow') { e.spr.setTint(0xa0e0ff); e._tintState = 'slow'; }
        ts = 'slow';
      } else if (e.enraged) {
        if (e._tintState !== 'rage') { e.spr.setTint(0xff8a7a); e._tintState = 'rage'; }
        ts = 'rage';
      } else if (e.elite) {
        if (e._tintState !== 'elite') { e.spr.setTint(0xffe9a0); e._tintState = 'elite'; }
        ts = 'elite';
      } else if (e._tintState !== '') {
        e.spr.clearTint();
      }
      e._tintState = ts;
    }

    // 建筑受击闪白
    for (const key in this.towers) {
      const b = this.towers[key];
      if (gt < b.flashUntil) {
        if (b._tintState !== 'flash') { b.spr.setTintFill(0xffffff); b._tintState = 'flash'; }
      } else if (b._tintState === 'flash') {
        b.spr.clearTint();
        b._tintState = '';
      }
    }

    // 塔攻击（索敌：距基地场距离最近者优先）
    for (const t of this.towerList) {
      if (t.type === 'buff') continue;
      t.cooldown -= sdt;
      if (t.cooldown > 0) continue;
      const mul = STAR_MUL[t.star];
      const range = t.def.range * mul.range * this.state.mods.rangeMul;
      let best = null, bestProg = Infinity;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = Phaser.Math.Distance.Between(t.x, t.y, e.x, e.y);
        if (d <= range && e.prog < bestProg) {
          best = e; bestProg = e.prog;
        }
      }
      if (best) {
        this._fire(t, best, mul);
        t.cooldown = t.def.fireRate * mul.rate * this.state.mods.rateMul * (t.auraRate || 1);
      }
    }

    // 弹丸
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.target || p.target.dead) {
        if (p.lastX !== undefined) {
          const dx = p.lastX - p.spr.x, dy = p.lastY - p.spr.y;
          const d = Math.hypot(dx, dy);
          if (d < 8) { p.spr.destroy(); this.projectiles.splice(i, 1); continue; }
          p.spr.x += dx / d * p.speed * sdt;
          p.spr.y += dy / d * p.speed * sdt;
        } else {
          p.spr.destroy(); this.projectiles.splice(i, 1);
        }
        continue;
      }
      p.lastX = p.target.x; p.lastY = p.target.y;
      const dx = p.target.x - p.spr.x, dy = p.target.y - p.spr.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * sdt;
      if (step >= d) {
        this._projectileHit(p);
        p.spr.destroy();
        this.projectiles.splice(i, 1);
      } else {
        p.spr.x += dx / d * step;
        p.spr.y += dy / d * step;
        p.spr.rotation = Math.atan2(dy, dx);
      }
    }

    this.enemies = this.enemies.filter(e => !e.dead);
  }

  _fire(tower, target, mul) {
    const def = tower.def;
    const mods = this.state.mods;
    const dmg = def.dmg * mul.dmg * mods.dmgMul * (tower.auraDmg || 1);

    // 开火后坐
    this.tweens.add({ targets: tower.spr, scaleY: CFG.IS * 0.85, duration: 70, yoyo: true, ease: 'Quad.Out' });

    if (tower.type === 'zap') {
      this._chainLightning(tower, target, dmg, def.chain + mods.chainBonus, def.chainRange);
      return;
    }

    let splash = def.splash ? def.splash * mods.cannonSplashMul : 0;
    if (!splash) splash = mods.splashAll;
    const slowDur = def.slowDur ? def.slowDur + mods.frostDur : 0;

    const mkProj = (offsetY) => {
      const spr = this.add.image(tower.x, tower.y - 10 + offsetY, 'proj');
      spr.setTint(def.projColor || 0xffffff);
      spr.setDepth(6000);
      spr.setScale((tower.star * 0.25 + 0.6) * CFG.IS);
      this.projLayer.add(spr);
      this.projectiles.push({
        spr, target, speed: def.projSpeed,
        dmg, tower,
        splash,
        slow: def.slow, slowDur,
        dot: def.dot,
      });
    };
    mkProj(0);
    // 箭雨天赋：概率追加一箭
    if (tower.type === 'arrow' && mods.arrowDouble > 0 && Math.random() < mods.arrowDouble) {
      mkProj(-8);
    }

    const flash = this.add.circle(tower.x, tower.y - 10, 8, 0xfff2b0, 0.8);
    this.fxLayer.add(flash);
    this.tweens.add({ targets: flash, scale: 2, alpha: 0, duration: 200, onComplete: () => flash.destroy() });
  }

  _chainLightning(tower, firstTarget, dmg, chainCount, chainRange) {
    const hit = [firstTarget];
    let current = firstTarget;
    let prev = { x: tower.x, y: tower.y - 10 };
    const segments = [];
    for (let i = 0; i < chainCount; i++) {
      segments.push({ from: prev, to: { x: current.x, y: current.y } });
      this._damageEnemy(current, dmg * Math.pow(0.75, i), tower);
      prev = { x: current.x, y: current.y };
      let next = null, nd = chainRange;
      for (const e of this.enemies) {
        if (e.dead || hit.includes(e)) continue;
        const d = Phaser.Math.Distance.Between(prev.x, prev.y, e.x, e.y);
        if (d < nd) { nd = d; next = e; }
      }
      if (!next) break;
      hit.push(next);
      current = next;
    }
    for (const seg of segments) {
      const g = this.add.graphics();
      g.lineStyle(3, 0xfff24a, 1);
      g.beginPath();
      g.moveTo(seg.from.x, seg.from.y);
      const steps = 5;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = seg.from.x + (seg.to.x - seg.from.x) * t + (Math.random() - 0.5) * 12;
        const y = seg.from.y + (seg.to.y - seg.from.y) * t + (Math.random() - 0.5) * 12;
        g.lineTo(x, y);
      }
      g.lineTo(seg.to.x, seg.to.y);
      g.strokePath();
      g.lineStyle(1.5, 0xffffff, 0.9);
      g.strokePath();
      this.fxLayer.add(g);
      this.tweens.add({ targets: g, alpha: 0, duration: 250, onComplete: () => g.destroy() });
    }
  }

  _projectileHit(p) {
    const target = p.target;
    if (target && !target.dead) {
      this._damageEnemy(target, p.dmg, p.tower);
      if (p.slow) {
        target.slowUntil = this.gameTime + p.slowDur * 1000;
        target.slowFactor = 1 - Math.min(0.85, p.slow + (this.state.mods.frostSlow - 0.45));
      }
      if (p.dot) {
        target.dot = {
          dmg: p.dot.dmg * STAR_MUL[p.tower.star].dmg * this.state.mods.dmgMul * this.state.mods.dotMul,
          dur: p.dot.dur, tick: p.dot.tick,
          nextTick: this.gameTime + p.dot.tick * 1000,
        };
      }
    }
    if (p.splash > 0) {
      const cx = p.spr.x, cy = p.spr.y;
      for (const e of this.enemies) {
        if (e.dead || e === target) continue;
        const d = Phaser.Math.Distance.Between(cx, cy, e.x, e.y);
        if (d <= p.splash) {
          this._damageEnemy(e, p.dmg * 0.6, p.tower);
        }
      }
      const boom = this.add.circle(cx, cy, p.splash * 0.3, 0xff9a4a, 0.7);
      this.fxLayer.add(boom);
      this.tweens.add({
        targets: boom, scale: p.splash / 15, alpha: 0, duration: 350,
        onComplete: () => boom.destroy()
      });
      this._emitter('hit', 0xff9a4a).explode(8, cx, cy);
    }
    this._emitter('hit', 0xfff2b0).explode(5, p.spr.x, p.spr.y);
  }

  _damageEnemy(e, dmg, sourceTower) {
    if (e.dead) return;
    if (this.state.mods.crit > 0 && Math.random() < this.state.mods.crit) {
      dmg *= 2;
      this._showFloatText(e.x, e.y - 24, '暴击!', PALETTE.gold);
    }
    if (e.elite || e.type === 'boss') dmg *= this.state.mods.eliteDmgMul;
    dmg *= (1 - (e.armor || 0));
    dmg = Math.max(1, Math.round(dmg));
    e.hp -= dmg;
    e.flashUntil = this.gameTime + 70;
    this._showFloatText(e.x + (Math.random() - 0.5) * 10, e.y - 16, `-${dmg}`, 0xffffff);
    if (e.hp <= 0) this._killEnemy(e);
  }

  _killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    this.state.kills++;
    this.state.gold += e.gold;
    this.events.emit('gold-changed', this.state.gold);
    this._showFloatText(e.x, e.y - 20, `+${e.gold}`, PALETTE.gold);
    this._emitter('death', e.def.color).explode(e.elite ? 20 : 12, e.x, e.y);
    // 嗜血天赋：每 8 杀回血
    if (this.state.mods.killHeal > 0) {
      this._healKills++;
      if (this._healKills % 8 === 0 && this.state.hp < this.state.baseHp) {
        this.state.hp = Math.min(this.state.baseHp, this.state.hp + this.state.mods.killHeal);
        this.events.emit('hp-changed', this.state.hp);
        this._showFloatText(this.baseSprite.x, this.baseSprite.y - 50, `+${this.state.mods.killHeal}`, 0x8fd98f);
      }
    }
    this.tweens.add({
      targets: e.spr, scale: 0, alpha: 0, angle: 180, duration: 300,
      onComplete: () => e.spr.destroy()
    });
    if (e.hpBg) e.hpBg.destroy();
    if (e.hpFg) e.hpFg.destroy();
  }

  _enemyReachBase(e) {
    if (e.dead) return;
    e.dead = true;
    const dmg = e.type === 'boss' ? 5 : (e.elite ? 2 : 1);
    this.state.hp -= dmg;
    this.events.emit('hp-changed', this.state.hp);
    const flash = this.add.circle(this.baseSprite.x, this.baseSprite.y, 40, 0xff2a2a, 0.6);
    this.fxLayer.add(flash);
    this.tweens.add({ targets: flash, scale: 2, alpha: 0, duration: 500, onComplete: () => flash.destroy() });
    this.cameras.main.shake(200, 0.005);
    e.spr.destroy();
    if (e.hpBg) e.hpBg.destroy();
    if (e.hpFg) e.hpFg.destroy();
    if (this.state.hp <= 0) this._gameOver();
  }

  _showFloatText(x, y, text, color) {
    const t = this.add.text(x, y, text, {
      fontFamily: 'PingFang SC, sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#' + color.toString(16).padStart(6, '0'),
      stroke: '#2b1e14',
      strokeThickness: 3,
      resolution: CFG.RS,
    }).setOrigin(0.5).setDepth(20);
    this.fxLayer.add(t);
    this.tweens.add({
      targets: t, y: y - 30, alpha: 0, duration: 800,
      onComplete: () => t.destroy()
    });
  }

  _gameOver() {
    this.state.gameOver = true;
    this.events.emit('game-over', { wave: this.state.wave, kills: this.state.kills, talents: this.state.talents });
  }

  applyTalent(talent) {
    talent.apply(this.state);
    this.state.talents.push(talent);
    this._recalcAuras();
    this.events.emit('gold-changed', this.state.gold);
    this.events.emit('hp-changed', this.state.hp);
    this.events.emit('talent-applied', talent);
  }

  restart() {
    this.scene.stop('UI');
    this.scene.restart();
  }
}