/**
 * GensetStartSolver — 船舶柴油发电机组（副机）起动与调速过程模型
 * ═══════════════════════════════════════════════════════════════════════════
 *  工程：副机起动和调速系统的功能测试（单页组件 GensetStartMimic）
 *
 *  一、起动联锁（8 个条件，全部满足才允许起动）
 *    ① 盘车机构脱开（DISENGAGED）
 *    ② 停机手柄在工作位（WORK，闭锁手柄未压下）
 *    ③ 安保已复位（无跳闸锁存）
 *    ④ 起动空气压力 > 2.0 MPa（20 bar）
 *    ⑤ 燃油压力 > 0.6 MPa（6 bar）
 *    ⑥ 调速器无故障
 *    ⑦ 断路器分闸
 *    ⑧ 柴油机转速低于发火转速（120 r/min）
 *
 *  二、起动执行链
 *    起动指令（机旁 / 遥控）→ 起动电磁阀得电 → 主起动阀打开（气动控制阀正常）
 *    → 空气分配器按发火顺序把起动空气送入各缸 → 曲轴转动 → 燃油投入 → 发火
 *    → 转速 > 200 r/min 时起动电磁阀断电（主起动阀关闭）→ 怠速 → 稳定运行
 *
 *  三、起动时序（互斥，同一时间只有一个状态灯亮）
 *    停止 → 准备好 → 起动 → 起动空气投入 → 曲轴转动 → 燃油投入 → 发火 → 怠速运行 → 稳定运行
 *    对应转速节点：0 s/0 → 5 s/30 → 10 s/120 → 15 s/200（起动空气带转段，额定 1500 r/min）
 *
 *  四、调速系统
 *    转速设定值（默认 1500 r/min）→ 电子调速器 → 油门拉杆 → 高压油泵齿条 → 燃油量
 *    刺破阀（PUNCTURE VALVE）：通入控制空气即泄放高压油泵燃油，机组立即停油停车
 *
 *  五、趋势记录：燃油量（%）与转速（r/min）各保留最近 3 min，0.5 s 采样一次
 *
 *  六、故障模拟（m.faults，可由「故障设置」界面注入 / 修复）
 *    · fuelFilter  燃油滤器脏堵：燃油入口压力逐渐降到约 3.6 bar（< 最低 6 bar）
 *                  → 联锁「燃油压力正常」不满足（不能起动）；起动中压力掉下来 →
 *                    约 12 s 判「燃油压力不足，不能发火」，直接输出起动失败（不重起）
 *    · solenoidOpen 起动电磁阀回路断线：电磁阀不得电 → 主起动阀打不开、起动空气不投入
 *                  → 曲轴不转动 → 约 4 s 判起动失败（不重起）
 *    · airLeak     主起动阀阀后管路泄漏：起动空气大量流失 → 曲轴只能转到约 95 r/min
 *                  → 停留在「曲轴转动」达不到发火转速 → 约 25 s 起动超时
 *                  → 直接输出起动失败（**不产生 3 次起动**）
 *    · gov         调速器故障：达到发火转速、进入「燃油投入」后喷油量失控（齿条回零）
 *                  → 转速又掉到发火转速以下 → 自动重新起动，**连续起动 3 次**后发出起动失败信号
 * ═══════════════════════════════════════════════════════════════════════════
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 向目标值逼近（每秒最多变化 rate） */
function approach(cur, target, dt, rate) {
    if (!(rate > 0)) return target;
    const d = target - cur;
    const step = rate * dt;
    if (Math.abs(d) <= step) return target;
    return cur + Math.sign(d) * step;
}

/** 发火转速（r/min）：低于此转速才允许起动 */
export const FIRE_SPEED = 120;

/** 起动转速时间节点：[时间 s, 转速 r/min] */
export const START_KNOTS = [[0, 0], [5, 30], [10, 120], [15, 200], [25, 600], [40, 1700], [48, 1800]];

/** 起动时序状态（互斥） */
export const SEQ_STEPS = ['STOP', 'READY', 'START', 'AIR', 'CRANK', 'FUEL', 'FIRE', 'IDLE', 'STABLE'];
export const SEQ_CN = {
    STOP: '停止', READY: '准备好', START: '起动', AIR: '起动空气投入', CRANK: '曲轴转动',
    FUEL: '燃油投入', FIRE: '发火', IDLE: '怠速运行', STABLE: '稳定运行',
};
export const SEQ_EN = {
    STOP: 'STOPPED', READY: 'READY', START: 'STARTING', AIR: 'START AIR ON', CRANK: 'CRANKING',
    FUEL: 'FUEL IN', FIRE: 'FIRING', IDLE: 'IDLE', STABLE: 'STABLE',
};

/** 起动联锁 8 个条件 */
export const START_CONDITIONS = [
    { key: 'turningGear', cn: '盘车机构脱开', en: 'TURNING GEAR DISENGAGED' },
    { key: 'blockHandle', cn: '停机手柄工作位', en: 'BLOCK HANDLE AT WORK' },
    { key: 'safety', cn: '安保已复位', en: 'SAFETY RESET' },
    { key: 'airPress', cn: '起动空气压力正常', en: 'START AIR PRESS.' },
    { key: 'fuelPress', cn: '燃油压力正常', en: 'FUEL OIL PRESS.' },
    { key: 'loPress', cn: '滑油压力正常', en: 'L.O. PRESS. OK' },
    { key: 'breaker', cn: '断路器分闸', en: 'BREAKER OPEN' },
    { key: 'engineSpeed', cn: '转速低于发火转速', en: 'ENGINE STOPPED' },
];

/** 趋势窗口（s）：燃油量 / 转速时间轴 60 s */
export const TREND_WINDOW = 60;

/** 发电机组满载功率（kW） */
export const GEN_FULL_KW = 1000;

/** 起动分段：① 30 % 起动油量 6 s → ② 设定 600 保持 10 s → ③ 怠速设定 1200 保持 15 s → ④ 稳定 1500 */
export const START_FUEL_PCT = 30;
export const START_FUEL_HOLD = 6;      // ① 起动油量维持 6 s
export const START_SPEED_1 = 600;      // ② 起动转速设定
export const START_SPEED_1_HOLD = 10;  // ② 维持 10 s
export const START_SPEED_2 = 1200;     // ③ 怠速转速设定
export const START_SPEED_2_HOLD = 15;  // ③ 维持 15 s
export const RATED_SPEED = 1500;       // ④ 稳定转速（与安保系统一致）

