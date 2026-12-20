import { BaseComponent } from './BaseComponent.js';

/**
 * 三通转换阀（ThreeWayChangeoverValve）—— 手动三通选择阀
 *
 * 用于在两条气压来源之间切换：
 *   · a 口：调压阀侧（默认选中，即默认转到调压阀那一端）
 *   · b 口：压力校验台侧
 *   · c 口：公共出口（接被测压力变送器气路接口）
 *
 * 符号遵循 `mimic-valve-symbols` 规范：三个顶点相交于阀芯中心的三角形
 * （尺寸统一 TRI_A / TRI_B，整体 ×K 放大），公共口三角常绿、当前选中的支路三角变绿，
 * 手柄枢轴在公共口反方向（右侧），绕枢轴 ±45° 指向在用支路。
 *
 * 端口（pipe）：
 *   c —— 左侧公共出口（去压力变送器）
 *   a —— 上侧调压阀入口（默认通路）
 *   b —— 下侧压力校验台入口
 *
 * 交互：点击阀体切换 a / b，状态存 this.sel（'a' | 'b'）。
 * 气路求解器（PneumaticSolver）按 sel 决定内部导通方向。
 */
const TRI_A = 13.5, TRI_B = 9.5;   // 平台阀门三角形统一尺寸
const K = 2.6;                     // 本工程放大倍数

/** 顶点在 (cx,cy)、基边中点距中心 a、基边半宽 b、指向角度 ang(度) 的三角形顶点 */
function _triPts(cx, cy, ang, a, b) {
    const r = ang * Math.PI / 180;
    const ux = Math.cos(r), uy = Math.sin(r);
    const px = -uy, py = ux;
    const bx = cx + ux * a, by = cy + uy * a;
    return [bx + px * b, by + py * b, bx - px * b, by - py * b, cx, cy];
}

