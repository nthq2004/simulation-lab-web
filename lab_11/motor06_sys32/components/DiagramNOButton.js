import { DiagramStartButton } from './DiagramStartButton.js';

/**
 * 常开按钮（NO 按钮）—— 可与其他按钮机械联动，表示「同一只按钮的两副触点」。
 *
 * 与 DiagramStartButton 的差异：
 *   1. 默认红色（用于「停止按钮 SB 的常开触点」等），可用 color 配置改色；
 *   2. 配置 linkTo（联动按钮的组件 id）后与该按钮**机械联动**：
 *        · 联动按钮被按下（如常闭停止按钮断开） → 本常开触点同步闭合；
 *        · 本触点被按下 → 联动按钮同步动作（真实复合按钮两只触点共用一套推杆）；
 *   3. 两符号之间画一条**机械联动虚线**（自动裁剪在两个符号的外框之间，不压在图形上）。
 *
 * 电路语义：type = 'PUSHBUTTON'、special = 'START-BTN'（NO 常开），
 * 按下时 getValue() 返回 0.01Ω（闭合）、松开 1e7Ω（断开），沿用现有求解器路径。
 */
export class DiagramNOButton extends DiagramStartButton {
    constructor(config, sys) {
        // 复合按钮多为「停止按钮的常开触点」→ 默认红色；可显式传 color 覆盖
        super({ ...config, color: config.color || '#e03030' }, sys);

        this.linkTo = config.linkTo || null;   // 联动按钮（组件 id）
        this._linkLine = null;                 // 机械联动虚线
        this._createLinkLine();
    }

    // ───────── 联动 ─────────

    _partner() {
        const sys = this.sys;
        if (!sys || !this.linkTo) return null;
        return (sys.comps && sys.comps[this.linkTo]) || null;
    }

    /** 只更新本触点的动作与外观（不反向驱动联动按钮） */
    _applyPressed(on) {
        const v = !!on;
        if (v === this._isPressed) return;
        this._isPressed = v;
        if (v) this._everPressed = true;
        const ang = v ? -5 : -22.5;
        this._curBladeAng = ang;
        this._bladeGroup.rotation(ang);
        this._updatePlunger();
        this.markDirty();
        this._refreshIfDirty();
    }

    /** 按下本触点 = 按下同一只按钮 → 联动按钮同步动作 */
    _coupleTo(v) {
        const p = this._partner();
        if (!p) return;
        if (typeof p.setPressedExternal === 'function') p.setPressedExternal(v);
        else p._isPressed = !!v;   // 兜底（联动对象未提供该方法时）
    }

    _bindInteraction() {
        super._bindInteraction();
        const hit = this._parts && this._parts.btn && this._parts.btn.node;
        if (!hit) return;
        // 与基类监听并行：本触点被按下 / 松开时，同步驱动联动按钮
        hit.on('mousedown touchstart', () => { this._everPressed = true; this._coupleTo(true); });
        hit.on('mouseup touchend', () => { this._coupleTo(false); });
        hit.on('mouseleave', () => { this._coupleTo(false); });
    }

    // ───────── 机械联动虚线 ─────────

    _createLinkLine() {
        this._linkLine = null;
        if (!this.linkTo) return;
        this._linkLine = new Konva.Line({
            points: [0, 0, 0, 0],
            stroke: '#c05050',
            strokeWidth: 1.6,
            dash: [6, 4],
            listening: false,
        });
        this._dynamicGroup.add(this._linkLine);
    }

    /** 求「从矩形内部一点 along dir 射出」时与矩形边界的交点 */
    _exitRect(rect, from, dir) {
        const { x, y, w, h } = rect;
        const tx = dir.x > 1e-6 ? (x + w - from.x) / dir.x
                 : (dir.x < -1e-6 ? (x - from.x) / dir.x : Infinity);
        const ty = dir.y > 1e-6 ? (y + h - from.y) / dir.y
                 : (dir.y < -1e-6 ? (y - from.y) / dir.y : Infinity);
        const t = Math.min(tx, ty);
        if (!isFinite(t) || t <= 0) return null;
        return { x: from.x + dir.x * t, y: from.y + dir.y * t };
    }

    /** 按两个符号的实时位置刷新虚线（拖动任一组件后仍正确） */
    _updateLinkLine(p) {
        const line = this._linkLine;
        if (!line) return;
        const grp = this.group;
        if (!grp || typeof grp.getAbsoluteTransform !== 'function') return;

        // 联动按钮的外框左上角（换算到本组件本地坐标）
        const inv = grp.getAbsoluteTransform().copy().invert();
        let origin;
        try {
            origin = inv.point(p.group.getAbsoluteTransform().point({ x: 0, y: 0 }));
        } catch (e) { return; }
        const prect = { x: origin.x, y: origin.y, w: p.width, h: p.height };
        const mrect = { x: 0, y: 0, w: this.width, h: this.height };

        const M = { x: mrect.w / 2, y: mrect.h / 2 };                       // 本符号中心
        const P = { x: prect.x + prect.w / 2, y: prect.y + prect.h / 2 };   // 联动符号中心
        const dx = P.x - M.x, dy = P.y - M.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1) { line.visible(false); return; }

        const a = this._exitRect(mrect, M, { x: dx / dist, y: dy / dist });      // 本框出口
        const b = this._exitRect(prect, P, { x: -dx / dist, y: -dy / dist });    // 对框入口
        if (!a || !b) { line.visible(false); return; }
        // 两端各留 5px 视觉空隙
        const ux = (b.x - a.x) / dist, uy = (b.y - a.y) / dist;
        const pts = [a.x + ux * 5, a.y + uy * 5, b.x - ux * 5, b.y - uy * 5];
        line.visible(true);
        const old = line.points();
        if (Math.abs(old[0] - pts[0]) > 0.4 || Math.abs(old[1] - pts[1]) > 0.4 ||
            Math.abs(old[2] - pts[2]) > 0.4 || Math.abs(old[3] - pts[3]) > 0.4) {
            line.points(pts);
        }
    }

    tick(dt) {
        const p = this._partner();
        if (!p) { if (this._linkLine) this._linkLine.visible(false); return; }
        // 联动按钮按下（含 _manualPressed 模拟按下）→ 本常开触点闭合
        const on = !!(p._isPressed || p._manualPressed);
        this._applyPressed(on);
        this._updateLinkLine(p);
    }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text' },
            { label: '联动按钮 ID', key: 'linkTo', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        super.onConfigUpdate(cfg);
        if (cfg.linkTo !== undefined) this.linkTo = cfg.linkTo || null;
        this._createLinkLine();   // 基类重建动态层时虚线会被销毁，这里重新挂上
    }
}