/** 电子调速器 PID 参数（误差单位 r/min，输出单位 % 喷油量） */
export const GOV_KP = 0.10;
export const GOV_KI = 0.02;
export const GOV_KD = 0.02;
/** 油门（喷油量）最大变化速率，%/s —— 限制油门变化不要太快 */
export const RACK_RATE = 10;

/** 有差调速：调差系数 5 %（满载时转速比设定值低 5 % ＝ 90 r/min，每 100 kW 降 9 r/min） */
export const GOV_DROOP_RATIO = 0.05;
export const GOV_DROOP = RATED_SPEED * GOV_DROOP_RATIO;   // 90 r/min

/** 燃油滤器脏堵后燃油入口压力只能建立的数值（bar，低于最低 6.0 bar） */
export const CLOG_FUEL_PRESS = 3.6;
/** 起动失败后自动重新起动的延时（s）与最多起动次数 */
export const START_RETRY_DELAY = 3;
export const START_ATTEMPT_MAX = 3;
/** 主起动阀阀后管路泄漏时曲轴能达到的最高转速（r/min，低于发火转速 120 → 无法投油） */
export const LEAK_CRANK_SPEED = 95;
/** 起动超时时间（s）：到时转速仍低于发火转速 → 起动失败 */
export const START_TIMEOUT = 25;

export function createStartModel() {
    return {
        clock: 0,
        mode: 'LOCAL',              // BLOCK / LOCAL / REMOTE
        turningGear: false,         // true = 盘车机构啮合
        blockHandle: false,         // true = 停机手柄压下（STOP 位）
        lampTest: false, _lampT: 0,

        safetyReset: true,          // 安保复位状态
        trips: { overspeed: false, loPress: false, htTemp: false, estop: false },
        emStopLatched: false,       // 紧急停车按钮自锁状态（true = 按钮陷下、指令保持）

        air: {
            press: 28.0, max: 30.0, min: 20.0,   // bar（min = 2.0 MPa）
            comp: false, compOn: true, valve: false,
        },
        fuel: {
            press: 6.5, pressSet: 6.5, minPress: 6.0,   // bar（minPress = 0.6 MPa）
            pump: true, quickClose: false,              // quickClose = true → 速闭阀关闭
            punctureAir: false,                          // 刺破阀通控制空气 → 停油
            tankLevel: 72,
        },
        gov: {
            setpoint: RATED_SPEED, fault: false, rack: 0, active: false,
            integ: 0, prevErr: 0, pidOut: 0,
            Kp: GOV_KP, Ki: GOV_KI, Kd: GOV_KD,
        },

        // 滑油系统（与安保页同款）：预润滑泵 AUT 自起，机带泵随机组运转
        lo: { pumpAtt: true, pumpPrim: true, primMode: 'AUT', press: 5.13, minPress: 2.0, running: true },

        breaker: { closed: false, ready: false },
        loadTest: { on: false, kw: 1000, qOn: false, kvar: 800 },   // 默认有功 1000 kW / 无功 800 kvar

        engine: { speed: 0, running: false, cranking: false, fuel: 0, load: 0, startFail: false, runtime: 0 },
        gen: { volt: 0, freq: 0, kw: 0, kvar: 0, amp: 0 },

        exec: { solenoid: false, mainValve: false, distributor: false, cyl: -1 },
        fuelPhase: 0,           // 0 未投油 / 1 起动油量 30 % / 2 调速器（≤50 %） / 3 设定 1200 / 4 稳定 1500
        fuelPhaseT: 0,
        droopRef: RATED_SPEED,  // 有差调速后的实际转速给定（= 设定值 − 90×负载率）
        stopping: false,        // 正常停车中（等待油门拉杆回 0 位）
        tr: 0, trV: 0,          // 负载突变引起的转速瞬态（二阶欠阻尼）
        prevLoadKw: 0,
        seq: 'STOP',
        seqT: 0,
        startCmd: null,             // 'LOCAL' | 'REMOTE' | null
        condOk: false,
        condList: [],
        fuelCut: false,

        faults: {
            pneu: false,            // 气动控制阀故障（主起动阀不能打开）
            distributor: false,     // 空气分配器故障
            gov: false,             // 调速器故障
            fuelPump: false,        // 燃油泵故障
            fuelLow: false,         // 燃油压力低
            airComp: false,         // 空压机故障
            fuelFilter: false,      // 燃油滤器脏堵（燃油入口压力不足）
            solenoidOpen: false,    // 起动电磁阀回路断线
            airLeak: false,         // 主起动阀阀后管路泄漏
        },

        // 起动次数 / 自动重起（调速器故障 → 连续起动 3 次后输出起动失败）
        startAttempt: 0,            // 本次起动序列已进行的起动次数
        startAttemptMax: START_ATTEMPT_MAX,
        lastStartFrom: 'LOCAL',
        retryPending: false,        // 起动失败后等待自动重起
        retryT: 0,
        failMsg: '',                // 最近一次起动失败原因
        failShort: '',              // 失败原因简称（界面显示）
        blockedTries: 0,            // 按下起动但被联锁闭锁的次数（无反应，不进起动流程）
        failAt: -1,                 // 最近一次"输出起动失败信号"的时刻（m.clock；-1 = 本轮未发生）
        faultAt: -1,                // 最近一次注入故障的时刻（m.clock；-1 = 本轮未注入）

        // 趋势（最近 3 min）
        hist: { t: [], fuel: [], speed: [] },
    };
}

export class GensetStartSolver {
    constructor(sys) {
        this.sys = sys;
        this.cfg = { timeScale: 1 };
        this.m = createStartModel();
        this._histAcc = 0;
    }

    _tip() {
        // 操纵提示静默：本页不弹浮动提示，反馈只靠灯、指针、读数与趋势
    }

