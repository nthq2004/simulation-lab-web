import { BaseComponent } from './BaseComponent.js';
import imgScan from '../images/ac20-pneumatic-full.png';

/**
 * 气动操纵系统原图（AC 20）—— 图片组件
 *
 *   · 尺寸 **1512 × 860**（原 1600 × 910，高 −50、宽等比缩小 0.945），放在气动操纵系统页之后的独立页；
 *   · 图片按 contain 居中铺在组件内（不拉伸变形）；
 *   · **滚轮缩放**：以鼠标指针为锚点，范围 ZOOM_MIN ~ ZOOM_MAX，每格 ×ZOOM_STEP；
 *   · **拖动平移**：整块可拖动（底板热区），缩放到任意倍率都能移着看；
 *   · **双击空白处复位为 100 %**（保持组件中心不动）；
 *   · 换图只需用同名文件覆盖 `images/ac20-pneumatic-full.png`（无需改代码）。
 */

const W = 1512;      // 高度 860 时按原比例（1600 × 860 / 910）取整
const H = 860;

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.09;

const C_BG = '#ffffff';

export class PneumaticScan extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = W;
        this.H = H;
        this.width = W;
        this.height = H;
        this.type = 'pneumatic_scan';
        // ⚠ 不能用 'fixed'：系统在建组件时就给 _staticGroup 建位图缓存，而图片是**异步加载**的，
        //    会永久缓存一张空白位图（图片永远不显示）；且放大后位图会糊。这里用 false（不缓存），
        //    图片由 Konva 直接按当前倍率绘制，缩放到 4 倍依然清晰。
        this.cache = false;

        this._initGroups();
        this._init();

        this.config = { id: this.id };
    }

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg && cfg.id) this.id = cfg.id;
        this.config = { ...this.config, ...cfg };
        this._redraw();
    }

    _redraw() {
        if (this.sys && this.sys.requestRedraw) this.sys.requestRedraw();
    }

    /** 本组件不弹浮动提示 */
    _tip() { /* 空实现 */ }

    _init() {
        this._drawStatic();
        this._addDragPlate();
        this._bindZoom();
    }

    // ═══════════════════════════════════════════════════════
    //  静态：背景 + 图片 + 标题条
    // ═══════════════════════════════════════════════════════
    _drawStatic() {
        const s = this._staticGroup;
        s.add(new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: C_BG, stroke: '#c8d2da', strokeWidth: 2, listening: false }));

        // 图片先放占位，加载完成后按原图比例贴入
        this._imgNode = new Konva.Image({ x: 0, y: 0, width: W, height: H, listening: false });
        s.add(this._imgNode);

        this._img = new Image();
        this._img.onload = () => {
            this._imgNode.image(this._img);
            this._fitImage(this._img.naturalWidth || this._img.width, this._img.naturalHeight || this._img.height);
            if (this.sys && this.sys.layer) this.sys.layer.batchDraw();
            this._redraw();
        };
        this._img.onerror = () => {
            s.add(new Konva.Text({
                x: 0, y: H / 2 - 12, width: W, align: 'center', fontSize: 18, fill: '#c40000',
                text: '气动操纵系统原图加载失败：images/ac20-pneumatic-full.png', listening: false,
            }));
        };
        this._img.src = imgScan;

        // 说明文字全部去掉：画面只留系统原图
    }

    /** 按原图比例 contain 居中 */
    _fitImage(iw, ih) {
        if (!iw || !ih) return;
        const k = Math.min(W / iw, H / ih);
        const w = iw * k, h = ih * k;
        this._imgNode.x((W - w) / 2);
        this._imgNode.y((H - h) / 2);
        this._imgNode.width(w);
        this._imgNode.height(h);
    }

    _addDragPlate() {
        const plate = new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: 'rgba(0,0,0,0.001)', listening: true });
        this._interactGroup.add(plate);
        plate.moveToBottom();
        this._dragPlate = plate;
    }

    // ═══════════════════════════════════════════════════════
    //  滚轮缩放（以指针为锚点）
    // ═══════════════════════════════════════════════════════
    _bindZoom() {
        this._zoom = 1;

        const apply = (target, ptr) => {
            const old = this._zoom || 1;
            const s2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, target));
            if (Math.abs(s2 - old) < 1e-4) return false;
            const rel = { x: (ptr.x - this.group.x()) / old, y: (ptr.y - this.group.y()) / old };
            this._zoom = s2;
            this.group.scale({ x: s2, y: s2 });
            this.group.position({ x: ptr.x - rel.x * s2, y: ptr.y - rel.y * s2 });
            this._redraw();
            return true;
        };

        this.group.on('wheel', (e) => {
            if (e.evt && e.evt.preventDefault) e.evt.preventDefault();
            e.cancelBubble = true;
            const stage = this.group.getStage();
            const ptr = stage && stage.getPointerPosition();
            if (!ptr) return;
            const f = (e.evt && e.evt.deltaY > 0) ? 1 / ZOOM_STEP : ZOOM_STEP;
            apply((this._zoom || 1) * f, ptr);
        });

        if (this._dragPlate) {
            this._dragPlate.on('dblclick dbltap', (e) => {
                e.cancelBubble = true;
                this.resetZoom();
            });
        }
    }

    /** 复位缩放为 100 %（保持组件中心不动） */
    resetZoom() {
        const old = this._zoom || 1;
        const cx = this.group.x() + (W * old) / 2;
        const cy = this.group.y() + (H * old) / 2;
        this._zoom = 1;
        this.group.scale({ x: 1, y: 1 });
        this.group.position({ x: cx - W / 2, y: cy - H / 2 });
        this._redraw();
    }

    /** 程序化设置缩放（1 = 100 %），以组件中心为锚点 */
    setZoom(z) {
        const old = this._zoom || 1;
        const cx = this.group.x() + (W * old) / 2;
        const cy = this.group.y() + (H * old) / 2;
        const s2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z || 1));
        this._zoom = s2;
        this.group.scale({ x: s2, y: s2 });
        this.group.position({ x: cx - (W * s2) / 2, y: cy - (H * s2) / 2 });
        this._redraw();
        return s2;
    }

    getZoom() { return this._zoom || 1; }

    /** 无动态内容（tick 由系统统一调用，这里什么都不用做） */
    tick() { }
}
