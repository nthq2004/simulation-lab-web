import { DiagramStopButton } from './DiagramStopButton.js';

/**
 * 常闭按钮（NC 按钮）—— 可与其他按钮机械联动，表示「同一只按钮的两副触点」。
 *
 * 与 DiagramStopButton 的差异：
 *   1. 配置 linkTo（联动按钮的组件 id）后与该按钮**机械联动**：
 *        · 联动按钮（如常开起动按钮 SB2）被按下 → 本常闭触点同步断开；
 *        · 本触点被按下 → 联动按钮同步动作（真实复合按钮两只触点共用一套推杆）；
 *   2. 两符号之间可画一条**机械联动虚线**（自动裁剪在两个符号的外框之间，不压在图形上）：
 *      两符号相距 **< linkMaxDist（默认 300 px，设计坐标）** 时自动绘制；
 *      距离更远则隐藏，免得虚线横穿整张电路图。可用 showLink: true / false 强制显示或隐藏。
 *
 * 电路语义：沿用 DiagramStopButton —— 按下时 getValue() 返回 1e7Ω（断开）、松开 0.01Ω（闭合）。
 *
 * 配置项：
 *   linkTo      联动按钮的组件 id（如 'ss'）
 *   showLink    是否画联动虚线：true 强制画 / false 强制隐藏 / 不填 = 按距离自动
 *   linkMaxDist 自动判断的距离阈值（设计坐标 px），默认 300
 */
export class DiagramNCButton extends DiagramStopButton {
    constructor(config, sys) {
        super(config, sys);

        this.linkTo = config.linkTo || null;
        this.showLink = config.showLink;                     // undefined = 按距离自动
        this.linkMaxDist = config.linkMaxDist || 300;        // 设计坐标 px
        this._linkLine = null;
        this._createLinkLine();
    }

    // ───────── 联动 ─────────

    _partner() {
        const sys = this.sys;
        if (!sys || !this.linkTo) return null;
        return (sys.comps && sys.comps[this.linkTo]) || null;
    }

    /** 按下本触点 = 按下同一只按钮 → 联动按钮同步动作（只动画面，不反向轮询造成回环） */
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
        hit.on('mousedown touchstart', () => { this._coupleTo(true); });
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

    /** 画布把 1920×1080 设计坐标整体缩放贴到窗口；此处取回该缩放比，用于把像素距离换算成设计距离 */
    _designScale() {
        const st = this.group && this.group.getStage && this.group.getStage();
        if (!st) return 1;
        const s = Math.min(st.width() / 1920, st.height() / 1080);
        return (isFinite(s) && s > 0) ? s : 1;
    }

    /** 取某按钮「按钮帽（倒山字）底边中心」的本地坐标；对方未提供时按同一版式推算 */
    _capBottomOf(comp) {
        if (comp && typeof comp.getButtonCapBottomCenter === 'function') {
            return comp.getButtonCapBottomCenter();
        }
        const cx = (comp && comp._cx != null) ? comp._cx : (comp ? comp.width / 2 : 0);
        return { x: cx, y: (comp ? comp.height : 0) - 20 };
    }

    /** 按两个符号的实时位置刷新虚线（拖动任一组件后仍正确） */
    _updateLinkLine(p) {
        const line = this._linkLine;
        if (!line) return;
        const grp = this.group;
        if (!grp || typeof grp.getAbsoluteTransform !== 'function') return;
        if (this.showLink === false) { line.visible(false); return; }

        const inv = grp.getAbsoluteTransform().copy().invert();
        const myTr = grp.getAbsoluteTransform();
        const pTr = p.group.getAbsoluteTransform();
        // 虚线两端：各自的按钮帽（倒山字）底边中心
        const myCap = this._capBottomOf(this);
        const pCap = this._capBottomOf(p);
        let aAbs, bAbs;
        try {
            aAbs = myTr.point(myCap);
            bAbs = pTr.point(pCap);
        } catch (e) { return; }

        const dist = Math.hypot(bAbs.x - aAbs.x, bAbs.y - aAbs.y);   // 画布像素
        if (dist < 1) { line.visible(false); return; }
        // 未显式指定 showLink 时按距离自动判断：两按钮帽相距不到 linkMaxDist（设计坐标 px）才画虚线，
        // 免得虚线横穿整张电路图。dist 是画布像素，除以画布缩放比换算回设计坐标再比较。
        if (this.showLink !== true) {
            const dDesign = dist / this._designScale();
            if (dDesign > this.linkMaxDist) { line.visible(false); return; }
        }

        const b = inv.point(bAbs);                                  // 对方帽底中心换算到本组件本地坐标
        const pts = [myCap.x, myCap.y, b.x, b.y];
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
        // 联动按钮按下（含 _manualPressed 模拟按下）→ 本常闭触点断开
        const on = !!(p._isPressed || p._manualPressed);
        this.setPressedExternal(on);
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