    // ═══════════════════════════════════════════════════════════
    //  过程求解（20 fps，dt ≈ 0.05 s）
    // ═══════════════════════════════════════════════════════════
    solve(dt) {
        const m = this.m;
        const dts = (dt || 0.05) * (this.cfg.timeScale || 1);
        m.clock += dts;
        const E = m.engine, A = m.air, FU = m.fuel, GV = m.gov, BR = m.breaker, F = m.faults;

        // ── 0. 灯测试计时 ──
        if (m._lampT > 0) {
            m._lampT -= dts;
            if (m._lampT <= 0) { m._lampT = 0; m.lampTest = false; }
        }

        // ── 1. 起动空气系统（空压机自动补气）──
        if (!A.compOn || F.airComp) A.comp = false;
        else if (A.press <= 24) A.comp = true;
        else if (A.press >= A.max) A.comp = false;
        if (A.comp) A.press = Math.min(A.max, A.press + 1.6 * dts);

        // ── 2. 燃油系统（燃油泵 → 速闭阀 → 高压油泵）──
        const pumpRun = FU.pump && !F.fuelPump;
        FU.pumpRun = pumpRun;
        const supplyOk = pumpRun && !FU.quickClose && !F.fuelLow;
        // 燃油滤器脏堵：滤器后燃油入口压力只能建立到约 3.6 bar（低于最低 6.0 bar）
        const pressTgt = F.fuelFilter ? CLOG_FUEL_PRESS : FU.pressSet;
        FU.press = approach(FU.press, supplyOk ? pressTgt : 0, dts, 1.4);
        m.fuelMPa = FU.press / 10;
        // 供油是否有效：泵在转、速闭阀开、且燃油入口压力不低于最低值
        m.fuelSupply = supplyOk && FU.press >= FU.minPress;

        // 刺破阀 / 速闭阀 / 安保 / 燃油压力不足 → 停油
        m.fuelCut = FU.punctureAir || FU.quickClose || !supplyOk || !m.fuelSupply
            || m.trips.estop || m.blockHandle;

        // ── 2b. 滑油系统（与安保页同款：预润滑泵 AUT 自起、机带泵随机组运转）──
        const LO = m.lo;
        if (E.running) LO.pumpPrim = false;                 // 机带泵已建压，预润滑泵自动停止
        else if (LO.primMode === 'AUT') LO.pumpPrim = true;  // 自动方式：停机状态自动预润滑
        const loAtt = LO.pumpAtt && E.running;               // 机带泵由柴油机驱动，仅运转时出油
        const loPressTgt = Math.max(
            loAtt ? 0.45 + 3.25 * clamp(E.speed / 1500, 0, 1.12) : 0,
            LO.pumpPrim ? 5.13 : 0,
        );
        LO.press = approach(LO.press, loPressTgt, dts, 2.4);
        LO.running = loAtt || LO.pumpPrim;

        // ── 3. 起动联锁条件 ──
        const conds = this.conditions();
        m.condList = conds;
        m.condOk = conds.every(c => c.ok);

        // ── 3a. 负载突变的转速瞬态：突加负荷先掉速、突卸负荷先升速，随后按二阶阻尼回到稳态
        const dLoadKw = m.gen.kw - (m.prevLoadKw || 0);
        if (Math.abs(dLoadKw) > 5) {
            // 满载 1000 kW 突变 → 120 r/min（＝额定 1500 的 8 %），并对突加/突卸统一限幅
            m.tr = clamp(m.tr - dLoadKw * 0.14, -120, 120);
            m.trV = 0;
        }
        m.prevLoadKw = m.gen.kw;
        {
            // ω = 1.31 rad/s（周期约 4.8 s，比原来加倍）、ζ = 0.27 → 两个来回、约 10 s 收敛到稳态
            const w = 1.31, zeta = 0.27;
            m.trV += (-w * w * m.tr - 2 * zeta * w * m.trV) * dts;
            m.tr += m.trV * dts;
            if (Math.abs(m.tr) < 0.05 && Math.abs(m.trV) < 0.05) { m.tr = 0; m.trV = 0; }
        }

        // ── 3b. 有差调速：实际转速给定 = 设定值 − 调差（5 % × 负载率）
        const loadFrac = clamp(m.gen.kw / GEN_FULL_KW, 0, 1);
        const droopRef = Math.max(0, GV.setpoint - GOV_DROOP * loadFrac);
        m.droopRef = droopRef;

        // ── 3c. 起动分段时序：30 % 油量 6 s → 设定 600 保持 10 s → 怠速 1200 保持 15 s → 稳定 1500 ──
        if (!m.fuelPhase && (E.cranking || E.running) && E.speed > FIRE_SPEED && !m.fuelCut) {
            m.fuelPhase = 1; m.fuelPhaseT = 0;
            this._tip(`燃油投入：起动油量 ${START_FUEL_PCT} %，保持 ${START_FUEL_HOLD} s`);
        }
        if (m.fuelPhase > 0 && m.fuelPhase < 4) {
            m.fuelPhaseT += dts;
            if (m.fuelPhase === 1 && m.fuelPhaseT >= START_FUEL_HOLD) {
                m.fuelPhase = 2; m.fuelPhaseT = 0; GV.setpoint = START_SPEED_1;
                this._tip(`起动油量结束：转速设定 ${START_SPEED_1} r/min，保持 ${START_SPEED_1_HOLD} s`);
            } else if (m.fuelPhase === 2 && m.fuelPhaseT >= START_SPEED_1_HOLD) {
                m.fuelPhase = 3; m.fuelPhaseT = 0; GV.setpoint = START_SPEED_2;
                this._tip(`怠速运转：转速设定 ${START_SPEED_2} r/min，保持 ${START_SPEED_2_HOLD} s`);
            } else if (m.fuelPhase === 3 && m.fuelPhaseT >= START_SPEED_2_HOLD) {
                m.fuelPhase = 4; m.fuelPhaseT = 0; GV.setpoint = RATED_SPEED;
                this._tip(`起动阶段结束：转速设定 ${RATED_SPEED} r/min（稳定转速）`);
            }
        }

        // ── 4. 起动时序 ──
        if (E.cranking) {
            m.seqT += dts;
            const t = m.seqT;
            A.press = Math.max(0, A.press - 0.7 * dts);           // 起动耗气

            m.exec.solenoid = !F.solenoidOpen && (t < 15 || (E.speed < FIRE_SPEED && t < 40));
            // 起动电磁阀（转速 > 200 断电；阀后泄漏时起动空气持续供到发火转速或超时）
            // 执行链逐级动作：电磁阀得电 1 s 后主起动阀打开，再过 1 s 空气分配器投入
            m.exec.mainValve = m.exec.solenoid && t >= 1 && !F.pneu && A.press > 5;
            m.exec.distributor = m.exec.mainValve && t >= 2 && !F.distributor;
            A.valve = m.exec.mainValve;

            const airOk = m.exec.distributor;
            if (F.airLeak) {
                // 主起动阀阀后管路泄漏：起动空气大量流失，曲轴只能转到约 95 r/min（达不到发火转速）
                E.speed = airOk ? approach(E.speed, LEAK_CRANK_SPEED, dts, 45) : approach(E.speed, 0, dts, 120);
            } else if (t < 15) {
                E.speed = airOk ? this._profile(t) : approach(E.speed, 0, dts, 120);
            } else if (m.fuelCut) {
                E.speed = approach(E.speed, 0, dts, 240);
            } else if (m.fuelPhase === 1) {
                // 调速器故障：喷油量失控（齿条回零）→ 进入"燃油投入"后转速又掉下来
                E.speed = F.gov ? approach(E.speed, 0, dts, 220) : approach(E.speed, 520, dts, 200);
            } else if (m.fuelPhase === 0) {
                E.speed = approach(E.speed, 0, dts, 120);            // 未投油：只有起动空气带转
            } else {
                E.speed = approach(E.speed, droopRef, dts, 150);     // 调速器跟随（有差）给定
            }
            m.exec.cyl = airOk && t < 15 ? Math.floor((m.clock * 6) % 8) : -1;

            if (t < 15 && !airOk && t > 4) {
                this._abortStart(F.solenoidOpen ? '起动失败：起动电磁阀回路断线，起动空气不能投入'
                    : F.pneu ? '起动失败：气动控制阀故障，主起动阀打不开'
                        : F.distributor ? '起动失败：空气分配器故障，起动空气不能依次进入各缸'
                            : '起动失败：起动空气压力不足');
            } else if (t > 12 && !m.fuelSupply) {
                this._abortStart('起动失败：燃油压力不足，不能发火（燃油滤器脏堵）');
            } else if (t > 20 && E.speed < 30) {
                this._abortStart('起动失败：曲轴转速上不去');
            } else if (F.gov && m.fuelPhase >= 1 && E.speed < FIRE_SPEED * 0.5) {
                // 调速器故障：发火后喷油量失控、转速回落 → 允许自动重新起动（最多 3 次）
                this._abortStart('起动失败：调速器故障，喷油量失控，转速回落', { retry: true });
            } else if (F.airLeak && t >= START_TIMEOUT && E.speed < FIRE_SPEED) {
                // 阀后泄漏：停在"曲轴转动"这一步，起动超时 → 直接输出起动失败（不重起）
                this._abortStart('起动超时：主起动阀阀后管路泄漏，转速达不到发火转速');
            } else if (t >= 48 || E.speed >= RATED_SPEED - 60) {
                E.cranking = false;
                E.running = true;
                m.startCmd = null;
                m.exec.solenoid = false; m.exec.mainValve = false; m.exec.distributor = false;
                m.exec.cyl = -1;
                A.valve = false;
                this._tip('机组进入稳定运行（1500 r/min）');
            }
        } else {
            m.exec.solenoid = false;
            m.exec.mainValve = false;
            m.exec.distributor = false;
            m.exec.cyl = -1;
            A.valve = false;

            if (E.running) {
                if (m.fuelCut) {
                    E.running = false;
                    this._tip('燃油切断（刺破阀 / 速闭阀动作），机组停车');
                } else {
                    const spTarget = m.stopping ? droopRef : droopRef + m.tr;
                    E.speed = approach(E.speed, spTarget, dts, 1100);  // 有差稳态值 + 负载突变瞬态
                    E.runtime += dts;
                }
            } else {
                E.speed = approach(E.speed, 0, dts, 420);
                m.seqT = 0;
                m.startCmd = null;
                m.fuelPhase = 0;
                m.fuelPhaseT = 0;

                // 起动失败后的自动重起：主机停稳后延时再起（最多 3 次）
                if (m.retryPending) {
                    if (Math.abs(E.speed) < 1) {
                        m.retryT -= dts;
                        if (m.retryT <= 0) this._retryStart();
                    }
                }
            }
        }

        // ── 5. 电子调速器（PID）与喷油量 ──
        //    起动：30 % 起动油量 6 s → 调速器控制（≤50 %）15 s → 设定 1500
        //    稳定：负载前馈（空载 5 % / 满载 95 %）+ PID 修正，油门变化限速
        const err = droopRef - E.speed;       // 相对"有差给定"的偏差（稳态为 0）
        GV.active = E.running || (E.cranking && m.fuelPhase >= 2);

        // PID：比例 + 泄漏积分（防饱和）+ 微分（抑制超调）
        GV.integ += (err - GV.integ * 0.9) * dts;
        GV.integ = clamp(GV.integ, -900, 900);
        const dErr = (err - GV.prevErr) / Math.max(1e-3, dts);
        GV.prevErr = err;
        GV.pidOut = GV.Kp * err + GV.Ki * GV.integ + GV.Kd * dErr;

        let rackTarget = 0;
        const active = E.running || E.cranking;
        if (!active || m.fuelCut || m.stopping) {
            rackTarget = 0;                                                          // 停机 / 停油 / 正常停车 → 油门回 0
        } else if (F.gov && E.cranking) {
            rackTarget = 0;                                                          // 调速器故障：起动阶段油门拉杆（齿条）失控回零
        } else if (m.fuelPhase === 1) {
            rackTarget = START_FUEL_PCT;                                              // 起动油量 30 %
        } else if (m.fuelPhase === 2 || m.fuelPhase === 3) {
            rackTarget = clamp(START_FUEL_PCT + GV.pidOut, 5, 50);                    // 起动 / 怠速阶段限 50 %
        } else if (m.fuelPhase === 4 || E.running) {
            rackTarget = clamp(5 + 90 * loadFrac + GV.pidOut, 5, 100);                 // 空载 5 % / 满载 95 %
        } else {
            rackTarget = 0;                                                           // 未投油 / 起动前
        }

        if (m.fuelCut) {
            GV.rack = 0;                       // 断油（刺破阀 / 速闭阀）：立即回 0
            GV.integ = 0; GV.prevErr = 0; GV.pidOut = 0;
        } else if (m.stopping) {
            GV.rack = approach(GV.rack, 0, dts, 30);        // 正常停车：执行器把油门拉杆拉回 0 位
        } else {
            GV.rack = approach(GV.rack, rackTarget, dts, RACK_RATE);       // 油门变化限速 ≤ 10 %/s
        }
        E.fuel = GV.rack;

        // 正常停车：油门拉杆回 0 位后柴油机断油停车
        if (m.stopping && E.running && GV.rack <= 0.5) {
            E.running = false;
            m.stopping = false;
            this._tip('油门拉杆已回 0 位，柴油机断油停车');
        }

        // ── 6. 负荷（有功 / 无功负荷测试塑壳断路器分别控制）──
        const speedOk = E.speed > RATED_SPEED * 0.8;      // 转速达到额定 80 % 后才允许带载
        const loadOn = m.loadTest.on && BR.closed && E.running && speedOk;
        const qLoadOn = m.loadTest.qOn && BR.closed && E.running && speedOk;
        m.gen.kw = loadOn ? m.loadTest.kw : 0;
        m.gen.kvar = qLoadOn ? m.loadTest.kvar : 0;
        E.load = loadOn ? clamp(m.gen.kw / GEN_FULL_KW * 100, 0, 100) : 0;

        // ── 7. 发电机 ──
        m.gen.volt = E.speed > 300 ? clamp(400 * E.speed / RATED_SPEED, 0, 420) : 0;
        m.gen.freq = E.speed / 30;                       // 4 极机：1500 r/min → 50 Hz
        {
            const S = Math.hypot(m.gen.kw, m.gen.kvar);
            m.gen.amp = S > 0.1 ? (S * 1000) / (1.732 * 400) : 0;
        }
        BR.ready = E.running && E.speed > RATED_SPEED - 60 && m.gen.volt > 380;
        if (!E.running && E.speed < 300) BR.closed = false;      // 停机自动分闸

        // ── 8. 超速保护（简易）──
        if (!m.trips.overspeed && E.speed > 2050) {
            m.trips.overspeed = true;
            E.running = false;
            this._tip('超速保护动作：燃油切断，机组停车');
        }
        if (m.trips.estop || m.trips.overspeed) { E.running = false; m.startCmd = null; }

        // ── 9. 时序状态（互斥）──
        m.seq = this._seqState();
        m.startFail = E.startFail;

        // ── 10. 趋势采样 ──
        this._sample(dts);
    }