export class ThreeWayChangeoverValve extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = 160;
        this.height = 160;
        this.type   = 'changeover3way';
        this.cache  = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, sel: this.sel };

        // 气路端口：c 公共出口（左）、a 调压阀侧（上）、b 校验台侧（下）
        this.addPort(this._cx - this._A, this._cy, 'c', 'pipe');
        this.addPort(this._cx, this._cy - this._A, 'a', 'pipe', 'in');
        this.addPort(this._cx, this._cy + this._A, 'b', 'pipe', 'in');
    }

    // ═══════════════════════════════════════════════════════
    // 几何 / 参数
    // ═══════════════════════════════════════════════════════

    _recalcGeometry() {
        this._A = TRI_A * K;
        this._B = TRI_B * K;
        this._cx = 72;
        this._cy = 84;
    }

    _initParameters(config) {
        // 默认转到调压阀那一端（a）
        this.sel = (config && config.sel === 'b') ? 'b' : 'a';
        // 组件整体旋转角度（顺时针为正），用于让名称标注在旋转后仍保持正向可读
        const raw = (config && config.rotation) || 0;
        this._rot = ((raw % 360) + 360) % 360;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._syncVisuals();
    }

    // ═══════════════════════════════════════════════════════
    // 静态部件（阀体三角底座、标注）
    // ═══════════════════════════════════════════════════════

    _drawStaticParts() {
        // 标题与支路名称
        const mkLabel = (text, x, y, width, opt = {}) => {
            const t = new Konva.Text({
                x, y, width, height: 16, text,
                fontSize: 11, fontStyle: 'bold',
                fill: opt.fill || '#0b6fb8',
                align: opt.align || 'left',
                rotation: opt.rotation || 0,
            });
            this._staticGroup.add(t);
            return t;
        };
        if (this._rot === 90) {
            // 顺时针旋转 90° 后：abs 偏移 (ax, ay) → 本地 (x = ay, y = -ax)，
            // 标注自身反向旋转 -90°（净旋转 0°，画面上保持水平可读且不压管线）
            const up = (text, ax, ay, width, opt) => mkLabel(text, ay, -ax, width, { ...opt, rotation: -90 });
            up('三通转换阀', -198.9, 102.0, 64, { fill: '#1a5276' });
            up('调压阀侧', -36.9, 56.9, 54, {});
            up('校验台侧', -200.9, 58.9, 54, {});
        } else {
            mkLabel('三通转换阀', 0, 136, 62, { fill: '#1a5276' });
            mkLabel('调压阀侧', 6, 30, 54, { align: 'right' });
            mkLabel('校验台侧', this._cx + 12, 124, 60, {});
        }

        // 阀芯引线（中心 → 手柄枢轴，静态）
        const pvx = this._cx + this._A + 8;
        this._staticGroup.add(new Konva.Line({
            points: [this._cx, this._cy, pvx, this._cy],
            stroke: '#333333', strokeWidth: 2.2, lineCap: 'round',
        }));
    }

    // ═══════════════════════════════════════════════════════
    // 动态节点（三个三角 + 手柄，位于动态层，随状态着色/转动）
    // ═══════════════════════════════════════════════════════

    _createDynamicNodes() {
        const mkTri = (ang) => {
            const n = new Konva.Line({
                points: _triPts(this._cx, this._cy, ang, this._A, this._B),
                closed: true, fill: '#ffffff',
                stroke: '#333333', strokeWidth: 2.2, lineJoin: 'round',
            });
            this._dynamicGroup.add(n);
            return n;
        };

        // 公共口（左 180°）、调压阀支路（上 270°）、校验台支路（下 90°）
        this._tri = {
            c: mkTri(180),
            a: mkTri(270),
            b: mkTri(90),
        };

        // 手柄：枢轴在公共口反方向（右）
        const pvx = this._cx + this._A + 8;
        const hg = new Konva.Group({ x: pvx, y: this._cy });
        hg.add(new Konva.Line({
            points: [0, 0, 26, 0],
            stroke: '#333333', strokeWidth: 3.4, lineCap: 'round',
        }));
        // 端部 T 形握条
        hg.add(new Konva.Line({
            points: [26, -8, 26, 8],
            stroke: '#333333', strokeWidth: 3.8, lineCap: 'round',
        }));
        // 握杆端小圆头
        hg.add(new Konva.Circle({
            x: 26, y: 0, radius: 5.2,
            fill: '#2c3e50', stroke: '#111111', strokeWidth: 1.2,
        }));
        this._dynamicGroup.add(hg);
        this._handle = hg;
    }

    /** 按当前选位刷新三角着色与手柄角度 */
    _syncVisuals() {
        const sel = this.sel;
        if (this._tri) {
            this._tri.a.fill(sel === 'a' ? '#2ecc40' : '#ffffff');
            this._tri.b.fill(sel === 'b' ? '#2ecc40' : '#ffffff');
            this._tri.c.fill('#2ecc40');                 // 公共口常通（绿）
        }
        if (this._handle) {
            // 指向在用支路：a（上方）→ -45°，b（下方）→ +45°
            this._handle.rotation(sel === 'a' ? -45 : 45);
        }
        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    // ═══════════════════════════════════════════════════════
    // 交互
    // ═══════════════════════════════════════════════════════

    _bindInteraction() {
        const hit = this.addClickablePart('valve', 32, 46, 104, 78);
        this._killPartBg(hit);
        hit.on('click tap', (e) => {
            e.cancelBubble = true;
            this.toggle();
        });
    }

    /** 取消 addClickablePart 自带的 3% 绿底（白底画布上会显成淡绿方块） */
    _killPartBg(hit) {
        try {
            const g = hit && hit.getParent && hit.getParent();
            const bg = g && g.getChildren && g.getChildren()[0];
            if (bg) { if (bg.fill) bg.fill('rgba(0,0,0,0)'); bg.visible(false); }
        } catch (e) { /* ignore */ }
    }

    /** 切换选位：调压阀侧（a）⇄ 校验台侧（b） */
    toggle() {
        this.sel = (this.sel === 'a') ? 'b' : 'a';
        this.config = { ...this.config, sel: this.sel };
        this._syncVisuals();
        this._tip(this.sel === 'a'
            ? '三通转换阀转到调压阀侧：气源经调压阀送压力变送器'
            : '三通转换阀转到压力校验台侧：校验台输出送压力变送器');
        return this.sel;
    }

    /** 程序化选位（'a' 调压阀侧 / 'b' 校验台侧） */
    setSelected(sel) {
        const next = (sel === 'b') ? 'b' : 'a';
        if (next !== this.sel) { this.sel = next; this.config = { ...this.config, sel: this.sel }; }
        this._syncVisuals();
        return this.sel;
    }

    getSelected() { return this.sel; }

    getValue() { return this.sel; }

    _tip(msg) {
        if (this.sys && typeof this.sys.showFloatingTip === 'function') {
            this.sys.showFloatingTip(msg, 2200);
        }
    }

    // ═══════════════════════════════════════════════════════
    // 配置
    // ═══════════════════════════════════════════════════════

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
            {
                label: '默认选位', key: 'sel', type: 'select',
                options: [
                    { label: '调压阀侧（默认）', value: 'a' },
                    { label: '压力校验台侧', value: 'b' },
                ],
            },
        ];
    }

    onConfigUpdate(newConfig) {
        if (newConfig.id) this.id = newConfig.id;
        if (newConfig.sel !== undefined) this.sel = (newConfig.sel === 'b') ? 'b' : 'a';
        this.config = { id: this.id, sel: this.sel };
        this._syncVisuals();
    }

    destroy() {
        super.destroy?.();
    }
}
