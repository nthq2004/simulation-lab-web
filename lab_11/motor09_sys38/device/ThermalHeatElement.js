import { BaseComponent } from '../components/BaseComponent.js';
import { ThermalRelayDevice } from './ThermalRelayDevice.js';

/**
 * ThermalHeatElement — 热继电器发热元件（复合设备驱动元件）
 *
 * ═══ 渲染优化原则 ═══════════════════════════════════════════
 *  1. 动态元素（发热丝颜色、过热红晕）全部 in-place 更新
 *  2. 消除所有 shadow 属性
 *  3. 静态部件（外框、发热丝符号、标签）仅 init 时缓存
 * ═══════════════════════════════════════════════════════════
 *
 * ── 界面（三相热元件）───────────────────────────────────────
 *  上方 3 个电气端口 L1/L2/L3，下方 3 个端口 T1/T2/T3。
 *  每相中间是发热元件符号（折叠发热丝）：
 *    端口 → 直下 → 右折 → 下 → 左折 → 直下到下方端口
 *  过载时发热丝由铜色渐变至红热，脱扣后高亮。
 *
 * ── 数据流 ──────────────────────────────────────────────────
 *  getValue() → MNA stamp（3× 0.01Ω 注入）
 *    → tick() 短窗口滑动 RMS 采集三相电流 → deviceRef.setCurrent(max)
 *    → ThermalRelayDevice.preUpdate() 热积累 → tripped 状态
 *
 * ── 交互（试验/复位二合一）──────────────────────────────────
 *  未脱扣：点击 = 手动试验脱扣（TEST）
 *  已脱扣且过载消失：点击 = 复位（RESET）
 *
 * ── 端口 ─────────────────────────────────────────────────────
 *  l1/l2/l3 — 进线（顶部）
 *  t1/t2/t3 — 出线（底部，'p' 极性）
 */
export class ThermalHeatElement extends BaseComponent {
    static DeviceClass = ThermalRelayDevice;

    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(120, config.width  || 160);
        this.height = Math.max(90, config.height || 130);