    /** 起动转速曲线（按时间节点线性插值） */
    _profile(t) {
        const K = START_KNOTS;
        if (t <= K[0][0]) return K[0][1];
        for (let i = 1; i < K.length; i++) {
            if (t <= K[i][0]) {
                const [t0, v0] = K[i - 1], [t1, v1] = K[i];
                return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
            }
        }
        return K[K.length - 1][1];
    }

    /**
     * 起动失败（中止起动）
     * @param {string} msg 失败原因
     * @param {object} [opts] retry = true → 允许自动重新起动（最多 startAttemptMax 次）；
     *                        只有"转速已经上去、发火后回落"一类故障才允许重起
     */
    _abortStart(msg, opts = {}) {
        const m = this.m;
        m.engine.cranking = false;
        m.startCmd = null;
        m.seqT = 0;
        m.exec.solenoid = false; m.exec.mainValve = false; m.exec.distributor = false; m.exec.cyl = -1;
        m.air.valve = false;
        m.fuelPhase = 0; m.fuelPhaseT = 0;
        m.failMsg = msg;
        m.failShort = msg.replace(/^起动(失败|超时)：/, '');

        const max = m.startAttemptMax || START_ATTEMPT_MAX;
        if (opts.retry && m.startAttempt < max) {
            // 尚未给出起动失败信号：等主机停稳后自动重新起动
            m.retryPending = true;
            m.retryT = START_RETRY_DELAY;
            m.engine.startFail = false;
            this._tip(`${msg}；${START_RETRY_DELAY} s 后自动重新起动（第 ${m.startAttempt + 1} 次 / 共 ${max} 次）`);
        } else {
            m.retryPending = false;
            m.retryT = 0;
            m.engine.startFail = true;                 // 输出起动失败信号
            m.failAt = m.clock;                        // 记录失败时刻（供"失败后定位"类判据使用）
            this._tip(m.startAttempt > 1
                ? `${msg}；连续 ${m.startAttempt} 次起动失败，输出起动失败信号`
                : msg);
        }
    }

