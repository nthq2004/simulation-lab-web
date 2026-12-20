import { BaseComponent } from './BaseComponent.js';

/**
 * RealPT100 — 实物风格 PT100 铂电阻传感器组件
 *
 * 说明：
 * - 提供 PT100 的真实外观模型并保存 `temp`、`currentResistance`、`isOpen`/`isShort` 等状态；
 * - 支持 `r0` 扩展（PT1000）与绘制交互，视觉元素加入静态缓存以提升性能。
 */
export class RealPT100 extends BaseComponent {
    /**
     * @param {Object} config - 配置参数
     * @param {number} config.scale - 缩放比例 (默认 1)
     * @param {number} config.r0 - 0°C 时的基准电阻 (默认 100)
     * @param {Object} sys - 系统引用
     */
    constructor(config, sys) {
        super(config, sys);

        this._initGroups();
        // ===== 参数配置 =====
        this.scale = 1.2;
        this.r0 = config.r0 || 100; // 支持 PT1000 扩展
        this.alpha = 0.3851;        // 铂电阻温度系数
        
        // 核心状态
        this.type = 'resistor';
        this.special = 'pt100';
        this.cache = 'fixed'; // 用于静态缓存的特殊标识

        this.temp = 20;
        this.currentResistance = this.r0;
        this.isOpen = false;
        this.isShort = false;

        // 随机测量误差（可选，配置 randomError: true 启用）：
        // 每次（重新）生成一个 0.1%~0.3% 的正向误差，叠加在阻值上，
        // 供「用标准铂电阻温度计校对」流程观察被测传感器示值与标准值的偏差。
        this.errMinPct = (config && typeof config.errMinPct === 'number') ? config.errMinPct : 0.1;
        this.errMaxPct = (config && typeof config.errMaxPct === 'number') ? config.errMaxPct : 0.3;
        this.randomError = !!(config && config.randomError);
        this._errPct = 0;
        this._errAtTemp = null;     // 上次随机取误差时的温度（温度每变化 0.8℃ 以上重新随机）
        if (this.randomError) { this._rollError(); this._errAtTemp = this.temp; }

        // 标准基准尺寸 (用于缩放计算)
        this.baseW = 120;
        this.baseH = 80;

        // ===== 初始化绘制 =====
        this._drawSensorModel();
        this._createTailPorts();
        this._setupInteractions();
        this._registerParts();
        this.group.rotation(90);
    }

    /**
     * 注册可识别部件：探头（指向插入水槽的操作）与尾部三根引线端子。
     * 坐标为组件本地坐标，getClickablePartCenter 会自动计入 rotation(90)/scale。
     */
    _registerParts() {
        const s = this.scale;
        this.addClickablePart('probe', 40 * s, -6 * s, 70 * s, 12 * s);
        this.addClickablePart('tail', -66 * s, 6 * s, 20 * s, 75 * s);
    }

    /**
     * 绘制传感器实物模型
     */
    _drawSensorModel() {
        const s = this.scale;
        
        // 1. 不锈钢探棒 (右侧前端，无端口)
        this.probe = new Konva.Rect({
            x: 40 * s, y: -5 * s, 
            width: 70 * s, height: 10 * s,
            fillLinearGradientStartPoint: { x: 0, y: -3 * s },
            fillLinearGradientEndPoint: { x: 0, y: 3 * s },
            fillLinearGradientColorStops: [0, '#bdc3c7', 0.5, '#ffffff', 1, '#95a5a6'],
            cornerRadius: [0, 3 * s, 3 * s, 0]
        });

        // 2. 六角安装螺母与螺纹
        const hexNut = new Konva.Rect({
            x: 30 * s, y: -10 * s, width: 10 * s, height: 20 * s,
            fill: '#7f8c8d', stroke: '#2c3e50', strokeWidth: 1 * s, cornerRadius: 1 * s
        });

        // 3. 柔性金属屏蔽线 (尾部连接部分)
        const wirePath = new Konva.Line({
            points: [
                30 * s, 0,
                10 * s, 0,
                0, 10 * s,
                -10 * s, 30 * s,
                -30 * s, 40 * s
            ],
            stroke: '#bdc3c7',
            strokeWidth: 5 * s,
            tension: 0.5,
            shadowBlur: 2 * s,
            shadowColor: '#000'
        });

        // 4. 三线制分线头 (尾端)
        const tailY = 40 * s;
        const tailX = -30 * s;
        
        // 绘制三根彩色引线 (红、蓝、蓝)
        const colors = ['#e74c3c', '#3498db', '#3498db'];
        colors.forEach((color, i) => {
            const offset = (i - 1) * 30 * s;
            this._staticGroup.add(new Konva.Line({
                points: [tailX, tailY, tailX - 20 * s, tailY + offset],
                stroke: color,
                strokeWidth: 4 * s
            }));
            
            // 绘制末端冷压端子
            this._staticGroup.add(new Konva.Rect({
                x: tailX - 36 * s, y: tailY + offset - 5 * s,
                width: 20 * s, height: 10 * s,
                fill: '#bdc3c7', stroke: '#7f8c8d', strokeWidth: 0.5 * s
            }));
        });

        this._interactGroup.add(wirePath, hexNut, this.probe);

        // 故障指示（断路/短路时探棒描红并标注）— 动态层，随故障状态显隐
        this.faultMark = new Konva.Rect({
            x: 38 * s, y: -7 * s, width: 74 * s, height: 14 * s,
            stroke: '#e74c3c', strokeWidth: 2.5, cornerRadius: 2,
            visible: false, listening: false,
        });
        this.faultText = new Konva.Text({
            x: 40 * s, y: -20 * s, rotation: -90, width: 80,
            text: '', fontSize: 12, fontStyle: 'bold', fill: '#e74c3c',
            listening: false,
        });
        this._dynamicGroup.add(this.faultMark, this.faultText);

        // 5. 数据文本（组件整体旋转 90°，文字再回转 -90° 保持水平可读）
        this.resText = new Konva.Text({
            x: -40 * s, y: -15 * s,
            rotation: -90,
            text: `PT 100`,
            fontSize: 12 * s,
            fontStyle: 'bold',
            fill: '#2c3e50',
            align: 'center'
        });
        this._staticGroup.add(this.resText);
    }

