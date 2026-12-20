import { BaseComponent } from './BaseComponent.js';

/**
 * 四触点联动转换开关（主 / 备用选择用，仿教材图 S0 画法）
 *
 *  ── 触头 ── 4 个独立触头（2 组，每组 2 个），每个触头对外引出 **2 个端子**（上、下），
 *             共 **8 个引出端**：c1a/c1b、c2a/c2b、c3a/c3b、c4a/c4b
 *  ── 档位 ── 1 位：触头 **1、3 闭合**（常闭）；2 位：触头 **2、4 闭合**（常开）
 *  ── 联动 ── 4 个动触臂由一条虚线（操作轴）相连，机械联动
 *  ── 电气 ── type = 'gang_switch'，闭合触头由 `_closedContacts` 给出（见 tools/CircuitTopology.js）
 *  ── 部件 ── handle（上组，点击换档）、handle2（下组）
 *  ── 事件 ── 档位变化时 group 抛出 `switchChange`（{ pos }）
 */
export class ChangeoverSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);
        this._initGroups();

        this.W = Math.max(110, config.width || 140);
        this.H = Math.max(100, config.height || 120);
        this.width = this.W;
        this.height = this.H;

        this.type = 'gang_switch';
        this.cache = false;

        this.label = config.label || '';
        // 触头编号（默认 1~4）与每组的左右顺序
        this._nums = Array.isArray(config.contactLabels) ? config.contactLabels : ['1', '2', '3', '4'];
        this._position = config.initPosition === 2 ? 2 : 1;
        this._linkSpan = Number(config.linkSpan) || 0;   // 向下的联动虚线长度（连到下面那只 S10）
        this._redContacts = Array.isArray(config.redContacts) ? config.redContacts.map(Number) : [];
        this._closedContacts = [];

        this._geo();
        this._init();
        this._applyContacts();

        this.config = {
            id: this.id,
            label: this.label,
            contactLabels: this._nums,
            initPosition: this._position,
        };

        this._CONTACTS.forEach((c, i) => {
            this.addPort(c.x, c.y0 - this._leadLen, `c${i + 1}a`, 'wire');
            this.addPort(c.x, c.y1 + this._leadLen, `c${i + 1}b`, 'wire', 'p');
        });
    }

    _geo() {
        // 4 个触头排成一排：1、2 紧挨，3、4 紧挨（同组 35），两对之间 70
        const gapIn = 35;
        const gapMid = 70;
        const x0 = 30;
        this._leadLen = 26;                          // 上下引线长度（累计 +8）
        const y0 = this._leadLen;                    // 上引线顶到组件上边
        const y1 = y0 + 44;                          // 两静触点间距（动触臂长，原 60，累计 −16）
        const x1 = x0, x2 = x0 + gapIn, x3 = x2 + gapMid, x4 = x3 + gapIn;
        this._CONTACTS = [
            { x: x1, y0, y1, dir: -1 },   // 1 常闭
            { x: x2, y0, y1, dir:  1 },   // 2 常开
            { x: x3, y0, y1, dir: -1 },   // 3 常闭
            { x: x4, y0, y1, dir:  1 },   // 4 常开
        ];
        this._midY = (y0 + y1) / 2;                  // 机械联动虚线高度
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    _drawStaticParts() {
        const g = this._staticGroup;
        const K = '#222222';

        this._CONTACTS.forEach((c, i) => {
            const red = this._redContacts.indexOf(i + 1) >= 0;
            const col = red ? '#e60c0c' : K;
            // 上引线 + 上静触点
            g.add(new Konva.Line({ points: [c.x, c.y0 - this._leadLen, c.x, c.y0], stroke: col, strokeWidth: 2.2, lineCap: 'round' }));
            g.add(new Konva.Circle({ x: c.x, y: c.y0 - this._leadLen, radius: 3.4, fill: '#d8c870', stroke: '#908030', strokeWidth: 1 }));
            // 下引线 + 下触点（动触臂转轴）
            g.add(new Konva.Line({ points: [c.x, c.y1, c.x, c.y1 + this._leadLen], stroke: col, strokeWidth: 2.2, lineCap: 'round' }));
            g.add(new Konva.Circle({ x: c.x, y: c.y1 + this._leadLen, radius: 3.4, fill: '#d8c870', stroke: '#908030', strokeWidth: 1 }));
            // 触头编号
            g.add(new Konva.Text({
                x: c.x + 9, y: c.y0 - 6, text: this._nums[i] || String(i + 1), fontSize: 13,
                fontStyle: 'bold', fill: red ? '#e60c0c' : '#333', listening: false,
            }));
        });

        // 机械联动虚线：横贯本组动触臂 + 向下连到另一只 S10（同一根操作轴）
        const dash = { stroke: '#7c8a94', strokeWidth: 1.5, dash: [7, 5] };
        const xA = this._CONTACTS[0].x;
        const xD = this._CONTACTS[this._CONTACTS.length - 1].x;
        g.add(new Konva.Line({ points: [xA, this._midY, xD, this._midY], ...dash }));
        if (this._linkSpan > 0) {
            const xm = (xA + xD) / 2;
            g.add(new Konva.Line({ points: [xm, this._midY, xm, this._midY + this._linkSpan], ...dash }));
        }

        // 位号（符号左侧）
        if (this.label) {
            g.add(new Konva.Text({
                x: -38, y: this._midY - 9, text: this.label, fontSize: 14, fontStyle: 'bold',
                fill: '#333', listening: false,
                fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
            }));
        }
    }

    _createDynamicNodes() {
        this._blades = [];
        this._ghosts = [];
        this._dots = [];
        this._tips = [];
        this._CONTACTS.forEach((c, i) => {
            const redC = this._redContacts.indexOf(i + 1) >= 0;
            const ghost = new Konva.Line({
                points: [c.x, c.y1, c.x, c.y0], stroke: '#9aa0a0', strokeWidth: 1.4,
                dash: [5, 4], lineCap: 'round',
            });
            this._dynamicGroup.add(ghost);
            this._ghosts.push(ghost);

            const blade = new Konva.Line({
                points: [c.x, c.y1, c.x, c.y0], stroke: redC ? '#e60c0c' : '#222222', strokeWidth: 3.4, lineCap: 'round',
            });
            this._dynamicGroup.add(blade);
            this._blades.push(blade);

            // 动触点末端实心小圆
            const tip = new Konva.Circle({ x: c.x, y: c.y0, radius: 3, fill: redC ? '#e60c0c' : '#222222', listening: false });
            this._dynamicGroup.add(tip);
            (this._tips = this._tips || []).push(tip);

            const top = new Konva.Circle({ x: c.x, y: c.y0, radius: 4.4, stroke: redC ? '#e60c0c' : '#333', strokeWidth: 2.2, fill: '#ffffff' });
            const bot = new Konva.Circle({ x: c.x, y: c.y1, radius: 4.4, stroke: redC ? '#e60c0c' : '#333', strokeWidth: 2.2, fill: '#ffffff' });
            this._dynamicGroup.add(top);
            this._dynamicGroup.add(bot);
            this._dots.push({ top, bot });
        });
    }

    _bindInteraction() {
        const hit = this.addClickablePart('handle', 2, 0, this.W - 4, this.H);
        hit.on('click tap', () => this.toggle());
    }

    /** 按档位更新 4 个触臂：1 位 → 1、3 闭合；2 位 → 2、4 闭合 */
    _applyContacts() {
        const on1 = this._position === 1;
        this._closedContacts = [];
        this._CONTACTS.forEach((c, i) => {
            const odd = (i % 2 === 0);            // 1、3… 为常闭；2、4… 为常开
            if (odd === on1) this._closedContacts.push(i + 1);
        });
        if (!this._blades || !this._blades.length) return;

        this._CONTACTS.forEach((c, i) => {
            const n = i + 1;
            const closed = this._closedContacts.indexOf(n) >= 0;
            const ang = closed ? 0 : c.dir * 32;              // 断开：绕下端转轴张开 32°
            const rad = ang * Math.PI / 180;
            const len = c.y1 - c.y0;
            const bx = c.x + len * Math.sin(rad);
            const by = c.y1 - len * Math.cos(rad);
            this._blades[i].points([c.x, c.y1, bx, by]);
            if (this._tips && this._tips[i]) this._tips[i].position({ x: bx, y: by });
            this._ghosts[i].visible(!closed);
            this._ghosts[i].points([c.x, c.y1, c.x + (c.dir * len * Math.sin(32 * Math.PI / 180)), c.y1 - len * Math.cos(32 * Math.PI / 180)]);
            this._dots[i].top.fill(closed ? '#27ae60' : '#ffffff');
            this._dots[i].bot.fill(closed ? '#27ae60' : '#ffffff');
        });
        this.markDirty();
        this._refreshIfDirty();
    }

    // ══════════ 档位 ══════════
    getPosition() { return this._position; }

    setPosition(p) {
        const q = Number(p) === 2 ? 2 : 1;
        if (q === this._position) return;
        this._position = q;
        this._applyContacts();
        if (this.sys && this.sys.layer) this.sys.layer.batchDraw();
        this.group.fire('switchChange', { pos: q });
    }

    toggle() { this.setPosition(this._position === 1 ? 2 : 1); }

    /** 某个触头当前是否闭合（供工作流/求解器查询） */
    isClosed(n) {
        const k = Number(n);
        return this._closedContacts.indexOf(k) >= 0;
    }

    tick() { /* 无动画：档位切换即时生效 */ }
}