    /** 自动重新起动（第 2、3 次）：联锁仍满足才继续，否则直接给出起动失败信号 */
    _retryStart() {
        const m = this.m;
        m.retryPending = false;
        m.retryT = 0;
        const bad = this.conditions().filter(c => !c.ok);
        if (bad.length) {
            m.engine.startFail = true;
            m.failMsg = `自动重起中止：起动联锁未满足（${bad.map(b => b.cn).join('、')}）`;
            m.failShort = '联锁未满足，重起中止';
            this._tip(`自动重起中止：${bad.map(b => b.cn).join('、')}；输出起动失败信号`);
            return;
        }
        m.startAttempt += 1;
        m.engine.cranking = true;
        m.engine.startFail = false;
        m.startCmd = m.lastStartFrom || 'LOCAL';
        m.seqT = 0;
        m.fuelPhase = 0; m.fuelPhaseT = 0;
        m.gov.setpoint = RATED_SPEED;
        m.stopping = false;
        this._tip(`第 ${m.startAttempt} 次起动（共 ${m.startAttemptMax} 次）：起动电磁阀得电`);
    }

    /** 起动时序状态（9 个灯互斥） */
    _seqState() {
        const m = this.m, E = m.engine;
        // 稳定运行：机组已运行且转速回到「有差给定」附近（满载时给定低 75 r/min）
        const stableRef = E.running
            ? Math.min(RATED_SPEED - 60, (m.droopRef || RATED_SPEED) - 25)
            : RATED_SPEED - 60;
        if (E.speed >= stableRef) return 'STABLE';
        if (E.speed >= 600) return 'IDLE';
        if (E.speed >= 200) return 'FIRE';
        if (E.speed >= 120) return 'FUEL';
        if (E.speed >= 30) return 'CRANK';
        if (m.exec.mainValve) return 'AIR';
        if (m.startCmd) return 'START';
        if (m.condOk) return 'READY';
        return 'STOP';
    }