    /**
     * 在尾端引出 3 个电气接口
     */
    _createTailPorts() {
        const s = this.scale;
        const tailX = -56 * s; // 接口相对于组件中心的位置
        const tailY = 40 * s;
        
        // 三线制接口：L (Line), R (Return), T (Third/Compensation)
        this.addPort(tailX, tailY - 30 * s, 'l', 'wire','p'); // 红色线
        this.addPort(tailX, tailY, 't', 'wire');       // 蓝色线1
        this.addPort(tailX, tailY + 30 * s, 'r', 'wire'); // 蓝色线2
    }

    /**
     * 更新物理电阻值
     * @param {number} temp - 输入温度
     */
    update(temp) {
        // 计算标准电阻
        this.temp = temp;
        let res = this.r0 + this.alpha * temp;

        // 随机测量误差：阻值叠加 (1 + err%) —— 误差 0.1%~0.3%。
        // 每个校准点（温度稳定时）独立随机取一个误差：温度每变化 0.8℃ 以上重新随机，
        // 因此 20/40/60/80/100℃ 各点的偏差各不相同，体现"随机"效果；温度稳定时读数保持稳定。
        if (this.randomError && !this.isOpen && !this.isShort) {
            if (this._errAtTemp === null || Math.abs(temp - this._errAtTemp) > 0.8) {
                this._errAtTemp = temp;
                this._rollError();
            }
            if (this._errPct) res *= (1 + this._errPct / 100);
        }

        // 故障逻辑
        if (this.isOpen) res = 1e9;
        if (this.isShort) res = 0.01;

        this.currentResistance = res;
        this._updateFaultMark();
    }

    /** 内部：只随机生成误差数值（0.1%~0.3%），不触发 update */
    _rollError() {
        if (!this.randomError) { this._errPct = 0; return 0; }
        const lo = Math.min(this.errMinPct, this.errMaxPct);
        const hi = Math.max(this.errMinPct, this.errMaxPct);
        this._errPct = lo + Math.random() * (hi - lo);
        return this._errPct;
    }

    /** 重新随机生成测量误差（0.1%~0.3%），返回新误差百分数 */
    rerollError() {
        this._rollError();
        this._errAtTemp = this.temp;
        this.update(this.temp);
        return this._errPct;
    }

    /** 当前测量误差（百分数，如 0.237 表示 +0.237%） */
    get errorPct() { return this._errPct; }

    /** 由实际阻值换算的测量温度（℃，与校验仪 RTD 档同一线性换算） */
    getMeasuredTemp() {
        return (this.currentResistance - this.r0) / this.alpha;
    }

    /** 故障指示：断路（O.L）/ 短路（≈0Ω）时探棒描红并标注 */
    _updateFaultMark() {
        if (!this.faultMark) return;
        const bad = !!(this.isOpen || this.isShort);
        this.faultMark.visible(bad);
        this.faultText.text(this.isOpen ? '断路' : (this.isShort ? '短路' : ''));
        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    /** 设置断路故障（供故障设置界面调用） */
    setOpenFault(on) {
        this.isOpen = !!on;
        this.update(this.temp);
    }

    /** 设置短路故障（供故障设置界面调用） */
    setShortFault(on) {
        this.isShort = !!on;
        this.update(this.temp);
    }

    _setupInteractions() {
        this.probe.on('dblclick', (e) => {
            e.cancelBubble = true;
            this.isOpen = false;
            this.isShort = false;
            this.update(this.temp);
        });
    }

    destroy() {
        super.destroy?.();
    }
}