        this.type  = 'ThermalRelayDevice';
        this.special = 'heatelement';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            deviceid:        config.deviceid,
            label:           this.label,
            ratedCurrent:    this.ratedCurrent,
            tripClass:       this.tripClass,
            phaseResistance: this._phaseResistance,
        };

        // ── 端口 ─────────────────────────────────
        this._poleData.forEach((p, i) => {
            this.addPort(p.cx, 2, ['l1', 'l2', 'l3'][i], 'wire');
            this.addPort(p.cx, this.height - 2, ['t1', 't2', 't3'][i], 'wire', 'p');
        });
    }

    _recalcGeometry() {
        const W = this.width, H = this.height;
        const margin = 15;
        const slotW = (W - margin * 2) / 3;

        this._poleData = Array.from({ length: 3 }, (_, i) => ({
            cx: 10 + (i + 0.5) * slotW,
            color: ['#e03030', '#20a030', '#2050e0'][i],
        }));

        // 发热丝折叠路径（相对每相中心列）——折叠高度为原 1/3，居中
        this._foldOffX = Math.max(10, slotW * 0.28);
        this._foldY1 = H * 0.42;
        this._foldY2 = H * 0.54;

        this._termR = Math.max(3.5, W * 0.014);
    }

    _initParameters(config) {
        this.label         = config.label        || 'FR';
        this.ratedCurrent  = config.ratedCurrent !== undefined ? config.ratedCurrent : 9;
        this.tripClass     = config.tripClass    !== undefined ? config.tripClass    : 10;
        // 不动作区（× 整定电流）：ratio ≤ 此值不累积热量（对应 IEC "1.05In 不动作"）
        this.noTripRatio   = config.noTripRatio  !== undefined ? config.noTripRatio  : 1.1;
        this.function      = config.function     || '热继电器';

        this._phaseResistance = config.phaseResistance !== undefined ? config.phaseResistance : 0.01;
        // 双金属片最小动作时间（s）：热惯性的体现。电流再大也不会快于此时间脱扣，
        // 保证短路电流由上级断路器先切断时热继电器来不及动作（见 ThermalRelayDevice.preUpdate）。
        this.minTripTime = config.minTripTime !== undefined ? config.minTripTime : (this.tripClass / 10);
        // 自动复位延时（s）：脱扣后双金属片冷却、触点自动复位的时间，默认 10s。
        this.autoResetDelay = config.autoResetDelay !== undefined ? config.autoResetDelay : 10;
        // 手动复位：取消冷却后的自动复位，必须按「复位」按钮
        this.manualReset = config.manualReset !== undefined ? !!config.manualReset : false;

        // 每相滑动 RMS 缓冲区。窗口必须覆盖足够多的工频周期才能得到真实有效值：
        // 20fps 采样 50Hz（每帧 2.5 个周期）时，短窗估计方差极大，实测窗口
        // 3帧→报 105.7A、10帧→98.5A、25帧→77.5A（真值≈79A），故默认取 25 帧(1.25s)。
        // 代价：短路被上级断路器切断后，陈旧大电流读数会多滞留 ~1.25s；因热继电器
        // 最小动作时间 ~4s 且热积累为积分式，影响很小。
        this._rmsWindow = config.rmsWindow !== undefined ? Math.max(1, config.rmsWindow) : 25;
        this._iBuf     = [new Array(this._rmsWindow).fill(0), new Array(this._rmsWindow).fill(0), new Array(this._rmsWindow).fill(0)];
        this._iBufSum  = [0, 0, 0];
        this._iBufIdx  = 0;
        this._iBufCount = 1;
        this._phaseCurrents = [0, 0, 0];
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    // ═══════════════════════════════════════════
    // 静态部件
    // ═══════════════════════════════════════════

    _drawStaticParts() {
        this._drawFrame();
        this._drawHeatSymbols();
        this._drawPanelLabel();
    }

    _drawFrame() {
        const W = this.width, H = this.height;
        const f = { x: 2, y: 2, w: W - 4, h: H - 4, rx: 6 };

        this._staticGroup.add(new Konva.Rect({
            x: f.x, y: f.y, width: f.w, height: f.h,
            fill: '#f2efe8', stroke: '#c8b8a0', strokeWidth: 1.5, cornerRadius: f.rx,
        }));

    }

    /** 每相发热元件符号：上端口 → 直下 → 右 → 下 → 左 → 直下到下端口 */
    _drawHeatSymbols() {
        const H = this.height;
        const fs = Math.max(13, this.width * 0.017);
        const WIRE = '#c89020';

        this._poleData.forEach((p, i) => {
            const cx = p.cx;
            const foldX = cx + this._foldOffX;
            const y1 = this._foldY1;
            const y2 = this._foldY2;

            // 上端口引出线（直下）
            this._staticGroup.add(new Konva.Line({
                points: [cx, 2, cx, y1],
                stroke: WIRE, strokeWidth: 2.2, lineCap: 'round',
            }));
            // 发热丝折叠（右→下→左）
            this._staticGroup.add(new Konva.Line({
                points: [cx, y1, foldX, y1, foldX, y2, cx, y2],
                stroke: WIRE, strokeWidth: 2.6, lineCap: 'round', lineJoin: 'round',
            }));
            // 下端口引出线（直下）
            this._staticGroup.add(new Konva.Line({
                points: [cx, y2, cx, H - 2],
                stroke: WIRE, strokeWidth: 2.2, lineCap: 'round',
            }));

            // 标签 L1/L2/L3 与 T1/T2/T3
            this._staticGroup.add(new Konva.Text({
                x: cx - 18, y: 8,
                text: ['L1', 'L2', 'L3'][i], fontSize: fs, fontStyle: 'bold', fill: p.color,
            }));
            this._staticGroup.add(new Konva.Text({
                x: cx - 18, y: H - fs - 8,
                text: ['T1', 'T2', 'T3'][i], fontSize: fs, fontStyle: 'bold', fill: p.color,
            }));
        });
    }

    _drawPanelLabel() {
        const fs = Math.max(16, this.width * 0.028);
        this._staticGroup.add(new Konva.Text({
            x: this.width - 30, y: (this.height - fs) / 4,
            text: this.label,
            fontSize: fs, fontStyle: 'bold', fill: '#a06020',
        }));
    }

    // ═══════════════════════════════════════════
    // 动态层
    // ═══════════════════════════════════════════

    _createDynamicNodes() {
        // 每相折叠发热丝的动态副本（用于过热变色，覆盖在静态丝之上）
        this._foldLines = this._poleData.map(p => {
            const cx = p.cx;
            const foldX = cx + this._foldOffX;
            const line = new Konva.Line({
                points: [cx, this._foldY1, foldX, this._foldY1, foldX, this._foldY2, cx, this._foldY2],
                stroke: 'rgba(255,120,0,0)', strokeWidth: 2.6,
                lineCap: 'round', lineJoin: 'round',
                listening: false,
            });
            this._dynamicGroup.add(line);
            return line;
        });

        // 过热红晕（围绕发热丝区域）
        const W = this.width, H = this.height;
        this._glow = new Konva.Rect({
            x: 6, y: this._foldY1 - 6,
            width: W - 12, height: (this._foldY2 - this._foldY1) + 12,
            cornerRadius: 8, fill: 'rgba(255,60,0,0)',
            listening: false,
        });
        this._dynamicGroup.add(this._glow);

        // 状态文字（试验/复位提示，TRIP 状态显示）
        this._statusText = new Konva.Text({
            x: -26, y: this._foldY1 + (this._foldY2 - this._foldY1) / 2 - 26,
            width: W,
            text: 'TRIP', fontSize: 14, fontStyle: 'bold',
            fill: '#e01010', align: 'center', visible: false,
            listening: false,
        });
        this._dynamicGroup.add(this._statusText);

        // 手动复位按钮（脱扣后出现）
        this._resetBtn = new Konva.Group({ x: this.width + 8, y: this._foldY1, visible: false });
        this._resetBtn.add(new Konva.Rect({
            x: 0, y: 0, width: 52, height: 26, cornerRadius: 5,
            fill: '#eef3f7', stroke: '#3d4a55', strokeWidth: 1.8,
        }));
        this._resetBtn.add(new Konva.Text({
            x: 0, y: 6, width: 52, text: '复位', fontSize: 13, fontStyle: 'bold',
            fill: '#1b6fa8', align: 'center', listening: false,
        }));
        this._dynamicGroup.add(this._resetBtn);
    }

    // ═══════════════════════════════════════════
    // 交互（试验/复位二合一）
    // ═══════════════════════════════════════════

    _bindInteraction() {
        const hitArea = new Konva.Rect({
            x: 0, y: 0, width: this.width, height: this.height,
            fill: 'transparent',
        });
        hitArea.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
        hitArea.on('mouseleave', () => { document.body.style.cursor = 'default'; });
        this._interactGroup.add(hitArea);

        const resetHit = this.addClickablePart('reset', this.width + 8, this._foldY1, 52, 26);
        resetHit.on('click tap', () => {
            const dev = this.deviceRef;
            if (!dev) return;
            if (dev.getManualTrip && dev.getManualTrip()) dev.setManualTrip(false);
            dev.requestReset();
            this._updateVisual();
        });
    }

    showContextMenu(evt) {
        const oldMenu = document.getElementById('comp-context-menu');
        if (oldMenu) oldMenu.remove();

        const menu = document.createElement('div');
        menu.id = 'comp-context-menu';
        menu.style = `position: fixed; top: ${evt.clientY}px; left: ${evt.clientX}px;
            background: white; border: 1px solid #ccc; border-radius: 4px;
            box-shadow: 2px 2px 10px rgba(0,0,0,0.2); z-index: 10000;
            padding: 5px 0; min-width: 120px; font-family: sans-serif; font-size: 14px;`;

        const createItem = (label, onClick) => {
            const item = document.createElement('div');
            item.innerText = label;
            item.style = 'padding: 8px 15px; cursor: pointer; transition: background 0.2s;';
            item.onmouseenter = () => item.style.background = '#f0f0f0';
            item.onmouseleave = () => item.style.background = 'transparent';
            item.onclick = () => { onClick(); menu.remove(); };
            return item;
        };

        menu.appendChild(createItem('向右旋转 90°', () => this.rotate(90)));
        menu.appendChild(createItem('向左旋转 90°', () => this.rotate(-90)));
        menu.appendChild(createItem('参数设置', () => this.showConfigDialog()));

        const dev = this.deviceRef;
        if (dev) {
            if (dev.isTripped()) {
                menu.appendChild(createItem('复位', () => {
                    if (dev.getManualTrip()) {
                        dev.setManualTrip(false);
                        dev.requestReset();
                    } else {
                        dev.requestReset();
                    }
                }));
            } else {
                menu.appendChild(createItem('模拟脱扣', () => {
                    dev.setManualTrip(!dev.getManualTrip());
                }));
            }
        }

        this.sys.container.appendChild(menu);
        const closeMenu = () => { menu.remove(); window.removeEventListener('click', closeMenu); };
        window.addEventListener('click', closeMenu);
    }

    // ═══════════════════════════════════════════
    // 电流采集与动态更新
    // ═══════════════════════════════════════════

    _sampleCurrents() {
        const R = this._phaseResistance || 0.01;
        if (!this.sys.getVoltageBetween) return;

        const idx = this._iBufIdx;
        for (let i = 0; i < 3; i++) {
            const v = this.sys.getVoltageBetween(`${this.id}_wire_l${i + 1}`, `${this.id}_wire_t${i + 1}`);
            const ia = (v !== undefined && isFinite(v)) ? v / R : 0;
            const old = this._iBuf[i][idx];
            this._iBuf[i][idx] = ia * ia;
            this._iBufSum[i] += ia * ia - old;
        }
        this._iBufIdx = (this._iBufIdx + 1) % this._rmsWindow;
        if (this._iBufCount < this._rmsWindow) this._iBufCount++;

        // 取"三相平均"作为负载电流（平衡负载下即为真实相/线电流 RMS）；
        // 20fps 采 50Hz 时短窗 RMS 方差大，若再取三相最大值会系统性偏向峰值
        // （实测整定 75.9A、真实 79.3A 时，取最大相会报出 ~99A），故默认取平均。
        // 三相明显不平衡（缺相/单相运行）时回退为取最大相，保证保护灵敏度。
        let sumI = 0;
        for (let i = 0; i < 3; i++) {
            this._phaseCurrents[i] = Math.sqrt(this._iBufSum[i] / this._iBufCount);
            sumI += this._phaseCurrents[i];
        }
        let maxI = sumI / 3;
        const iMax = Math.max(this._phaseCurrents[0], this._phaseCurrents[1], this._phaseCurrents[2]);
        const iMin = Math.min(this._phaseCurrents[0], this._phaseCurrents[1], this._phaseCurrents[2]);
        if (iMax > 1 && iMin < iMax * 0.7) maxI = iMax;

        // ── 电动机缺相单相运行的过载电流近似 ──
        // 本仿真电机模型为三相等效，未含单相运行时的负序制动效应，缺相后健康两相
        // 电流反而偏小。实际单相运行时健康两相电流约为额定的 1.7~2.3 倍，此处按
        // 2.2×额定 计，使热继电器能按"过载"正确动作（而非依赖电机堵转电流）。
        const hasSinglePhasingMotor = this._hasSinglePhasingMotor();
        if (hasSinglePhasingMotor) {
            maxI = Math.max(maxI, this.ratedCurrent * 2.2);
        }

        if (this.deviceRef) {
            this.deviceRef.setCurrent(maxI);
            this.deviceRef.setRatedCurrent(this.ratedCurrent);
            this.deviceRef.setTripClass(this.tripClass);
            this.deviceRef.setNoTripRatio?.(this.noTripRatio);
            this.deviceRef.setMinTripTime(this.minTripTime);
            this.deviceRef.setAutoResetDelay(this.autoResetDelay);
            this.deviceRef.setManualReset?.(this.manualReset);
        }
    }

    /** 系统中是否存在"运行中缺相（单相运行）"的电机 */
    _hasSinglePhasingMotor() {
        const comps = this.sys?.comps;
        if (!comps) return false;
        for (const k in comps) {
            const c = comps[k];
            if (c && c.type === 'induction_motor' && c._phaseLost && Math.abs(c._omega_m) > 5) {
                return true;
            }
        }
        return false;
    }

    _updateVisual() {
        const dev = this.deviceRef;
        const heat = dev ? dev.getHeat() : 0;
        const tripped = dev ? dev.isTripped() : false;

        // 发热丝颜色：铜 → 橙 → 红（过热程度）
        const r = Math.round(200 + 55 * heat);
        const g = Math.round(144 - 124 * heat);
        const b = Math.round(32 - 32 * heat);
        const col = `rgba(${r},${g},${b},1)`;
        this._foldLines.forEach(l => l.stroke(col));

        // 红晕强度
        this._glow.fill(`rgba(255,60,0,${0.12 + heat * 0.22})`);
        this._glow.visible(heat > 0.05);

        // TRIP 指示
        this._statusText.visible(tripped);
        if (this._resetBtn) this._resetBtn.visible(tripped);
    }

    getValue() {
        return this._phaseResistance;
    }

    tick(dt) {
        this._sampleCurrents();
        this._updateVisual();
        this.markDirty();
        this._refreshIfDirty();
    }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text' },
            { label: '设备 ID (deviceid)', key: 'deviceid', type: 'text' },
            { label: '整定电流 (A)', key: 'ratedCurrent', type: 'number' },
            { label: '不动作区 (×整定)', key: 'noTripRatio', type: 'number' },
            { label: '脱扣等级', key: 'tripClass', type: 'number' },
            { label: '最小动作时间 (s)', key: 'minTripTime', type: 'number' },
            { label: '自动复位时间 (s)', key: 'autoResetDelay', type: 'number' },
            { label: '手动复位 (1=必须按按钮)', key: 'manualReset', type: 'number' },
            { label: '热元件电阻 (Ω)', key: 'phaseResistance', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.deviceid !== undefined) this.config.deviceid = cfg.deviceid;
        if (cfg.ratedCurrent !== undefined) this.ratedCurrent = parseFloat(cfg.ratedCurrent);
        if (cfg.noTripRatio !== undefined) this.noTripRatio = parseFloat(cfg.noTripRatio);
        if (cfg.tripClass !== undefined) this.tripClass = parseFloat(cfg.tripClass);
        if (cfg.minTripTime !== undefined) this.minTripTime = parseFloat(cfg.minTripTime);
        if (cfg.autoResetDelay !== undefined) this.autoResetDelay = parseFloat(cfg.autoResetDelay);
        if (cfg.manualReset !== undefined) this.manualReset = !!Number(cfg.manualReset);
        if (cfg.phaseResistance !== undefined) this._phaseResistance = parseFloat(cfg.phaseResistance);
        this.config = { ...this.config, ...cfg };
        this._staticGroup.destroyChildren();
        this._dynamicGroup.destroyChildren();
        this._drawStaticParts();
        this._createDynamicNodes();
        this._refreshCache();
    }

    destroy() { super.destroy?.(); }
}