    /** 趋势采样（0.5 s 一点，保留 3 min） */
    _sample(dts) {
        const h = this.m.hist;
        this._histAcc += dts;
        if (this._histAcc < 0.5) return;
        this._histAcc = 0;
        h.t.push(this.m.clock);
        h.fuel.push(this.m.engine.fuel);
        h.speed.push(this.m.engine.speed);
        const t0 = this.m.clock - TREND_WINDOW;
        while (h.t.length && h.t[0] < t0) { h.t.shift(); h.fuel.shift(); h.speed.shift(); }
    }

    // ═══════════════════════════════════════════════════════════
    //  状态查询
    // ═══════════════════════════════════════════════════════════

    /** 8 个起动联锁条件（含满足与否） */
    conditions() {
        const m = this.m;
        return [
            { key: 'turningGear', cn: START_CONDITIONS[0].cn, ok: !m.turningGear },
            { key: 'blockHandle', cn: START_CONDITIONS[1].cn, ok: !m.blockHandle },
            { key: 'safety', cn: START_CONDITIONS[2].cn, ok: m.safetyReset && !m.trips.estop && !m.trips.overspeed },
            { key: 'airPress', cn: START_CONDITIONS[3].cn, ok: m.air.press >= m.air.min },
            { key: 'fuelPress', cn: START_CONDITIONS[4].cn, ok: m.fuel.press >= m.fuel.minPress },
            { key: 'loPress', cn: START_CONDITIONS[5].cn, ok: m.lo.press >= m.lo.minPress },
            { key: 'breaker', cn: START_CONDITIONS[6].cn, ok: !m.breaker.closed },
            { key: 'engineSpeed', cn: START_CONDITIONS[7].cn, ok: m.engine.speed < FIRE_SPEED },
        ];
    }

    /** 是否允许起动（8 个条件全部满足且未运行） */
    allowStart() {
        const m = this.m;
        return m.condOk && !m.engine.running && !m.engine.cranking;
    }

    /** Ready For Start 指示灯 */
    readyForStart() {
        const m = this.m;
        return this.allowStart() && m.engine.speed < 1;
    }

    /** 机旁「READY TO START」灯：起动允许 且 控制位置在机旁 */
    readyLocal() {
        return this.m.mode === 'LOCAL' && this.readyForStart();
    }

    /** 遥控「Ready For Start」灯：起动允许 且 控制位置在遥控 */
    readyRemote() {
        return this.m.mode === 'REMOTE' && this.readyForStart();
    }

    seqText() {
        return SEQ_CN[this.m.seq] || this.m.seq;
    }

    // ═══════════════════════════════════════════════════════════
    //  操作接口
    // ═══════════════════════════════════════════════════════════

    /** 控制方式旋钮：BLOCK / LOCAL / REMOTE（到端点不循环） */
    setMode(mode) {
        if (!['BLOCK', 'LOCAL', 'REMOTE'].includes(mode)) return false;
        this.m.mode = mode;
        this._tip(`控制方式：${mode === 'BLOCK' ? '闭锁' : mode === 'LOCAL' ? '机旁' : '遥控'}（${mode}）`);
        return true;
    }

    cycleMode(dir) {
        const order = ['BLOCK', 'LOCAL', 'REMOTE'];
        const i = order.indexOf(this.m.mode);
        const n = clamp(i + (dir > 0 ? 1 : -1), 0, order.length - 1);
        if (n !== i) this.setMode(order[n]);
        return this.m.mode;
    }

    /** 盘车机构：啮合 / 脱开 */
    setTurningGear(on) {
        this.m.turningGear = !!on;
        this._tip(this.m.turningGear ? '盘车机构啮合：禁止起动主机' : '盘车机构已脱开：允许起动');
    }

    toggleTurningGear() { this.setTurningGear(!this.m.turningGear); }

    /** 停机手柄：压下（STOP）/ 工作位（WORK） */
    setBlockHandle(on) {
        this.m.blockHandle = !!on;
        this._tip(this.m.blockHandle ? '停机手柄压下（STOP）：燃油齿条被压到 0 位' : '停机手柄在工作位（WORK）');
    }

    toggleBlockHandle() { this.setBlockHandle(!this.m.blockHandle); }

    /** 起动：from = 'LOCAL' | 'REMOTE' */
    startEngine(from = 'LOCAL') {
        const m = this.m;
        // 注：联锁条件不满足（含控制方式在闭锁位 / 控制位置不对）时，起动流程根本没有进入，
        //     只"按了没反应"，不产生起动失败信号（m.engine.startFail 保持不变）
        if (m.mode === 'BLOCK') { this._tip('控制方式在闭锁位（BLOCK），不能起动'); return false; }
        if (from === 'LOCAL' && m.mode !== 'LOCAL') { this._tip('控制方式不在机旁，机旁起动无效'); return false; }
        if (from === 'REMOTE' && m.mode !== 'REMOTE') { this._tip('控制方式不在遥控，遥控起动无效'); return false; }
        if (m.engine.running) { this._tip('机组已在运行'); return false; }
        if (m.engine.cranking) return false;
        if (m.trips.estop) { this._tip('紧急停车未复位，不能起动'); return false; }

        const bad = this.conditions().filter(c => !c.ok);
        if (bad.length) {
            // 记一次"按了起动但被闭锁"：机组无任何反应，起动流程没有进入，也不产生起动失败信号
            m.blockedTries = (m.blockedTries || 0) + 1;
            this._tip(`起动联锁未满足：${bad.map(b => b.cn).join('、')}；起动指令被闭锁`);
            return false;
        }
        m.startCmd = from;
        m.lastStartFrom = from;
        m.startAttempt = 1;                      // 本次起动序列的第 1 次起动
        m.retryPending = false;
        m.retryT = 0;
        m.failMsg = ''; m.failShort = '';
        m.seqT = 0;
        m.gov.setpoint = RATED_SPEED;
        m.stopping = false;
        m.engine.cranking = true;
        m.engine.startFail = false;
        this._tip(`起动指令（${from === 'LOCAL' ? '机旁' : '遥控'}）：起动电磁阀得电`);
        return true;
    }

    /** 停止（正常停车）：电子调速器给定 → 0，执行器把油门拉杆拉回 0 位，柴油机停油 */
    stopEngine() {
        const m = this.m;
        if (!m.engine.running && !m.engine.cranking) { this._tip('机组已停机'); return; }
        if (m.engine.cranking) {                 // 起动过程中按停止：直接中止起动
            m.engine.cranking = false;
            m.startCmd = null;
            m.seqT = 0;
            m.fuelPhase = 0; m.fuelPhaseT = 0;
        }
        m.retryPending = false; m.retryT = 0;    // 停止后不再自动重起
        m.startAttempt = 0;
        m.gov.setpoint = 0;                      // 电子调速器给定 → 0
        m.stopping = true;                       // 执行器把油门拉杆拉回 0 位
        this._tip('正常停车：电子调速器给定 → 0，执行器把油门拉杆拉回 0 位，柴油机断油停车');
    }

    /** 紧急停车：刺破阀通控制空气 → 高压油泵直接停油；调速器给定 0、油门直接回零 */
    emergencyStop() {
        const m = this.m;
        m.emStopLatched = true;
        m.trips.estop = true;              // 跳闸锁存（按钮弹出后仍需 RESET 复位）
        m.safetyReset = false;
        m.fuel.punctureAir = true;         // 空气刺破阀有气
        m.gov.setpoint = 0;                // 电子调速器设定转速 → 0
        m.gov.rack = 0;                    // 油门拉杆直接回 0 位
        m.gov.integ = 0; m.gov.prevErr = 0; m.gov.pidOut = 0;
        m.stopping = false;
        m.engine.running = false;
        m.engine.cranking = false;
        m.startCmd = null;
        m.seqT = 0;
        m.fuelPhase = 0;
        m.fuelPhaseT = 0;
        m.retryPending = false; m.retryT = 0; m.startAttempt = 0;
        this._tip('紧急停车：刺破阀有气 → 高压油泵直接停油，油门拉杆回零，机组停车');
    }

    /**
     * 紧急停车按钮（自锁型）：按一次陷下并保持接通（亮红），再按一次弹出撤销指令（暗红）
     */
    pressEmStop() {
        const m = this.m;
        if (m.emStopLatched) {
            m.emStopLatched = false;       // 按钮弹出；跳闸锁存与报警保持，需按 RESET 复位
            this._tip('紧急停车按钮弹出：指令撤销，报警未复位——请按「复位 RESET」清除');
            return false;
        }
        this.emergencyStop();
        this._tip('紧急停车按下（自锁接通）：刺破阀有气 → 高压油泵停油，油门回零；再按一次可弹出');
        return true;
    }

    /** 复位（保护 / 起动失败） */
    resetTrips() {
        const m = this.m;
        if (m.engine.running) { this._tip('机组运行中，不能复位'); return false; }
        m.trips = { overspeed: false, loPress: false, htTemp: false, estop: false };
        m.emStopLatched = false;          // 紧急停车按钮同步弹出
        m.fuel.punctureAir = false;       // 切除刺破阀控制空气
        m.gov.setpoint = RATED_SPEED;     // 恢复额定转速设定
        m.safetyReset = true;
        m.engine.startFail = false;
        m.retryPending = false; m.retryT = 0; m.startAttempt = 0;   // 起动次数清零，可重新起动
        m.failMsg = ''; m.failShort = '';
        this._tip('保护已复位，机组恢复备用');
        return true;
    }

    /** 灯测试 */
    lampTest() {
        this.m.lampTest = true;
        this.m._lampT = 3;
        this._tip('灯测试：全部指示灯点亮 3 s');
    }

    /** 负荷调节旋钮（机旁面板，0~100 %，仅用于显示负荷给定） */
    stepLoad(dir) {
        this.m.loadTest.kw = clamp(this.m.loadTest.kw + (dir > 0 ? 10 : -10), 10, 250);
        this._tip(`负荷测试负载：${this.m.loadTest.kw.toFixed(0)} kW`);
    }

    // ── 遥控操作模块 ──
    /** 调速旋钮：设定转速（1500~1900），按住时 step=1（0.1 s 一档 → 1 s 约 ±10） */
    stepSetpoint(dir, step = 10) {
        const g = this.m.gov;
        g.setpoint = clamp(g.setpoint + (dir > 0 ? step : -step), 1200, 1800);
        this._tip(`转速设定值：${g.setpoint.toFixed(0)} r/min`);
    }

    setSetpoint(v) {
        this.m.gov.setpoint = clamp(v, 1200, 1800);
    }

    /** 合闸（发电机主开关） */
    closeBreaker() {
        const m = this.m;
        if (m.breaker.closed) return true;
        if (!m.breaker.ready) { this._tip('机组未达到额定转速/电压，不能合闸'); return false; }
        m.breaker.closed = true;
        this._tip('发电机断路器合闸：机组并网带载');
        return true;
    }

    openBreaker() {
        const m = this.m;
        if (!m.breaker.closed) { this._tip('断路器已在分闸位'); return false; }
        m.breaker.closed = false;
        this._tip('发电机断路器分闸：机组解列（负载开关位置保持不变，重新合闸后继续带载）');
        return true;
    }

    /** 有功负荷测试开关（塑壳断路器）：推上合闸 / 拉下分闸（与发电机断路器位置无关） */
    setLoadTest(on) {
        const m = this.m;
        m.loadTest.on = !!on;
        const live = m.breaker.closed && m.engine.running;
        this._tip(m.loadTest.on
            ? `有功负载开关合闸：${m.loadTest.kw.toFixed(0)} kW` + (live ? '' : '（发电机断路器未合闸 / 机组未运行，合闸后带载）')
            : '有功负载开关分闸：卸载');
        return true;
    }

    toggleLoadTest() { return this.setLoadTest(!this.m.loadTest.on); }

    /** 无功负荷测试开关（塑壳断路器）：推上合闸 / 拉下分闸（与发电机断路器位置无关） */
    setReactiveTest(on) {
        const m = this.m;
        m.loadTest.qOn = !!on;
        const live = m.breaker.closed && m.engine.running;
        this._tip(m.loadTest.qOn
            ? `无功负载开关合闸：${m.loadTest.kvar.toFixed(0)} kvar` + (live ? '' : '（发电机断路器未合闸 / 机组未运行，合闸后带载）')
            : '无功负载开关分闸：卸载');
        return true;
    }

    toggleReactiveTest() { return this.setReactiveTest(!this.m.loadTest.qOn); }

    setLoadKw(v) {
        this.m.loadTest.kw = clamp(Number(v) || 0, 10, GEN_FULL_KW);
        this._tip(`有功负载：${this.m.loadTest.kw.toFixed(0)} kW`);
    }

    setLoadKvar(v) {
        this.m.loadTest.kvar = clamp(Number(v) || 0, 10, GEN_FULL_KW);
        this._tip(`无功负载：${this.m.loadTest.kvar.toFixed(0)} kvar`);
    }

    // ── 燃油 / 调速系统 ──
    toggleFuelPump() {
        this.m.fuel.pump = !this.m.fuel.pump;
        this._tip(`燃油泵：${this.m.fuel.pump ? '运行' : '停止'}`);
    }

    toggleQuickClose() {
        const F = this.m.fuel;
        F.quickClose = !F.quickClose;
        this._tip(F.quickClose ? '燃油速闭阀关闭：燃油立即切断' : '燃油速闭阀打开：恢复供油');
    }

    togglePunctureAir() {
        const F = this.m.fuel;
        F.punctureAir = !F.punctureAir;
        this._tip(F.punctureAir ? '刺破阀通入控制空气：泄放高压油泵燃油，机组停油' : '刺破阀控制空气切除：恢复供油');
    }

    toggleGovFault() {
        this.m.gov.fault = !this.m.gov.fault;
        this.m.faults.gov = this.m.gov.fault;
        this._tip(this.m.gov.fault ? '电子调速器故障：油门拉杆失控，转速不稳' : '电子调速器恢复正常');
    }

    togglePneuFault() {
        this.m.faults.pneu = !this.m.faults.pneu;
        this._tip(this.m.faults.pneu ? '气动控制阀故障：主起动阀不能打开' : '气动控制阀恢复正常');
    }

    toggleDistributorFault() {
        this.m.faults.distributor = !this.m.faults.distributor;
        this._tip(this.m.faults.distributor ? '空气分配器故障：起动空气不能依次进入各缸' : '空气分配器恢复正常');
    }

    /** 故障设置（供故障界面 / 工作流使用） */
    setFault(key, on) {
        const F = this.m.faults;
        if (!(key in F)) { console.warn('[GensetStartSolver] 未知故障：', key); return; }
        F[key] = !!on;
        if (key === 'gov') this.m.gov.fault = !!on;
        if (on) this.m.faultAt = this.m.clock;   // 记录注入故障时刻（供"注入后检查/定位"类判据使用）
        // 故障注入 / 修复后清掉起动计数与失败信号，便于重新演示
        this.m.retryPending = false;
        this.m.retryT = 0;
        this.m.startAttempt = 0;
        this.m.engine.startFail = false;
        this.m.failMsg = ''; this.m.failShort = '';
    }

    repairFault(key) { this.setFault(key, false); }

    /** 复位到冷态备用（保留故障设置） */
    resetAll() {
        const faults = { ...this.m.faults };
        const kw = this.m.loadTest.kw;
        const kvar = this.m.loadTest.kvar;
        this.m = createStartModel();
        this.m.faults = faults;
        this.m.gov.fault = !!faults.gov;
        this.m.loadTest.kw = kw;
        this.m.loadTest.kvar = kvar;
        this._histAcc = 0;
    }

    /** 一键起动：满足联锁 → 起动 → 稳定运行 */
    quickStart() {
        const m = this.m;
        m.mode = 'LOCAL';
        m.turningGear = false;
        m.blockHandle = false;
        m.safetyReset = true;
        m.trips = { overspeed: false, loPress: false, htTemp: false, estop: false };
        m.breaker.closed = false;
        m.loadTest.on = false;
        m.loadTest.qOn = false;
        m.air.press = m.air.max;
        m.fuel.pump = true; m.fuel.quickClose = false; m.fuel.punctureAir = false;
        m.fuel.press = m.fuel.pressSet;
        m.gov.fault = false;
        m.faults.pneu = false; m.faults.distributor = false;
        m.faults.fuelFilter = false; m.faults.solenoidOpen = false; m.faults.airLeak = false;
        m.retryPending = false; m.retryT = 0; m.startAttempt = 0;
        m.failMsg = ''; m.failShort = '';
        m.engine.startFail = false;
        m.engine.cranking = false;
        m.engine.running = true;
        m.engine.speed = m.gov.setpoint;
        m.engine.load = 0;
        m.engine.fuel = 5;
        m.gov.rack = 5; m.gov.integ = 0; m.gov.prevErr = 0; m.gov.pidOut = 0;
        m.seqT = 0;
        m.startCmd = null;
        m.fuelPhase = 3;
        m.fuelPhaseT = 0;
        m.seq = 'STABLE';
        m.exec.solenoid = false; m.exec.mainValve = false; m.exec.distributor = false; m.exec.cyl = -1;
        m.air.valve = false;
        m.gen.volt = 400; m.gen.freq = 50; m.gen.kw = 0; m.gen.amp = 0;
        m.breaker.ready = true;
        m.condOk = true;
    }

    /** 工具栏「5 点步进」：复位 → 起动 → 稳定运行 → 合闸 → 带负荷 */
    fiveStep(i) {
        const m = this.m;
        switch (i) {
            case 0:
                this.resetAll();
                m.mode = 'LOCAL';
                m.turningGear = false;
                m.blockHandle = false;
                m.safetyReset = true;
                break;
            case 1:
                this.startEngine('LOCAL');
                break;
            case 2:
                this.quickStart();
                break;
            case 3:
                this.closeBreaker();
                break;
            default:
                this.setLoadTest(true);
                break;
        }
    }
}

export default GensetStartSolver;
