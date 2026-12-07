/**
 * AC600Solver — 主机遥控系统 AC 600（MAN B&W AutoChief 600）共享状态模型
 * ═══════════════════════════════════════════════════════════════
 *  由 consys.js 每帧 solve(dt) 驱动，5 个新页面的组件共享同一实例（sys.ac600）：
 *    页 1 驾控台面板 / 页 2 集控台面板 / 页 3 机旁面板 / 页 4 气动操纵系统 / 页 5 MIMIC
 *
 *  主要状态：
 *    controlPos    控制位置：'BRIDGE' | 'ECR' | 'LOCAL'（三处互斥，只有当前位置能操车钟）
 *    engineMode    航行工况：'SEA'（At Sea）| 'STANDBY'（Standby）| 'FWE'（Finished With Engine）
 *    leverIdx      车钟手柄档位索引（TELEGRAPH 数组，0 = NAV FULL … 10 = EM'CY ASTERN）
 *    rpmCmd        转速给定（rpm，含负值 = 倒车）
 *    rpm           主机实际转速（rpm）
 *    load          主机负荷（%）
 *    startAir      起动空气压力（bar，默认 28.3，起动时下降）
 *    controlAir    控制空气压力（bar，7.0）
 *    hydOil        动力液压油压力（bar，280）
 *    running       主机运行
 *    slowDown / shutDown  慢降 / 停车自动动作（安保系统）
 *    cancelSHD / cancelSLD / cancelLimits  越控（Cancel）动作
 *    turningGearOut / airDistributorOk / mainStartValveOk / engineReady  盘车机脱开、空气分配器、主起动阀、备车完成
 *    alarm / silenced / acked  报警（闪烁）、消音、确认
 *
 *  车钟档位（telegraph）与转速给定一一对应；提/降档受控制位置限制：
 *    只有 `canOperate(where)` 为真的位置才能改变车钟，其它位置操作被拒绝（转车钟请求闪烁）。
 * ═══════════════════════════════════════════════════════════════
 */

/** 车钟档位：id / 面板文字 / 对应转速给定 */
export const TELEGRAPH = [
    { id: 'nav-full',   label: 'Nav. Full',     label2: 'NAVIGATION FULL', rpm: 68 },
    { id: 'full',       label: 'Full',          label2: 'FULL',            rpm: 57 },
    { id: 'half',       label: 'Half',          label2: 'HALF',            rpm: 41 },
    { id: 'slow',       label: 'Slow',          label2: 'SLOW',            rpm: 27 },
    { id: 'dead-slow',  label: 'Dead. Slow',    label2: 'DEAD SLOW',       rpm: 21 },
    { id: 'stop',       label: 'Stop',          label2: 'STOP',            rpm: 0 },
    { id: 'dead-slow-a',label: 'Dead. Slow',    label2: 'DEAD SLOW',       rpm: -21 },
    { id: 'slow-a',     label: 'Slow',          label2: 'SLOW',            rpm: -27 },
    { id: 'half-a',     label: 'Half',          label2: 'HALF',            rpm: -41 },
    { id: 'full-a',     label: 'Full',          label2: 'FULL',            rpm: -51 },
    { id: 'em-astern',  label: 'Emp. Astern',   label2: "EM'CY ASTERN",    rpm: -55 },
];

export const CONTROL_POS = {
    BRIDGE: 'BRIDGE',
    ECR: 'ECR',
    LOCAL: 'LOCAL',
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ── 盘车机（Turning Gear）参数 ──────────────────────────────
const TG_FREE_CURRENT = 6;      // 盘车机脱开、空转时的电机电流（A）
const TG_LOAD_CURRENT = 92;     // 盘车机合上、带动主机时的电机电流（A）
const TG_JOG_RPM = 4;           // 盘车机带主机时的主机转速（很低）
const TG_CURRENT_TAU = 0.25;    // 电流变化时间常数（s）

// ── 机旁起动旋钮（冲车 / 自动 / 慢转） ──────────────────────
const BLOW_RPM = 20;            // 冲车：用起动空气把主机转到 20 rpm 并保持
const BLOW_RATE = 2;            // 冲车加速率（rpm/s）
const SLOWTURN_RPM = 5;         // 慢转起动：很低的转速
const SLOWTURN_RATE = 2;        // 慢转升速率（rpm/s）
const LOCAL_AIR_RPM = 35;       // 机旁：气缸起动阀来气时由起动空气带到的最高转速
const LOCAL_AIR_RATE = 1.5;     // 机旁起动空气带转的升速率（rpm/s）：0 → 35 约 23 s（缓慢）
const LOCAL_SLOW_RPM = 5;       // 慢转电磁阀通电时：主起动阀不工作，起动空气只经慢转阀带转
const LOCAL_SLOW_SEC = 3;       // 慢转时 0 → 5 rpm 用 3 s，之后保持 5 rpm 不变
// 机旁调油手轮油量 → 稳定转速：10 % → 21 rpm，90 % → 68 rpm（油量 < 10 % 熄火）
const FUEL_RPM_LO = 10, FUEL_RPM_HI = 90;
const FUEL_RPM_MIN = 21, FUEL_RPM_MAX = 68;

/** 应急倒车判定：车钟从 NAV FULL 直接拉到该值及以下（倒车全速 −51 / EM'CY ASTERN −55）即触发 */
const CRASH_ASTERN_TO = -50.5;

/** 安保 / 减速动作的报警文案（按测点 id；照真机写法 L.O. 后不空格） */
const SAFETY_TEXT = {
    'ME-LO-PR-SW': 'MAIN L.O. LOW-LOW PRESS',
    'ME-LO-FLT': 'MAIN L.O. LOW-LOW PRESS',          // 滑油滤器脏堵 → 滑油低压停车
    'CW-PS': 'JACKET C.F.W. INLET PRESS LOW',
    'CW-T': 'JACKET C.F.W. OUTLET TEMP HIGH',
    'ME-LO-T': 'MAIN L.O.INLET TEMP HIGH',
    'ME-MIST': 'OIL MIST HIGH IN CRANKCASE',
    'ME-GEN-SAIR': 'START AIR PRESS LOW',
    'ME-CW-T': 'J.C.F.W. OUTLET TEMP HIGH',
    'ME-FO-P': 'MAIN FUEL OIL PRESS LOW',
    'MANUAL-SLD': 'MANUAL SLOW DOWN',
};
function safetyText(tagId) {
    return SAFETY_TEXT[tagId] || String(tagId || '').replace(/-/g, ' ').toUpperCase();
}

/** 车钟位置（0…10，0 = NAV FULL）→ 转速（相邻档位之间线性插值） */
export function posToRpm(pos) {
    const p = clamp(pos, 0, TELEGRAPH.length - 1);
    const i = Math.min(TELEGRAPH.length - 2, Math.floor(p));
    const f = p - i;
    return TELEGRAPH[i].rpm + (TELEGRAPH[i + 1].rpm - TELEGRAPH[i].rpm) * f;
}

/** 转速 → 车钟位置（0…10） */
export function rpmToPos(rpm) {
    const v = clamp(rpm, TELEGRAPH[TELEGRAPH.length - 1].rpm, TELEGRAPH[0].rpm);
    for (let i = 0; i < TELEGRAPH.length - 1; i++) {
        const a = TELEGRAPH[i].rpm, b = TELEGRAPH[i + 1].rpm;
        if (v <= a && v >= b) {
            const span = a - b;
            return i + (span === 0 ? 0 : (a - v) / span);
        }
    }
    return 0;
}

/** 起动过程时长（s）：推手柄后先起动空气转车，之后转为燃油运转（真机约 10 s） */
const START_DURATION = 3;   // 起动空气转车时长（s）：过长会让转速长时间卡在 ~10 rpm
const VALVE_STROKE = 1;     // 主起动阀 / 慢转起动阀 开、关行程时间（s）：阀开到位后主机才开始升速
const FIRE_RPM = 25;        // 发火转速（rpm）：转速升到该值以上，起动电磁阀 A 才失电
const GOV_FIRE_HOLD = 6;    // 电子调速器：发火后保持起动喷油量的时间（s）
const SELF_SUSTAIN_RPM = 25;   // 自持转速（rpm）：转速超过它，调速器才从「发火」转入「稳定」闭环
const GOV_START_FUEL = 30;  // 电子调速器：发火后的起动喷油量（%）

/** 起动空气压力低限（bar）：低于 2 MPa → START AIR PRESSURE LOW（报警 + 禁止起动 + Start Blocked） */
export const START_AIR_MIN = 20;
/** 辅机缺失 → Engine Tripped 的判定延时（s）：短暂断泵（备用泵自动投入）不误跳 */
const AUX_TRIP_DELAY = 2.5;
/** 缸套水进口低压（PS 断开）→ J.C.F.W. INLET LOW PRESS 的缺省延时（s），可用 Param. Change → Safety 改 */
const JCW_TRIP_DELAY = 6;

/** 各「停机原因」的英文描述（Shut Down 页 / Sys. Non-Crit. 列表共用） */
export const TRIP_TEXT = {
    lo: 'MAIN L.O. LOW-LOW PRESS',
    tc: 'T/C LUB.OIL LOW-LOW PRESS',
    jcw: 'J.C.F.W. INLET LOW PRESS',
    eicuA: 'EICU A SHUTDOWN NON-CANCELLABLE',
    eicuB: 'EICU B SHUTDOWN NON-CANCELLABLE',
};

export class AC600Solver {
    constructor(sys) {
        this.sys = sys;
        this.reset();
    }

    /** 复位到"海上全速航行、集控室控制、68 rpm"的初始状态 */
    reset() {
        this.loLowLowShd = false;
        this.jcwLowShd = false;
        this.sldCauses = {};
        this.sldAwaitReset = false;
        this.sldPre = null;
        this.sldCancelled = false;
        this.transferReq = null;
        this._osTestArmed = true;
        this._osLevelTrip = null;          // 实际转速超过 Overspeed Level 锁存的动作值
        this.cancelAlarmOn = { shd: false, sld: false, lim: false };
        this._restTime = 0;
        this._cmdHold = 0;
        this._lastCmdVal = this.rpmCmd;
        this._startDir = 1;
        this.crashAsternOn = false;
        this._navFullAt = 0;
        this.overspeedTripped = false;
        this.emStopped = false;
        this.emStopLatched = false;
        this.emStopBy = null;
        this.localSpeed = 0;               // 机旁调速手柄回 STOP
        this.modeReq = null;
        this.mistHigh = false;             // 曲轴箱油雾浓度高（故障设置注入）→ 延时后自动减速
        this.loFilterClog = false;         // 滑油滤器脏堵（故障设置注入）→ 10 s 后滑油低压自动停车
        this._loFltT = 0;                  // 滤器脏堵计时（s）
        this._mistSldT = 0;                // 油雾浓度高累计时长（s）
        this._mistPre = false;             // 油雾高预报警已发出
        this._mistSld = false;             // 油雾高已触发自动减速
        this.turningGearPower = true;
        this.turningGearJog = 0;
        this.turningGearMode = 'REMOTE';
        this.delays = {
            'shd-thrust': 6, 'shd-tclo': 6, 'shd-jcw': 6,
            'sld-lo-t': 6, 'sld-cw-t': 6, 'sld-mist': 6,
        };
        this.shdResetArmed = false;
        this._shdStopAck = false;
        this.startKnob = 'AUTO';
        this._airTurn = false;
        this._cylTurn = false;             // 机旁：正由气缸起动阀的起动空气带转
        this.slowTurnPower = false;        // 28 号慢转电磁阀是否通电（气动操纵系统页同步）
        this._fuelCtrlOn = false;           // 机旁：调油手轮油量已接管转速（起动空气把转速带到 25 rpm 以上后）
        this.cylStartAir = false;          // 1 号气缸起动阀有气（气动操纵系统页每帧同步）
        this._startAOn = false;
        this.tgCurrent = 0;
        this._tgDriven = false;
        this.turningGearOut = true;        // 盘车机默认脱开（合上需在气动操纵系统操作）
        if (this.overspeedTest) {
            this.overspeedTest.simOn = false;
            this.overspeedTest.osTestOn = false;
            this.overspeedTest.msg = '';
            this.overspeedTest.msgUntil = 0;
        }
        // ── 默认初始状态：停车待命（机旁控制、三处车钟 STOP、气动系统未备车）──
        //    主起动阀阻塞 / 空气分配器锁闭 / 控制空气不导通由气动操纵系统组件同步（_syncStartBlock）
        this.controlPos = CONTROL_POS.LOCAL;   // 默认控制权在机旁
        this.engineMode = 'FWE';           // 副车钟默认 FWE（主机已经完车，主起动阀与空气分配器均不在工作位）
        this.runMode = 'ECONOMY';          // Engine Running Mode：ECONOMY 经济模式 / EMISSION 排放模式
        // 特殊运行模式（AC 20 状态条第 2 段）：默认全部关闭
        this.specialModes = { deadband: false, fuelSetp: false, roughSea: false, shaftGen: false, conslFuel: false };
        // 机旁应急操纵台（AC 20 机旁面板）：默认「正常」位，各器具在初始位
        this.localMan = {
            mode: 'NORMAL',     // 100 操作部位转换阀：默认在**遥控**（NORMAL / EMERGENCY）
            stop: true,         // 102 停车阀：默认**压下**（按下保持，101 起动阀才复位）
            startHeld: false,   // 101 起动阀按住中（自复位，气动页与机旁面板共用）
            dir: 'AHEAD',       // 105 手动换向阀（两档）：AHEAD 正车 / ASTERN 倒车
            fuel: 0,            // B 油门调节手轮（0~100 %）
            lockA: false,       // A 锁紧手柄：false=锁紧，true=松开（手轮自由）
            arm: 'REMOTE',      // 锁定臂：REMOTE / EMERGENCY
            impact: false,      // P 压紧手轮：true=压紧（脱开调速器，接手轮 B）
            pAngle: 135,        // P 压紧手轮角度：+135 右下（松开）/ −135 左下（压紧），可拖动
            rodPos: 0,          // 油门拉杆位移（px）：0 = 接电动执行器 / −15 = 接手轮 B；只在应急位随 P 变化
            bAngle: -135,       // 调油手轮 B 的指针角度（−135…+135）：手轮物理位置，与开度解耦
        };
        // 各控制位置的车钟（互相独立）：BRIDGE / ECR / LOCAL —— 默认全部在 STOP
        const STOP_RPM = TELEGRAPH[5].rpm;        // STOP 档（索引 5）
        this.leverRpm = { BRIDGE: STOP_RPM, ECR: STOP_RPM, LOCAL: STOP_RPM };
        // 电子调速器：输出油门开度指令（气动操纵系统页右侧 → 电动执行器）
        this.govSource = 'BRIDGE';        // 80 号阀：集控位 ⇒ ECR、驾控位 ⇒ BRIDGE（由气动页同步）
        this.controlFromValve = false;    // true ⇒ 控制地点由气动页 100 / 80 号阀决定（禁止 GIVE / TAKE）
        this.startPermit = null;          // 起动许可（气动页每帧同步）：换向车钟不在停车位 或 气缸起动阀在工作
        // 主机遥控系统（驾驶台）自动操纵时序 —— 驱动气动页 84 / 86 / 88 / 90 电磁阀
        this.remote = { stop84: false, ahead86: false, astern88: false, start90: false, reversing: false };
        this._camDir = 0;                 // 空气分配器凸轮 / 燃油凸轮当前方向：1 正车 / −1 倒车 / 0 未定
        this.v50Air = null;               // 或门阀 50 输出有气（气动页每帧同步）：代表车令与凸轮位置一致
        this._revT = 0;                   // 换向计时（s）
        this.startLever = false;          // 调速手柄在「起动」位（气动页每帧同步）
        this._startLeverPrev = false;     // 上一帧的手柄位置（判断「起动 → 调速区」的无扰切换）
        this.fuelInject = null;           // 实际喷油量 %（气动页每帧同步）；0 ⇒ 不燃烧，转速只能靠起动空气
        this.governor = { out: 0, phase: 'STOP', fireT: 0, fired: false, integ: 0, sp: 0, act: 0 };
        this.leverIdx = 5;                  // 当前控制位置（机旁）车钟档位：STOP
        this.leverPos = 5;                  // 当前控制位置车钟的连续位置（0 = NAV FULL，10 = EM'CY ASTERN）
        this.rpmCmd = 0;                    // 车令 = STOP
        this.setp = 0;
        this.rpm = 0;                       // 主机停车
        this.load = 0;                      // 无负荷

        this.startAir = 28.3;
        this.controlAir = 7.0;
        this.hydOil = 280;

        this.running = false;               // 默认主机停车（点「启动系统」后进入全速运行）
        this.starting = false;
        this.startTimer = 0;
        this.startFail = false;
        this.startBlocked = true;           // 未备车：主起动阀阻塞 / 空气分配器锁闭 / 控制空气不导通

        this.slowDown = false;
        this.slowDownReq = false;
        this.shutDown = false;

        this.cancelSHD = false;
        this.cancelSLD = false;
        this.cancelLimits = false;

        this.loadLimit = false;
        this.loadLimitUp = false;

        this.auxBlower = false;
        this.auxBlowerAlarm = false;

        // 辅助鼓风机 / 液压动力泵（ME 主机页电机控制盒）—— 默认电源 ON、遥控方式
        this.blowerPower = true;
        this.blowerMode = 'REMOTE';
        this.blowerCmdRun = false;
        this.blowerRun = false;          // 由 _stepAuxMachines() 按扫气压力决定
        this.blowerOverload = false;
        this.hpsPower = true;
        this.hpsMode = 'REMOTE';
        this.hpsCmdRun = false;
        this.hpsRun = true;              // 主机停止 → 电动泵提供液压动力
        this.hpsOverload = false;
        this.engPumpOk = false;
        this.scavOkPress = false;
        this.scavPressMPa = 0.001;    // 扫气箱空气压力（MPa）

        this.turningGearOut = true;         // 盘车机已脱开
        this.airDistributorOk = false;      // 空气分配器锁闭（不在工作位）
        this.mainStartValveOk = false;      // 主起动阀阻塞（不在工作位）
        this.controlAirVented = true;       // 控制空气不导通（控制气源阀在卸放位）
        this.engineReady = false;           // 未备车（状态条 Eng. Not Ready）

        // ── 辅机缺失 → 主机停机（Engine Tripped）原因链 ─────────────────────
        //    · 主机滑油系统（页 10 滑油 MIMIC 泵运行 / 出口压力）→ MAIN L.O. + T/C LUB.OIL 两个原因
        //    · 主机缸套冷却水（页 11 水流开关 PS）→ J.C.F.W. INLET LOW PRESS
        //    · 主机液压控制油（HPS 动力泵 / 机带泵建压）→ EICU A / EICU B 两个不可越控停车原因
        //  这些原因**不在模型里锁存**：子系统恢复运行后原因随即消失，Engine Tripped 自动复位。
        this.startAirMin = START_AIR_MIN;   // 起动空气低限（bar，2 MPa）
        this.auxSupply = { lo: true, jcw: true };      // 滑油系统 / 缸套水压力（由各自组件每帧推送）
        this.trip = { lo: false, tc: false, jcw: false, eicuA: false, eicuB: false };  // 各原因当前是否动作
        this._tripT = { lo: 0, jcw: 0, eicu: 0 };      // 各原因持续时长（s，判定延时用）
        this._tripPrev = { lo: false, tc: false, jcw: false, eicuA: false, eicuB: false };

        this.wrongWay = false;
        this.mainStartValveOpen = false;    // 主起动阀开启（起动过程中）
        this.slowTurning = false;

        // 应急停车按钮（自锁型）与玻璃盖
        this.emStopLatched = false;    // 按钮按下并保持
        this.emStopped = false;        // 机旁紧急停车动作中（切断燃油；不等于安保"停车激活" shutDown）
        this.emStopBy = null;          // 触发紧急停车的开关位置：BRIDGE / ECR / LOCAL
        this.localSpeed = 0;           // 机旁调速手柄（大表盘）位置：只给转速，不动车钟 leverRpm.LOCAL
        this.modeReq = null;           // 副车钟（工况）切换请求 { to, by }：驾驶台/集控室互发，机旁只显示
        this.turningGearPower = true;  // 盘车机控制箱电源（与盘车机脱开/合上无关）
        this.turningGearJog = 0;       // 盘车机点动方向：1 正转 / -1 倒转 / 0 停机（松开即停）
        this.turningGearMode = 'REMOTE';   // 控制方式：REMOTE = 遥控盒操作 / LOCAL = 机旁控制箱操作
        // Param. Change → Safety：自动停车 / 自动减速各 3 项的延时（s），默认 6 s
        this.delays = {
            'shd-thrust': 6, 'shd-tclo': 6, 'shd-jcw': 6,
            'sld-lo-t': 6, 'sld-cw-t': 6, 'sld-mist': 6,
        };
        this.shdResetArmed = false;        // 安保停车待复位（原因消失后把车钟拉回 STOP 即复位）
        this._shdStopAck = false;          // 停车后车钟被人工拉回 STOP（自动停车产生的 rpmCmd=0 不算）
        this.startKnob = 'AUTO';           // 机旁起动旋钮：BLOW 冲车 / AUTO 自动 / SLOW 慢转起动
        this._startAOn = false;            // 起动电磁阀 A 保持得电（起动全过程 → 到发火转速才失电）
        this._airTurn = false;             // 是否正由起动空气带转（冲车 / 慢转 / 机旁气缸起动阀）
        this._cylTurn = false;             // 机旁：正由气缸起动阀的起动空气带转
        this.slowTurnPower = false;        // 28 号慢转电磁阀通电
        this._fuelCtrlOn = false;           // 机旁：调油手轮接管转速
        this.cylStartAir = false;          // 1 号气缸起动阀有气
        this.tgCurrent = 0;            // 盘车机电机电流（A）：不转 0 / 脱开空转很小 / 合上带主机很大
        this._tgDriven = false;        // 本轮是否由盘车机带动主机转动
        this.emStopCoverOpen = false;  // 玻璃盖是否上翻打开

        this.alarm = false;
        this.alarmText = '';
        this.messages = [];            // 报警信息队列（报警栏最多显示最新 2 条）
        this.alarmHistory = [];        // 报警历史（ACK 后归档，最多 8 条）
        this.silenced = false;
        this.acked = true;

        // 限制规律参数（Limiters 面板保存时同步）
        this.limits = {
            accelRate: 2,            // Accel. Lim.（rpm/s）
            decelRate: 3,            // Decel. Lim.（rpm/s）
            loadUpFrom: 57, loadUpTo: 68, loadUpTime: 3,        // Load Up program（min）
            loadDownFrom: 57, loadDownTo: 68, loadDownTime: 2,  // Load Down program（min）
            critLo: 30, critHi: 37,  // 临界转速禁区
            critRiseSp: 37,          // 升速避下限时的 SETP
            critFallSp: 50,          // 降速避上限时的 SETP
            maxAhead: 68, maxAstern: 55,
            steadyMin: 21,
        };
        this.setp = this.rpmCmd;     // 实际送到调速器的转速给定（受各类限制约束）
        // 主机惯性决定的最大转速变化率：68 → 0 最快约 15 s（≈4.53 rpm/s），
        // 所有限制取消（Cancel Limits）时也按这个最快速率升降，不会瞬间跳变
        this.inertiaRate = 68 / 15;
        this._restTime = 0;          // 主机静止（|rpm| < 1）累计时长：过零反转过程中不重复起动
        this._cmdHold = 0;           // 车令保持不变的时长：拖车钟途中不自动起动（避免"拖过倒车区就反向起动"）
        this._lastCmdVal = 0;
        this._startDir = 1;          // 本次起动的转向（+1 正车 / −1 倒车，按车令符号）
        this.reverseSel = false;     // 换向车钟已选「倒车」且车钟入口有气（由气动页每帧写）
        this.activeLimiter = '';     // 当前正在执行的限制（主页右下角显示）
        this.stoppedTime = 0;              // 停机累计时长（s）—— 超过 slow turning 门槛则下次起动先慢转
        this.slowTurnStopMin = 20;         // 激活慢转的停机时间（min）
        this.slowTurnDurS = 10;            // 慢转持续时间（s）
        this.runHours = 1.4;
        this.rev = 5306;

        // 转速检测页（RPM Detector）—— 超速保护试验状态（两块面板共享同一台设备）
        this.overspeedTripped = false;   // 超速停车已动作（锁存）
        this.loLowLowShd = false;        // 监视报警系统执行的「滑油低低压」安保停车
        this.jcwLowShd = false;          // 冷却水 PS 断开 → 缸套水进口低压安保停车
        this.sldCauses = {};             // 监视系统"自动减速"的原因集合（温度回落后按 tagId 撤销）
        this.sldAwaitReset = false;      // 减速原因已消失、但减速动作锁存中（需车钟拉到 40 rpm 以下复位）
        this.sldPre = null;              // 慢降预报警（延时未到 → 主面板弹出可取消提示框）
        this.sldCancelled = false;       // Cancel SLD 在本轮"未触发的减速"上生效（暂停；释放后重新预报警）
        this.autoCancelLimits = false;   // 系统自动越控（应急倒车）→ 控制权面板指示灯自动点亮
        this.transferReq = null;         // 控制权转移请求 { from, to }（转移期间目标位置灯闪烁、蜂鸣器报警）
        this.cancelAlarmOn = { shd: false, sld: false, lim: false };   // 三个 Cancel 报警是否处于激活
        this.cancelSHDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.cancelSLDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.cancelLimBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.overspeedTest = {
            simOn: false,        // Rpm Simulate 开关
            simRpm: 65.0,        // 模拟转速值
            osTestOn: false,     // Overspeed Test 开关
            osTestRpm: 78.0,     // 超速试验值
            osLevel: 78.0,       // 超速动作值
            msg: '',             // 页面提示（拒绝操作/试验结果）
            msgUntil: 0,
        };

        this.lampTest = false;
        this.lampTestTimer = 0;

        this.lastOpPos = null;              // 最近一次操作来自哪个位置（供面板提示）
        this.refuseFlash = 0;               // 越权操作被拒绝的闪烁计时

        // 「控制权强制获取」：从非本位置抢控制权（机旁面板有该按钮）
        this.forceTake = false;
    }

    /**
     * 「启动系统」的重工况：**直接进入海上全速运行状态**（不经过起动过程）。
     *   · 气动侧（主起动阀工作 / 空气分配器工作 / 控制空气导通）由 `Ac600PneumaticSystem` 的
     *     `setBlock(false)` / `setTwoWay('mv2a', false)` / `setThreeWay('b', false)` 恢复；
     *   · 本方法负责遥控侧：控制权在驾驶台、三处车钟 NAV FULL、机旁调速手柄全速、主机稳定全速运行。
     */
    startSystem() {
        const NAV_FULL = TELEGRAPH[0].rpm;         // NAVIGATION FULL（68 rpm）
        // ① 备车条件：主起动阀 / 空气分配器在工作位、控制空气导通、盘车机脱开
        this.mainStartValveOk = true;
        this.airDistributorOk = true;
        this.controlAirVented = false;
        this.turningGearOut = true;
        this.startFail = false;
        this.startBlocked = false;
        this.engineReady = true;
        // 辅机停机原因（Engine Tripped）清零：由子系统状态在下一帧重新判定
        this.trip = { lo: false, tc: false, jcw: false, eicuA: false, eicuB: false };
        this._tripT = { lo: 0, jcw: 0, eicu: 0 };
        this._tripPrev = { lo: false, tc: false, jcw: false, eicuA: false, eicuB: false };

        // ② 控制权与车钟：驾驶台控制，三处车钟 / 机旁调速手柄都在全速
        this.controlPos = CONTROL_POS.BRIDGE;
        this.transferReq = null;
        this.engineMode = 'SEA';
        this.leverRpm = { BRIDGE: NAV_FULL, ECR: NAV_FULL, LOCAL: NAV_FULL };
        // 电子调速器：**直接初始化到「稳定」闭环**（不经过「起动」「发火 6 s」），
        // 油门开度取稳态值 22 + 0.9×给定（68 rpm ⇒ 83.2 %）
        this.governor = {
            out: Math.round((22 + NAV_FULL * 0.9) * 10) / 10,
            phase: 'STABLE', fireT: GOV_FIRE_HOLD, fired: true,
            integ: 0, sp: NAV_FULL, act: NAV_FULL,
        };
        this.localSpeed = NAV_FULL;
        this.leverIdx = 0;
        this.leverPos = 0;
        this.rpmCmd = NAV_FULL;
        this.setp = NAV_FULL;
        this.rpm = NAV_FULL;
        this.load = 22 + NAV_FULL * 0.9;

        // ③ 运行状态与各种锁存／报警全部清零
        this.running = true;
        this.starting = false;
        this.startTimer = 0;
        this.startAir = 28.3;
        this.mainStartValveOpen = false;
        this.slowTurning = false;
        this._airTurn = false;
        this._startAOn = false;
        this.startKnob = 'AUTO';
        this.stoppedTime = 0;
        this._restTime = 1;
        this._cmdHold = 1;
        this._lastCmdVal = this.rpmCmd;

        this.shutDown = false;
        this.slowDown = false;
        this.slowDownReq = false;
        this.sldCauses = {};
        this.sldAwaitReset = false;
        this.sldPre = null;
        this.sldCancelled = false;
        this.loLowLowShd = false;
        this.jcwLowShd = false;
        this.overspeedTripped = false;
        this._osTestArmed = true;
        this._osLevelTrip = null;
        this.emStopped = false;
        this.emStopLatched = false;
        this.emStopBy = null;
        this.emStopCoverOpen = false;

        this.cancelSHD = false;
        this.cancelSLD = false;
        this.cancelLimits = false;
        this.autoCancelLimits = false;
        this.cancelSHDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.cancelSLDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.cancelLimBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.cancelAlarmOn = { shd: false, sld: false, lim: false };
        this.shdResetArmed = false;
        this._shdStopAck = false;
        this._blkAlarm = true;

        this.loadLimit = false;
        this.loadLimitUp = false;
        this.activeLimiter = '';
        this.crashAsternOn = false;

        this.mistHigh = false;                     // 曲轴箱油雾浓度高（故障）清除
        this.loFilterClog = false;                 // 滑油滤器脏堵（故障）清除
        this._loFltT = 0;
        this._mistSldT = 0;
        this._mistPre = false;
        this._mistSld = false;

        // 辅助鼓风机 / 液压动力泵：回到遥控自动（主机全速 → 鼓风机停、电动泵停、机带泵供压）
        this.blowerPower = true;
        this.blowerMode = 'REMOTE';
        this.blowerCmdRun = false;
        this.blowerOverload = false;
        this.hpsPower = true;
        this.hpsMode = 'REMOTE';
        this.hpsCmdRun = false;
        this.hpsOverload = false;
        this.hydOil = 280;

        this.alarm = false;
        this.alarmText = '';
        this.messages = [];
        this.silenced = false;
        this.acked = true;

        if (this.overspeedTest) {
            this.overspeedTest.simOn = false;
            this.overspeedTest.osTestOn = false;
            this.overspeedTest.msg = '';
            this.overspeedTest.msgUntil = 0;
        }
    }

    // ═══════════════════════════════════════════════════════
    //  查询
    // ═══════════════════════════════════════════════════════

    get lever() { return TELEGRAPH[clamp(this.leverIdx, 0, TELEGRAPH.length - 1)]; }

    /**
     * 电动执行器是否处于遥控（油门由电子调速器控制）：
     * **只有「操纵地点在机旁 + 锁定臂在应急」才归机旁调油手轮**；
     * 操纵地点在集控室 / 驾驶台时，一律由电子调速器控制喷油（否则在集控室推车令会断油熄火）。
     */
    get govActive() { return !(this.isFuelLocal() && this.controlPos === CONTROL_POS.LOCAL); }

    /** 调速器输出（燃油指数 %）：电动执行器遥控时遵循电子调速器指令，否则用主机负荷近似 */
    get fuelIndex() {
        if (this.govActive && this.governor && typeof this.governor.out === 'number') {
            return Math.max(0, Math.min(110, this.governor.out));
        }
        return Math.max(0, Math.min(110, this.load));
    }

    /**
     * 主机遥控系统（**驾驶台**）自动操纵时序 —— 驱动气动页四只电磁阀：
     *   · **84 停车电磁阀**：车钟在 STOP、起动阻塞 / Eng. Not Ready / 自动停车 / 应急停车，
     *     或**空气分配器凸轮·燃油凸轮方向与车钟不一致** ⇒ 得电（停车、断油）；
     *   · **86 正车 / 88 倒车换向电磁阀**：转速 < 10 rpm 且凸轮方向与车钟不一致 ⇒ 得电换向，
     *     1 s 后换向到位 ⇒ 对应电磁阀失电；
     *   · **90 起动电磁阀**：上述条件都满足、且转速还没到发火转速 25 rpm ⇒ 得电，气缸起动阀工作、转速上升；
     *   · 转速超过 25 rpm ⇒ 90 断电，改由电子调速器给 30 % 起动油量（保持 6 s），之后进入转速闭环。
     */
    _stepRemoteSeq(dt) {
        const r = this.remote || (this.remote = {});
        r.stop84 = false;
        r.ahead86 = false;
        r.astern88 = false;
        r.start90 = false;
        r.reversing = false;
        if (this.controlPos !== CONTROL_POS.BRIDGE) { this._revT = 0; return; }   // 只有驾驶台遥控才自动驱动
        const act = Math.abs(this.rpm);
        const cmd = this.rpmCmd;
        const cmdStop = Math.abs(cmd) < 0.5 || this.engineMode === 'FWE';
        const notReady = this.startBlocked || !this.engineReady || this.shutDown
            || this.emStopped || this.engineTripped;
        const sign = (cmd > 0.5) ? 1 : ((cmd < -0.5) ? -1 : 0);
        // ── 换向：**转速 < 10 rpm** 才实施换向，凸轮方向跟随车令（1 s 到位）──
        if (!cmdStop && sign !== 0 && act < 10 && this._camDir !== sign) {
            this._revT = (this._revT || 0) + dt;
            if (this._revT >= 1) { this._camDir = sign; this._revT = 0; }
            else r.reversing = true;
        } else {
            this._revT = 0;
            if (sign !== 0 && this._camDir === 0) this._camDir = sign;
        }
        // ── 换向电磁阀：**只要手柄还在该车位就一直保持得电**（正车 86 / 倒车 88）──
        if (!cmdStop && sign > 0) r.ahead86 = true;
        if (!cmdStop && sign < 0) r.astern88 = true;
        // ── 车令与凸轮是否一致：**或门阀 50 输出有气**，或模型凸轮方向已跟随车令 ──
        // 凸轮方向已跟随车令 ⇒ 一致；方向未定时以**或门阀 50 输出有气**为准
        const camOk = sign !== 0 && (this._camDir === sign || (this._camDir === 0 && this.v50Air === true));
        // 不能起动的条件：车钟 STOP / 阻塞未备车 / 凸轮与车令不一致（换向中）
        const blocked = cmdStop || notReady || !camOk;
        const fired = !!(this.governor && this.governor.fired);
        // ── 84 停车电磁阀：**手柄离开 STOP 也不失电**，上述条件成立 或 **尚未发火** 时一直保持得电
        //    （换向 + 起动全程断油，只有转速升到发火转速才与 90 一起失电）
        r.stop84 = blocked || !fired;
        // ── 90 起动电磁阀：不阻塞、凸轮与车令一致、尚未发火 ⇒ 得电（起动空气带转）──
        r.start90 = !blocked && !fired && act < LOCAL_AIR_RPM;
        if (fired && !blocked && !this.shutDown && !this.emStopped && !this.engineTripped) {
            // 已发火（转速到发火转速以上）⇒ **84 与 90 同时失电**，进入喷油阶段
            r.stop84 = false;
            r.start90 = false;
        } else if (!camOk && this.governor) {
            // 凸轮与车令不一致（换向过程中）⇒ 重新进入换向 / 起动流程，凸轮到位后再发火
            this.governor.fired = false;
        }
    }

    /** 电子调速器的信号来源（80 号阀位置）：ECR（集控位）/ BRIDGE（驾控位） */
    setGovSource(src) {
        this.govSource = (src === 'ECR') ? 'ECR' : 'BRIDGE';
        return this.govSource;
    }

    /** 电子调速器的转速给定＝所选位置的驾驶台/集控台车钟 */
    govSetpoint() {
        const r = this.leverRpm ? this.leverRpm[this.govSource] : undefined;
        return (typeof r === 'number') ? r : (this.rpmCmd || 0);
    }

    /**
     * 电子调速器工作过程（每帧）：
     *  · 停油 / 停车 / 车钟在 STOP  ⇒ 油门开度指令 0 %
     *  · 起动阶段（起动空气转车）    ⇒ 0 %
     *  · 起动后转速超过发火切换转速（FIRE_RPM）⇒ 起动喷油量 30 %，保持 6 s
     *  · 之后进入转速闭环（PI，稳态 ≈ 22 + 0.9×|给定|，与负荷曲线一致）
     */
    _stepGovernor(dt) {
        const gv = this.governor || (this.governor = { out: 0, phase: 'STOP', fireT: 0, fired: false, integ: 0 });
        const act = Math.abs(this.rpm);
        const sp = this.govSetpoint();
        gv.sp = sp;
        gv.act = act;
        const cut = this.shutDown || this.emStopped || this.engineTripped;
        const halt = (ph) => {
            gv.phase = ph;
            gv.out = 0;
            gv.fireT = 0;
            gv.fired = false;
            gv.integ = 0;
        };
        if (cut) { halt('STOP'); return; }
        // ① 起动空气转车阶段 ⇒ 「起动」，油门 0 %
        if (this.starting) { halt('STARTING'); return; }
        // ①' 调速手柄在「起动」位：转速没到发火转速（25 rpm）前保持「起动」、油门 0 %；
        //     转速一超过 25 rpm ⇒ **自动点火**：30 % 起动喷油量保持 6 s，随后「稳定」把转速维持在自持转速
        if (this.startLever) {
            // **没有实际喷油（泵顶泄油阀有气 / 停油）时不算发火** —— 起动手柄在「起动」位时
            // 64 号阀在上位、泄油阀有气，此时只有起动空气带转，转速再高也不会「点着」
            const hasFuel = (typeof this.fuelInject === 'number') && this.fuelInject > 0.01;
            if (!gv.fired && (act <= FIRE_RPM || !hasFuel)) { halt('STARTING'); return; }
            // 发火后又熄火（转速掉到自持转速以下）⇒ 重新回到「起动」，等起动空气再带起来
            // 只有真正掉到自持转速以下很多（−8）才算熄火重新带转，否则「起动」位会在 25 rpm 附近来回抖
            if (gv.fired && act <= SELF_SUSTAIN_RPM - 8) { halt('STARTING'); return; }
            if (!gv.fired) { gv.fired = true; gv.fireT = 0; }
            if (gv.fireT < GOV_FIRE_HOLD) {
                gv.fireT = Math.min(999, gv.fireT + dt);
                gv.phase = 'FIRING';
                gv.out = GOV_START_FUEL;
                return;
            }
            gv.phase = 'STABLE';
            const e0 = clamp(SELF_SUSTAIN_RPM - act, -8, 8);
            gv.out = Math.round(clamp(22 + 0.9 * act + 0.7 * e0 + gv.integ, 0, 110) * 10) / 10;
            return;
        }
        // ② 车钟在停车位（给定 0）或主机未转 ⇒ 停油
        if (Math.abs(sp) < 0.5) { halt('STOP'); return; }
        // 给定 > 0 但主机还没转起来（自动起动前的 0.4 s 等待 / 起动空气转车）⇒ 仍算「起动」；
        // 起动空气正在带转（_cylTurn / _airTurn）时要继续往下判「是否已到发火转速」
        if (!this.running && !this._airTurn && !this._cylTurn) { halt('STARTING'); return; }
        // ③ 调速区：
        //   · **驾驶台遥控**（没有「起动」位）⇒ 转速升到发火转速 25 rpm 才开始喷油：
        //     30 % 起动油量保持 6 s，之后进入转速闭环；
        //   · 集控室 / 机旁（点火已在「起动」位完成）⇒ 直接进入稳定闭环
        if (!gv.fired) {
            if (this.controlPos === CONTROL_POS.BRIDGE && act < FIRE_RPM) {
                gv.phase = 'STARTING';
                gv.out = 0;
                return;
            }
            gv.fired = true;
            gv.fireT = 0;
        }
        if (gv.fireT < GOV_FIRE_HOLD) {
            gv.fireT = Math.min(999, gv.fireT + dt);
            gv.phase = 'FIRING';
            gv.out = GOV_START_FUEL;
            return;
        }
        gv.phase = 'STABLE';
        // 转速闭环：**以实际转速为主**（base = 22 + 0.9·|实际|，与负荷曲线一致），
        // 偏差只做小幅修正并**限幅 ±8 rpm** —— 长加速（加速率 / Load Up 限制）过程中
        // 转速慢慢升、油门开度就跟着慢慢加，不会被大偏差一下顶到 95 % 以上
        const err = Math.abs(sp) - act;
        // 积分只在接近给定时小幅修正，并**持续泄漏**（稳态回到 base 值，不会把开度顶高）
        if (Math.abs(err) < 1.5 && Math.abs(sp) > 0.5) gv.integ += err * 0.3 * dt;
        gv.integ = clamp(gv.integ * Math.max(0, 1 - dt * 0.8), -6, 6);
        const e = clamp(err, -8, 8);
        const out = 22 + 0.9 * act + 0.7 * e + gv.integ;
        gv.out = Math.round(clamp(out, 0, 110) * 10) / 10;
    }

    /** 扫气压力（bar）—— 由转速推算（0 rpm→0.02，68 rpm→2.4） */
    get scavAir() { return 0.02 + Math.max(0, Math.min(68, this.rpm)) / 68 * 2.38; }

    get stateText() {
        if (this.starting) return 'Starting';
        if (this._airTurn) {
            // 只有**机旁起动旋钮打到「冲车 / 慢转」**才算 Blowing / Slow Turning；
            // 遥控（驾驶台 / 集控室）的气缸起动阀带转、机旁起动位带转一律仍显示 **Starting**
            if (this.startKnob === 'BLOW' && this.controlPos === CONTROL_POS.LOCAL) return 'Blowing';
            if (this.startKnob === 'SLOW' && this.controlPos === CONTROL_POS.LOCAL) return 'Slow Turning';
            return 'Starting';
        }
        if (this.emStopped) return 'Emergency Stop';
        if (this.engineTripped) return 'Engine Tripped';
        if (this.rpm > 5) return 'Running';
        if (this.rpm < -5) return 'Running (Astern)';
        return this.engineReady ? 'Ready for Start' : 'Stopped';
    }

    // ── 辅机缺失 / 起动阻塞 / 备车条件（Engine State 页与状态条共用）──

    /**
     * 各「停机原因」的**实时**判定（未计延时）：
     *   lo / tc    主机滑油系统未运行（或出口压力未建立）→ MAIN L.O. / T/C LUB.OIL
     *   jcw        缸套冷却水进口压力未建立（PS 断开）→ J.C.F.W. INLET LOW PRESS
     *   eicuA/B    液压控制油压力未建立（HPS 动力泵停机 / 油压衰减）→ EICU A / B 不可越控停车
     */
    _tripCausesRaw() {
        const A = this.auxSupply || {};
        const hpsOk = this.hydOil > 100 || !!this.hpsRun;      // 液压油压力建立（≥100 bar）
        const loOk = A.lo !== false;
        const jcwOk = A.jcw !== false;
        return { lo: !loOk, tc: !loOk, jcw: !jcwOk, eicuA: !hpsOk, eicuB: !hpsOk };
    }

    /** 主机是否处于「停机（Engine Tripped）」：辅机缺失 / 安保停车 / 应急停车 / 超速 */
    get engineTripped() {
        const t = this.trip || {};
        return !!(t.lo || t.tc || t.jcw || t.eicuA || t.eicuB)
            || !!this.emStopped || !!this.emStopLatched
            || !!(this.shutDown && !this.cancelSHD)
            || !!this.overspeedTripped;
    }

    /** 起动阻塞（Engine Blocked）各原因 */
    get blockCauses() {
        return {
            dist: !this.airDistributorOk,        // 空气分配器不在工作位
            msv: !this.mainStartValveOk,         // 主起动阀阻塞
            gear: !this.turningGearOut,          // 盘车机合上
            ctrlAir: !!this.controlAirVented,    // 控制空气被卸放
        };
    }

    /** 主机是否能转动（Engine Blocked）：主起动阀 / 空气分配器 / 控制空气 / 盘车机 */
    get engineBlocked() {
        const b = this.blockCauses;
        return !!(b.dist || b.msv || b.gear || b.ctrlAir);
    }

    /** 起动空气压力低（< 2 MPa） */
    get startAirLow() { return this.startAir < (this.startAirMin || START_AIR_MIN); }

    /** Engine not ready ECS：停机状态下备车条件未全部满足（运行中不亮） */
    get engineNotReadyECS() {
        if (this.running || this.starting) return false;
        return !this.engineReady;
    }

    /**
     * 辅机子系统状态回送（由各页面组件每帧调用）：
     *   `setAuxSupply('lo', on)`  — 页 10 主机滑油 MIMIC（泵运行且出口压力建立）
     *   `setAuxSupply('jcw', on)` — 页 11 缸套冷却水 MIMIC / 过程模型（水流开关 PS 接通）
     */
    setAuxSupply(key, on) {
        if (!this.auxSupply) this.auxSupply = { lo: true, jcw: true };
        if (!(key in this.auxSupply)) return false;
        const v = !!on;
        if (this.auxSupply[key] === v) return v;
        this.auxSupply[key] = v;
        if (!this._tripT) this._tripT = { lo: 0, jcw: 0, eicu: 0 };
        this._tripT[key] = 0;                 // 重新计时（恢复/消失都从 0 开始计延时）
        return v;
    }

    /**
     * 停机原因判定：带延时（滑油 2.5 s、缸套水用 Param. Change → Safety 的延时、液压 2.5 s），
     * 并按「新出现 / 已恢复」维护报警栏（未应答保持红色，已应答时恢复即清除）。
     */
    _syncAuxTrip(dt) {
        const raw = this._tripCausesRaw();
        if (!this._trip) this.trip = { lo: false, tc: false, jcw: false, eicuA: false, eicuB: false };
        if (!this._tripT) this._tripT = { lo: 0, jcw: 0, eicu: 0 };
        const jcwDelay = this.getSafetyDelay ? this.getSafetyDelay('shd-jcw', JCW_TRIP_DELAY) : JCW_TRIP_DELAY;
        const tick = (v, d, cur) => (v ? Math.min(d, cur + dt) : 0);

        this._tripT.lo = tick(raw.lo, AUX_TRIP_DELAY, this._tripT.lo);
        this._tripT.jcw = tick(raw.jcw, jcwDelay, this._tripT.jcw);
        this._tripT.eicu = tick(raw.eicuA, AUX_TRIP_DELAY, this._tripT.eicu);

        this.trip.lo = raw.lo && this._tripT.lo >= AUX_TRIP_DELAY;
        this.trip.tc = this.trip.lo;                       // 增压器滑油与主滑油同一油路
        this.trip.jcw = raw.jcw && this._tripT.jcw >= jcwDelay;
        this.trip.eicuA = raw.eicuA && this._tripT.eicu >= AUX_TRIP_DELAY;
        this.trip.eicuB = this.trip.eicuA;

        // 报警栏：新出现的原因进入（未确认红色），消失的原因按应答状态清除 / 转 NORMAL
        const prev = this._tripPrev || {};
        const keys = ['lo', 'tc', 'jcw', 'eicuA', 'eicuB'];
        let changed = false;
        for (const k of keys) {
            const now = !!this.trip[k], was = !!prev[k];
            const txt = TRIP_TEXT[k];
            if (now && !was) {
                this.acked = false;
                this.silenced = false;
                this.messages = [`${txt}, SHUTDN`, ...(this.messages || []).filter((m) => !String(m).startsWith(txt))].slice(0, 2);
                this.alarm = true;
                this.alarmText = this.messages[0] || '';
                changed = true;
            } else if (!now && was) {
                const has = (this.messages || []).some((m) => String(m).startsWith(txt));
                if (has) {
                    if (this.acked) this.messages = (this.messages || []).filter((m) => !String(m).startsWith(txt));
                    else this.messages = (this.messages || []).map((m) => (String(m).startsWith(txt) ? `${txt}, NORMAL` : m));
                    if (!(this.messages || []).length) { this.alarm = false; this.alarmText = ''; }
                    else this.alarmText = this.messages[0];
                }
                changed = true;
            }
        }
        if (changed || !this._tripPrev) this._tripPrev = { ...this.trip };
        if (changed && (this.messages || []).some((m) => /SHUTDN$/.test(m))) this.alarm = true;
    }

    /**
     * 备车条件统一计算（每帧）：
     *   Start Blocked = Engine Tripped / Engine Blocked / 起动空气 < 2 MPa
     *                 /（停机时）辅助鼓风机未运行 / HPS 未建压 / 副车钟在 FWE（完车，**仅驾驶台**）
     *   Ready for Start = Start Blocked 复位（即上列条件全部满足）
     * ⚠ At Sea 与 Standby **都算可操作工况**（停机时只要不在 FWE 即可备车完成）；
     * ⚠ 副车钟在 FWE（完车）时：**只有操纵权在驾驶台才判未备车**（Engine Not Ready）；
     *   操纵权在集控室 / 机旁时，完车状态仍可操纵主机（Engine Ready）；
     *   Engine not ready ECS 亮红 ⇔ Start Blocked 亮红（二者是同一件事的两个指示）
     */
    _syncReadiness() {
        const tripped = this.engineTripped;
        const blocked = this.engineBlocked;
        const airLow = this.startAirLow;
        const stopped = !this.running && !this.starting && Math.abs(this.rpm) < 1;   // 完全静止才算停机
        // 副车钟 FWE（完车）只限制**驾驶台**操纵：集控室 / 机旁在完车状态下仍可操纵主机
        const auxOk = !!this.blowerRun && !!this.hpsRun
            && (this.engineMode !== 'FWE' || this.controlPos !== CONTROL_POS.BRIDGE);
        this.startBlocked = tripped || blocked || airLow || (stopped && !auxOk);
        this.engineReady = !this.startBlocked;
    }

    /** 该位置是否有操纵权 */
    canOperate(where) { return this.controlPos === where; }

    get anyAlarm() { return !!this.alarm; }
    /** 报警闪烁相位（未确认时闪） */
    get blink() { return Math.floor(Date.now() / 500) % 2 === 0; }

    // ═══════════════════════════════════════════════════════
    //  操作
    // ═══════════════════════════════════════════════════════

    /** 切换控制位置（三处互斥） */
    /**
     * 请求把控制权转移到 to（由**当前控制位置**的面板按下目标位置按钮触发）。
     * 再次按同一目标 → 取消请求（控制权留在原位置）。
     */
    requestTransfer(to) {
        if (!to) return false;
        if (to === this.controlPos) { this.transferReq = null; return false; }
        if (this.transferReq && this.transferReq.to === to) { this.transferReq = null; return false; }
        this.transferReq = { from: this.controlPos, to, by: 'give' };
        return true;
    }

    /**
     * 控制位置转移：某面板按下某个位置键。
     * @param me  本面板所在位置（BRIDGE / ECR / LOCAL）
     * @param pos 被按下的位置键
     * @returns 'give'|'take'|'ok'|'mismatch'|'cancel'|'blocked'|'none'
     *
     * 规则：
     *  · 驾驶台 ↔ 集控室：双向自由 —— 控制位置面板按对方位置 = GIVE 请求；对方面板按自己位置 = TAKE 请求；
     *    另一方按自己位置键确认（GIVE 请求 → 目标 TAKE；TAKE 请求 → 原控制位置 GIVE）。
     *  · 集控室 ↔ 机旁：控制权在集控室时，集控室按 Local = GIVE、机旁按 Local = TAKE 都有效；
     *    控制权在机旁时，**其它位置按自己的键 TAKE 无效**，只能由机旁按键 GIVE。
     */
    pressPosButton(me, pos) {
        // 控制地点由气动操纵系统的 100 / 80 号阀直接决定 ⇒ GIVE / TAKE 一律不受理
        if (this.controlFromValve) { this.transferReq = null; return 'none'; }
        const from = this.controlPos;
        const req = this.transferReq;
        if (!pos) return 'none';

        // ① 已有请求：判断是否是"确认 / 取消"
        if (req && req.to === pos) {
            if (req.by === 'give' && me === req.to) return this._finishTransfer(req) ? 'ok' : 'mismatch';
            if (req.by === 'take' && me === req.from) return this._finishTransfer(req) ? 'ok' : 'mismatch';
            // 发起方再按一次同一目标 → 取消
            if ((req.by === 'give' && me === req.from) || (req.by === 'take' && me === req.to)) {
                this.transferReq = null;
                return 'cancel';
            }
            return 'none';
        }

        // ② 按自己当前控制位置：取消请求或无事
        if (pos === from) {
            if (req) { this.transferReq = null; return 'cancel'; }
            return 'none';
        }

        // ③ 发起请求
        if (me === from) {                       // 控制位置面板 → 交出（GIVE）
            this.transferReq = { from, to: pos, by: 'give', me };
            return 'give';
        }
        if (me === pos) {                        // 目标位置面板 → 要权（TAKE）
            if (from === CONTROL_POS.LOCAL) return 'blocked';   // 机旁控制时只能由机旁交出
            this.transferReq = { from, to: pos, by: 'take', me };
            return 'take';
        }
        return 'none';
    }

    /** 完成转移（校验车钟一致） */
    _finishTransfer(req) {
        const to = req.to;
        const ref = this.leverRpm[req.from];
        const ok = (to === CONTROL_POS.LOCAL)
            ? this.localCompatible            // 机旁为按键式车钟：按档位相容规则，不要求连续一致
            : Math.abs((this.leverRpm[to] ?? ref) - ref) <= 1;
        if (!ok) return false;
        this.transferReq = null;
        this.setControlPos(to);
        return true;
    }

    /**
     * 目标位置面板按自己的位置按钮 → 确认接管。
     * 要求两边车钟一致（≤1 rpm），否则不接管（继续闪烁、蜂鸣器继续响）。
     */
    confirmTransfer(to) {
        const req = this.transferReq;
        if (!req || req.to !== to) return false;
        if (req.by === 'take') return this._finishTransfer(req);   // 原控制位置 GIVE 确认
        const ref = this.leverRpm[req.from];
        const ok = (to === 'LOCAL')
            ? this.localCompatible            // 机旁为按键式车钟：按档位相容规则，不要求连续一致
            : Math.abs((this.leverRpm[to] ?? ref) - ref) <= 1;
        if (!ok) return false;
        this.transferReq = null;
        this.setControlPos(to);          // 内部会把当前给定写入新位置手柄（LEVER 不跳变）
        return true;
    }

    cancelTransfer() { this.transferReq = null; }

    /** 车令 → 最近档位索引（0 = NAV FULL … 5 = STOP … 10 = EM'CY ASTERN） */
    _idxOf(rpm) {
        let best = 0, bd = Infinity;
        TELEGRAPH.forEach((t, i) => {
            const d = Math.abs(t.rpm - (rpm == null ? 0 : rpm));
            if (d < bd) { bd = d; best = i; }
        });
        return best;
    }

    /**
     * 机旁（按键式车钟）与 ECR 的档位相容：
     *   · ECR 在 STOP → 机旁必须也在 STOP；
     *   · ECR 不在 STOP → 机旁当前档位与 ECR 档位相差不超过 2 档。
     */
    get localCompatible() {
        const STOP_IDX = TELEGRAPH.findIndex((t) => t.rpm === 0);
        const iEcr = this._idxOf(this.leverRpm.ECR);
        const iLoc = this._idxOf(this.leverRpm.LOCAL);
        if (iEcr === (STOP_IDX < 0 ? 5 : STOP_IDX)) return iLoc === iEcr;
        return Math.abs(iEcr - iLoc) <= 2;
    }

    /** 各位置车钟是否一致（与"主车钟"=控制位置比较，>1 rpm 视为不一致） */
    get leverMismatch() {
        const ref = this.leverRpm[this.controlPos];
        return ['BRIDGE', 'ECR', 'LOCAL'].some((k) => k !== this.controlPos
            && Math.abs((this.leverRpm[k] ?? ref) - ref) > 1);
    }

    /**
     * 车钟报警蜂鸣器：
     *   · 正在转移控制位置 → 响；
     *   · 控制权在 ECR：**ECR 与驾驶台车令相差 > 1 rpm** 才响（与机旁无关）；
     *   · 控制权在 LOCAL：按"机旁按键式"相容规则（ECR 在 STOP 时机旁必须 STOP；
     *     不在 STOP 时档位差 ≤ 2 档），不相容才响；
     *   · 控制权在驾驶台：不响。
     */
    /**
     * 蜂鸣器：**只有车钟操作 / 控制权转换 / 副车钟操作**（条件满足时）才鸣响，其它报警一律不触发。
     *  · 控制权转换进行中 → 响；
     *  · 控制权在 ECR：ECR 与驾驶台车钟差 > 1 rpm → 响（车钟不一致）；
     *  · 控制权在 LOCAL：按机旁按键式车钟相容规则（`localCompatible`）→ 不相容则响；
     *  · 控制权在驾驶台：不响。
     */
    get buzzerOn() {
        if (this.transferReq) return true;
        if (this.modeReq) return true;                     // 副车钟（工况）请求待回令
        if (this.controlPos === 'ECR') {
            return Math.abs(this.leverRpm.ECR - this.leverRpm.BRIDGE) > 1;
        }
        if (this.controlPos === 'LOCAL') return !this.localCompatible;   // 副车钟（机旁按键式车钟）不相容
        return false;                     // 驾驶台控制：不响
    }

    setControlPos(pos) {
        if (!pos || this.controlPos === pos) return false;
        this.controlPos = pos;
        this.forceTake = false;
        this.lastOpPos = pos;
        // 无扰转移：新位置手柄对齐当前给定（LEVER 不跳变），此后只有该位置的车钟能改变 LEVER
        if (this.leverRpm) this.leverRpm[pos] = this.rpmCmd;
        // 机旁调速手柄**不跟随控制权转移自动变化**，必须人工拖动（保持原位置）
        this._syncCmdFromLever();
        return true;
    }

    /** 控制地点由 100 / 80 号阀直接决定（气动操纵系统页调用），不经 GIVE / TAKE */
    setControlFromValve(pos) {
        const p2 = (pos === CONTROL_POS.ECR) ? CONTROL_POS.ECR
            : (pos === CONTROL_POS.LOCAL) ? CONTROL_POS.LOCAL : CONTROL_POS.BRIDGE;
        if (this.controlPos === p2) return false;
        this.controlPos = p2;
        this.forceTake = false;
        this.transferReq = null;
        this.lastOpPos = p2;
        if (this.leverRpm) this.leverRpm[p2] = this.rpmCmd;   // 无扰：新手柄对齐当前给定
        this._syncCmdFromLever();
        return true;
    }

    /** 控制权强制获取（机旁面板） */
    forceTakeControl() {
        if (this.controlFromValve) return;
        this.forceTake = true;
        this.controlPos = CONTROL_POS.LOCAL;
        this.lastOpPos = CONTROL_POS.LOCAL;
    }

    /** 本位置车钟的连续位置（0…10） */
    leverPosAt(where) { return rpmToPos(this.leverRpm[where || this.controlPos] ?? this.rpmCmd); }

    /**
     * 设定某位置的车钟（连续值）。
     * 各位置车钟都能自由拖动；**只有控制位置的车钟会改写主机给定（LEVER）**。
     * `noCmd = true` 时只移动手柄、不改写主机给定（机旁 11 档车钟"只对车令"用）。
     */
    setLeverAt(rpm, where, noCmd) {
        const w = where || this.controlPos;
        const top = TELEGRAPH[0].rpm;
        const bottom = TELEGRAPH[TELEGRAPH.length - 1].rpm;
        const val = Math.round(clamp(rpm, bottom, top) * 10) / 10;
        this.leverRpm[w] = val;
        this.lastOpPos = w;
        if (w === this.controlPos && !noCmd) {
            this._syncCmdFromLever();
            this._checkCrashAstern(val);
            if (Math.abs(this.rpmCmd) < 0.5) this._shdStopAck = true;   // 人工把车钟拉回 STOP
        }
        return val;
    }

    /**
     * 副车钟（航行工况）能否切到 mode：
     *  · SEA     —— 驾驶台车钟已在 **NAV FULL**；
     *  · STANDBY —— 主机**已停车**（|rpm| < 1 且未运行）；
     *  · FWE     —— **主起动阀与空气分配器都关闭**。
     */
    canSelectMode(mode) {
        if (mode === 'SEA') return Math.round(this.leverRpm.BRIDGE) === TELEGRAPH[0].rpm;
        if (mode === 'STANDBY') return true;   // 机动备车：本仿真不要求主机停车（演示中满速也可转备车）
        if (mode === 'FWE') return !this.mainStartValveOk && !this.airDistributorOk;
        return false;
    }

    /**
     * 副车钟（工况）切换：**只在驾驶台与集控室之间**进行，机旁只显示不参与。
     *  · 任一方按下工况按钮 → 发出请求（`modeReq`），另一方按同一工况 → 回令后生效（常亮）；
     *  · 按当前已生效的工况 → 取消请求；
     *  · 条件不满足（见 canSelectMode）→ 不受理，返回 'blocked'。
     * @returns 'req' | 'ok' | 'cancel' | 'blocked' | 'none'
     */
    requestEngineMode(mode, by) {
        if (!mode) return 'none';
        const who = (by === CONTROL_POS.ECR) ? CONTROL_POS.ECR : CONTROL_POS.BRIDGE;
        const req = this.modeReq;
        // 回令：对方按下同一工况
        if (req && req.to === mode && req.by !== who) {
            if (!this.canSelectMode(mode)) return 'blocked';
            this.engineMode = mode;
            this.modeReq = null;
            return 'ok';
        }
        // 再按一次同一请求 → 取消
        if (req && req.to === mode && req.by === who) { this.modeReq = null; return 'cancel'; }
        // 按当前工况 → 取消请求
        if (mode === this.engineMode) { if (req) { this.modeReq = null; return 'cancel'; } return 'none'; }
        if (!this.canSelectMode(mode)) return 'blocked';
        this.modeReq = { to: mode, by: who };
        return 'req';
    }

    /**
     * 手动降速请求（机旁矩阵「手动降速请求」）：**与自动减速完全同一套动作** ——
     * 置 `slowDown`、减速到 40 rpm、报警栏 `MANUAL SLOW DOWN, SLOWDN` + `SLOWDOWN ACTIVE, ACTIVE`；
     * 撤销时按 `safetyClear` 恢复（锁存，车钟拉到 40 rpm 以下才复位）。
     */
    setManualSlowDown(on) {
        this.slowDownReq = !!on;
        if (on) {
            this.safetyAction('SLD', 'MANUAL-SLD');
        } else {
            this.sldCauses = this.sldCauses || {};
            if (this.sldCauses['MANUAL-SLD']) this.safetyClear('SLD', 'MANUAL-SLD');
        }
        return this.slowDownReq;
    }

    /**
     * 机旁调速手柄（大表盘）：**只给转速、不动车钟**（`leverRpm.LOCAL` 保持不动）。
     * 只有控制权在机旁时才改写主机给定 `rpmCmd`；否则仅记录手柄位置。
     */
    setLocalSpeed(rpm) {
        const top = TELEGRAPH[0].rpm;
        const bottom = TELEGRAPH[TELEGRAPH.length - 1].rpm;
        const val = Math.round(clamp(rpm, bottom, top) * 10) / 10;
        this.localSpeed = val;
        this.lastOpPos = CONTROL_POS.LOCAL;
        if (this.controlPos === CONTROL_POS.LOCAL) {
            this.rpmCmd = val;
            let best = 0, bd = Infinity;
            TELEGRAPH.forEach((t, i) => {
                const d = Math.abs(t.rpm - val);
                if (d < bd) { bd = d; best = i; }
            });
            this.leverIdx = best;
            this.leverPos = rpmToPos(val);
        }
        return val;
    }

    /** 连续给定（车钟手柄拖动）：任意位置都可自由拖动；仅控制位置影响主机给定 */
    setLeverContinuous(rpm, where) {
        return this.setLeverAt(rpm, where) !== undefined;
    }

    /** 某位置车钟吸附到最近档（仅当相差 ≤1 rpm 时） */
    snapLeverAt(where) {
        const w = where || this.controlPos;
        const cur = this.leverRpm[w] ?? this.rpmCmd;
        let best = 0, bd = Infinity;
        TELEGRAPH.forEach((t, i) => {
            const d = Math.abs(t.rpm - cur);
            if (d < bd) { bd = d; best = i; }
        });
        if (bd <= 1) return this.setLeverById(TELEGRAPH[best].id, w);
        return false;
    }

    /** 把控制位置车钟同步为主机给定（rpmCmd / leverIdx / leverPos） */
    _syncCmdFromLever() {
        const w = this.controlPos;
        const rpm = (w === CONTROL_POS.LOCAL)
            ? this.rpmCmd            // 机旁：给定保持不变，手柄由人工操作后再改写给定
            : ((this.leverRpm && this.leverRpm[w] !== undefined) ? this.leverRpm[w] : this.rpmCmd);
        this.rpmCmd = Math.round(rpm * 10) / 10;
        let best = 0, bd = Infinity;
        TELEGRAPH.forEach((t, i) => {
            const d = Math.abs(t.rpm - this.rpmCmd);
            if (d < bd) { bd = d; best = i; }
        });
        this.leverIdx = best;
        this.leverPos = rpmToPos(this.rpmCmd);
    }

    /** 车钟提档 / 降档（dir=+1 提档、-1 降档）：作用在 where（默认控制位置）的车钟上 */
    stepLever(dir, where) {
        const w = where || this.controlPos;
        const cur = rpmToPos(this.leverRpm[w] ?? this.rpmCmd);
        const next = clamp(Math.round(cur) - dir, 0, TELEGRAPH.length - 1);
        this.setLeverById(TELEGRAPH[next].id, w);
        return true;
    }

    /**
     * 直接设定档位（按档位名）。
     * `noCmd = true` 时只动本位置手柄，**不改写主机给定**（机旁车钟纯对车令）。
     */
    setLeverById(id, where, noCmd) {
        const i = TELEGRAPH.findIndex(t => t.id === id);
        if (i < 0) return false;
        const w = where || this.controlPos;
        this.leverRpm[w] = TELEGRAPH[i].rpm;
        this.lastOpPos = w;
        if (w === this.controlPos && !noCmd) {
            this._checkCrashAstern(TELEGRAPH[i].rpm);
            this.rpmCmd = TELEGRAPH[i].rpm;
            this.leverIdx = i;
            this.leverPos = i;
            if (Math.abs(this.rpmCmd) < 0.5) this._shdStopAck = true;   // 人工把车钟拉回 STOP
        }
        return true;
    }

    /**
     * 应急操作（Crash astern）：车钟从 NAV FULL 直接拉到 EM'CY ASTERN → 触发应急操作，
     * **Cancel Limits 自动生效**（面板 Cancel Limits 指示灯随之点亮），限制全部取消以便最快响应。
     */
    crashAstern() {
        this.crashAsternOn = true;
        this.cancelLimits = true;
        this.cancelLimBy = { BRIDGE: false, ECR: false, LOCAL: false };
        this.autoCancelLimits = true;      // 系统自动越控：仅点亮控制权面板的 Cancel Limits 指示灯
        this.activeLimiter = '';
        this._navFullAt = 0;
        return true;
    }

    /**
     * 车钟在 NAV FULL ↔ EM'CY ASTERN 之间的"直接放车"检测：
     * 记下最近一次停在 NAV FULL 的时刻，若 3 s 内直接落到 EM'CY ASTERN → 触发 crashAstern()。
     */
    _checkCrashAstern(val) {
        const topR = TELEGRAPH[0].rpm;                       // NAV FULL = 68
        // 倒车全速（FULL ASTERN = −51）及更下（EM'CY ASTERN = −55）都算
        if (val >= topR - 0.5) { this._navFullAt = Date.now(); return; }
        if (val <= CRASH_ASTERN_TO && this._navFullAt && Date.now() - this._navFullAt < 3000) {
            this.crashAstern();
        }
    }

    /** 改变转速给定 ±2 rpm（RPM CMD 上下箭头） */
    stepRpmCmd(delta) {
        this.setLeverAt(this.rpmCmd + delta, this.controlPos);
        return this.rpmCmd;
    }


    /** 主机起动（按「起动」或机旁「慢转起动」） */
    /**
     * 本次起动的转向：车令有符号时按车令；
     * 车令为 0（集控室手柄在「起动」位，速度由手柄另给）时按**换向车钟**（reverseSel）判断。
     */
    _startDirection() {
        if (this.rpmCmd < -0.5) return -1;
        if (this.rpmCmd > 0.5) return 1;
        return this.reverseSel ? -1 : 1;
    }

    startEngine(slow = false) {
        if (this.starting) return false;
        // 换向车钟在停车位、且 1 号气缸起动阀没气 ⇒ 起动空气进不到气缸，不能起动
        if (this.startPermit === false) { this.startBlocked = true; return false; }
        if (this.emStopped) { this.raiseAlarm('机旁紧急停车未复位，禁止起动'); this.startBlocked = true; return false; }
        if (this.engineTripped) { this.raiseAlarm('主机停车故障（Engine Tripped）未排除，禁止起动'); this.startBlocked = true; return false; }
        if (!this.turningGearOut) { this.raiseAlarm('盘车机未脱开，禁止起动'); this.startBlocked = true; return false; }
        if (!this.airDistributorOk) { this.raiseAlarm('空气分配器不在工作位，禁止起动'); this.startBlocked = true; return false; }
        if (!this.mainStartValveOk) { this.raiseAlarm('主起动阀不在工作位，禁止起动'); this.startBlocked = true; return false; }
        if (this.controlAirVented) { this.raiseAlarm('控制空气未导通，禁止起动'); this.startBlocked = true; return false; }
        if (this.startAirLow) { this.raiseAlarm('起动空气压力过低，不能起动'); this.startBlocked = true; return false; }
        this.startBlocked = false;
        this.starting = true;
        this._startDir = this._startDirection();                    // 倒车车令 / 换向车钟在倒车 ⇒ 反向起动
        // 试验只在停机状态进行：一旦起动，自动结束超速保护试验
        if (this.overspeedTest) { this.overspeedTest.simOn = false; this.overspeedTest.osTestOn = false; }
        this.slowTurning = !!slow;
        this.startTimer = 0;
        this.mainStartValveOpen = true;
        this._startAOn = true;                                     // 起动电磁阀 A 得电（到发火转速才失电）
        return true;
    }

    /**
     * 计算 SETP（限制后的转速给定）并按限制逐步逼近车令：
     *  · 车令落在临界转速禁区：升速避下限（SETP=37）、降速避上限（SETP=50）
     *  · 升速：SETP < 57 → 加速度限制（accelRate）；≥57 → Load Up program 速率
     *  · 降速：SETP > 57 → Load Down program 速率；≤57 → 减速度限制（decelRate）
     */
    _stepSetp(dt) {
        const L = this.limits || {};
        const cmd = this.rpmCmd;
        const cur = (typeof this.setp === 'number') ? this.setp : cmd;
        const inCrit = (v) => v >= (L.critLo ?? 30) && v <= (L.critHi ?? 37);

        // 方向判定：按实际转速趋势（升速 / 降速）
        const prev = (typeof this._prevRpm === 'number') ? this._prevRpm : this.rpm;
        const trend = this.rpm - prev;
        this._prevRpm = this.rpm;

        // 目标：默认就是车令；车令落禁区时按方向避让
        let target = cmd;
        let why = '';
        if (inCrit(cmd) && Math.abs(this.rpm) > 1) {
            const rising = Math.abs(trend) > 0.01 ? (trend > 0) : (cmd >= cur);
            target = rising ? (L.critRiseSp ?? 37) : (L.critFallSp ?? 50);
            why = 'Crit. Speed';
        }

        // 最低稳定运行转速（MSRS）：车令不是 0、但低于该值时，**调速器输出给定保持在最低稳定转速**
        //   · 车令 = 0（STOP）仍给 0 → 主机停车，不受此限
        //   · 正/倒车对称（−5 rpm 的车令同样给到 −21 rpm）
        //   · **只在主机已起动成功、开始点火后才生效**：冲车 / 慢转（起动空气带转）与盘车机带转不遵循
        const msrsActive = !this._airTurn && !this._tgDriven && (this.running || this.starting)
            && !this.isLocalManual();      // 机旁应急操纵给的是油量，不套用最低稳定转速
        const steadyMin = Math.abs(L.steadyMin ?? 21);
        if (msrsActive && Math.abs(target) > 0.5 && Math.abs(target) < steadyMin) {
            target = Math.sign(target) * steadyMin;
            if (!why) why = 'Min. Speed';
        }

        // 慢降（自动减速）：给定压到 40 rpm，并按减速度限制快速下降（不走 Load Down 程序）
        if (this.slowDown) {
            if (target > 40) target = 40;
            const stepSld = Math.abs(L.decelRate ?? 3) * dt;
            this.setp = cur + clamp(target - cur, -stepSld, stepSld);
            this.activeLimiter = 'Slow Down';
            return;
        }

        // Cancel Limits 越控：加速/减速/Load Up/Down 等速率限制一律取消（临界转速避让与最低稳定转速仍有效）
        if (this.cancelLimits) {
            this.setp = target;
            this.activeLimiter = why;
            return;
        }

        const diff = target - cur;
        if (Math.abs(diff) < 0.05) {
            this.setp = target;
            this.activeLimiter = why;                              // 到点后不再显示限制
            return;
        }

        const up = diff > 0;
        let rate;                                                   // rpm/s
        if (up) {
            if (cur >= (L.loadUpFrom ?? 57)) {
                rate = ((L.loadUpTo ?? 68) - (L.loadUpFrom ?? 57)) / Math.max(0.01, (L.loadUpTime ?? 3) * 60);
                why = why || 'Load Up';
            } else {
                rate = (L.accelRate ?? 2);
                why = why || 'Accel. Lim.';
            }
        } else {
            if (cur > (L.loadDownFrom ?? 57)) {
                rate = ((L.loadDownFrom ?? 57) - (L.loadDownTo ?? 68)) / Math.max(0.01, (L.loadDownTime ?? 2) * 60);
                if (rate < 0) rate = -rate;
                why = why || 'Load Down';
            } else {
                rate = Math.abs(L.decelRate ?? 3);
                why = why || 'Decel. Lim.';
            }
        }
        const step = rate * dt;
        this.setp = cur + clamp(diff, -step, step);   // 不取整：Load Up/Down 速率很慢（~0.09 rpm/s）
        this.activeLimiter = why;
    }

    /** 机旁调油手轮油量（0~100 %）→ 稳定转速：
     *  10 % → 21 rpm，90 % → 68 rpm 线性；≥90 % 取 68；< 10 % 返回 0（减速熄火） */
    localFuelRpm(fuel) {
        const f = Math.max(0, Math.min(100, Number(fuel) || 0));
        if (f < FUEL_RPM_LO) return 0;
        if (f >= FUEL_RPM_HI) return FUEL_RPM_MAX;
        return FUEL_RPM_MIN + (f - FUEL_RPM_LO) * (FUEL_RPM_MAX - FUEL_RPM_MIN) / (FUEL_RPM_HI - FUEL_RPM_LO);
    }

    /** 机旁应急操纵是否已由调油手轮接管转速（起动空气把转速带到 25 rpm 以上后锁存） */
    get localFuelCtrl() { return !!this._fuelCtrlOn; }

    /** 28 号慢转电磁阀是否通电（气动操纵系统页每帧同步）：
     *  通电 ⇒ 主起动阀不工作，起动空气只经慢转阀带主机，3 s 升到 5 rpm 后保持不变 */
    setSlowTurnPower(on) { this.slowTurnPower = !!on; return this.slowTurnPower; }

    /** 1 号气缸起动阀是否在工作（气动操纵系统页每帧同步）：有气 ⇒ 机旁可由起动空气带转主机 */
    setCylStartAir(on) { this.cylStartAir = !!on; return this.cylStartAir; }

    /** 实际喷油量（%）：卸油阀动作 / 停油时为 0 —— 不燃烧，转速只能由起动空气带转，最高 35 rpm */
    setFuelInject(pct) { this.fuelInject = (pct === null || pct === undefined) ? null : Math.max(0, Number(pct) || 0); return this.fuelInject; }

    /** 主机是否处于停机状态（超速保护试验只能在此状态下进行） */
    get isStopped() { return !this.starting && Math.abs(this.rpm) < 1; }

    /**
     * RPM Detector 页的两个试验开关（sim = Rpm Simulate，os = Overspeed Test）。
     * 只有停机状态才允许从 OFF 切到 ON；运行中点击只给出提示，开关不动。
     * @returns {boolean} 是否切换成功
     */
    toggleOverspeedTest(which) {
        const T = this.overspeedTest;
        if (!T) return false;
        const cur = which === 'sim' ? !!T.simOn : !!T.osTestOn;
        if (!cur && !this.isStopped) {
            T.msg = '主机未停机，不能进行超速保护试验';
            T.msgUntil = Date.now() + 2600;
            return false;
        }
        if (which === 'sim') T.simOn = !T.simOn;
        else T.osTestOn = !T.osTestOn;
        T.msg = '';
        T.msgUntil = 0;
        return true;
    }

    /**
     * 监视报警系统（K-Chief）执行安保动作时调用：
     *   SHD —— 燃油切断、主机自动停车（滑油低低压等）；
     *   SLD —— 主机自动减速。
     * @param {'SHD'|'SLD'} kind
     * @param {string} tagId 触发测点（如 'ME-LO-PR-SW'）
     */
    safetyAction(kind, tagId) {
        const txt = safetyText(tagId);
        if (kind === 'SLD') {
            this.sldCauses = this.sldCauses || {};
            this.sldCauses[tagId] = txt;
            this.slowDown = true;
            this.cancelSLD = false;
            this.sldPre = null;                       // 预报警转为实际动作，撤掉弹窗
            this.alarm = true;
            this.acked = false;
            this.silenced = false;
            this.alarmText = `${txt}, SLOWDN`;
            // 报警栏两行：动作原因在上、SLOWDOWN ACTIVE 在下
            this.messages = [`${txt}, SLOWDN`, 'SLOWDOWN ACTIVE, ACTIVE'];
            return;
        }
        // SHD：燃油切断、主机停车（与超速停车同样的表现）
        this.shutDown = true;
        this.shdResetArmed = true;                 // 待复位：车钟拉回 STOP 即解除
        this._shdStopAck = false;
        this.cancelSHD = false;
        this.starting = false;
        this.mainStartValveOpen = false;
        this.running = false;
        this.rpmCmd = 0;
        this.leverIdx = 5;
        this.setp = 0;
        this.rpm = 0;
        this.load = 0;
        this.engineReady = false;
        this.startBlocked = true;
        if (tagId === 'ME-LO-PR-SW' || tagId === 'ME-LO-FLT') this.loLowLowShd = true;
        if (tagId === 'CW-PS') this.jcwLowShd = true;
        this.alarm = true;
        this.acked = false;
        this.silenced = false;
        this.alarmText = `${txt}, SHUTDN`;
        this.messages = [];
        this.pushMessage(`${txt}, SHUTDN`);
    }

    /**
     * 慢降预报警：温度越限、但 6 s 安保延时尚未到 —— 主面板弹出可取消提示框。
     * 延时内温度回落或按 Cancel SLD 越控即取消，不会真的减速。
     */
    sldPreAlarm(tagId) {
        const txt = safetyText(tagId);
        this.sldPre = { tagId, text: txt };
        this.alarm = true;
        this.acked = false;
        this.silenced = false;
        this.alarmText = `${txt}, SLOWDN`;
        this.pushMessage(`${txt}, SLOWDN`);
    }

    /** 预报警取消（温度回落）：已应答则清除，未应答转 NORMAL */
    sldPreAlarmClear(tagId) {
        if (!this.sldPre || (tagId && this.sldPre.tagId !== tagId)) return;
        const txt = this.sldPre.text;
        this.sldPre = null;
        if (!this.alarm) return;
        if (this.acked) {
            this.messages = (this.messages || []).filter((m) => !m.startsWith(txt));
            if (!this.messages.length) this.alarm = false;
        } else {
            this.messages = (this.messages || []).map((m) => (m.startsWith(txt) ? `${txt}, NORMAL` : m));
        }
        this.alarmText = this.messages[0] || '';
    }

    /**
     * 自动减速的原因消失（温度回落到回差值以下）→ 解除 SLD；
     * 没有其它减速原因时结束慢降显示，并按"已应答自动清除 / 未应答转 NORMAL"处理报警信息。
     */
    safetyClear(kind, tagId) {
        if (kind !== 'SLD') return;
        this.sldCauses = this.sldCauses || {};
        const txt = this.sldCauses[tagId];
        if (!txt) return;
        delete this.sldCauses[tagId];
        // 报警信息随故障恢复处理：**该条报警直接复位**（不论是否已应答）
        //   温度/压力回到正常 → 报警栏里这条信息立刻消失（不再保留 ", NORMAL" 的红字记忆）；
        //   历史记录在 Alarm History 里仍保留（面板 _histRows 会把它标成绿色 NORMAL）。
        if (this.alarm || (this.messages || []).length) {
            this.messages = (this.messages || []).filter((m) => !m.startsWith(txt));
            if (!this.messages.length) this.alarm = false;
            this.alarmText = (this.messages[0] || '');
        }
        this.sldCancelled = false;
        // ⚠ 减速动作不自动复位：锁存，直到把（控制位置的）车钟拉到 40 rpm 以下
        if (!Object.keys(this.sldCauses).length) this.sldAwaitReset = true;
    }

    /** 超速保护动作：燃油切断 → 主机停车（由转速检测页试验触发，锁存） */
    _overspeedTrip() {
        if (this.overspeedTripped) return;
        this.overspeedTripped = true;
        this.shutDown = true;
        this.cancelSHD = false;
        this.shdResetArmed = true;       // 待复位：**必须由人把车钟拉回 STOP** 才解除（不自动复位）
        this._shdStopAck = false;
        this.starting = false;
        this.mainStartValveOpen = false;
        this.running = false;
        this.rpmCmd = 0;
        this.setp = 0;
        this.rpm = 0;
        this.load = 0;
        this.leverIdx = 5;
        this.alarm = true;
        this.acked = false;
        this.silenced = false;
        this.engineReady = false;        // 停车后主机未备车（状态条 Eng. Not Ready）
        this.startBlocked = true;        // 超速停车 → 起动阻塞
        this.alarmText = 'OVERSPEED SYS.1 - SW BACKUP, SHUTDN';
        this.messages = [];
        this.pushMessage('OVERSPEED SYS.2 - SW BACKUP, SHUTDN');
        this.pushMessage('OVERSPEED SYS.1 - SW BACKUP, SHUTDN');
        const T = this.overspeedTest;
        if (T) {
            const L = this._osLevelTrip;
            const byLevel = !!L && !(T.simOn && T.osTestOn && T.simRpm > T.osTestRpm);
            T.msg = byLevel
                ? `超速保护动作：实际转速 ${L.rpm.toFixed(1)} rpm 超过 Overspeed Level ${L.level.toFixed(1)} rpm`
                : `超速保护动作：模拟转速 ${T.simRpm.toFixed(1)} rpm 超过试验值 ${T.osTestRpm.toFixed(1)} rpm`;
            T.msgUntil = Date.now() + 10000;
        }
    }

    /** 手柄自动起动（推手柄离开 STOP 即自动起动，含联锁检查） */
    _autoStart() {
        if (this.emStopped) return;                                // 机旁紧急停车中：禁止自动起动
        // 机旁「手轮 B 控制燃油」模式：未到发火转速（尚未接管）时**不自动起车** ——
        // 熄火后只能靠起动空气把转速带到发火转速以上，油量本身不能把主机从静止带起来
        if (this._hwFuelMode && !this._fuelCtrlOn) return;
        const wants = Math.abs(this.rpmCmd) > 0.5;
        if (!wants) {
            // 手柄回 STOP：中止尚未完成的起动
            if (this.starting) {
                this.starting = false;
                this.mainStartValveOpen = false;
                this.startTimer = 0;
                this._startAOn = false;
            }
            return;
        }
        if (this.running || this.starting) return;
        if (this._airTurn || this._cylTurn) return;                 // 起动空气已在带转：不要重复起动
        if (this._restTime < 0.3) return;                          // 刚过零/正在换向：不重复起动
        if (this._cmdHold < 0.4) return;                           // 车钟还在拖动（车令连续变化）：等把手柄放稳再起动
        if (this.shutDown && !this.cancelSHD) return;              // 停车动作中
        if (this.engineTripped) return;                            // Engine Tripped（含辅机缺失）未排除
        if (this.startPermit === false) { this.startBlocked = true; return; }   // 换向车钟停车且无气缸起动阀来气
        if (!this.turningGearOut || !this.airDistributorOk || !this.mainStartValveOk
            || this.controlAirVented || this.startAirLow) {
            this.startBlocked = true;
            return;
        }
        this.startBlocked = false;
        this.starting = true;
        this._startDir = this._startDirection();                    // 倒车车令 / 换向车钟在倒车 ⇒ 反向起动
        // 试验只在停机状态进行：一旦起动，自动结束超速保护试验
        if (this.overspeedTest) { this.overspeedTest.simOn = false; this.overspeedTest.osTestOn = false; }
        // 停机时间超过门槛（默认 20 min）→ 本次起动先慢转
        this.slowTurning = this.stoppedTime >= (this.slowTurnStopMin || 20) * 60;
        this.startTimer = 0;
        this.mainStartValveOpen = true;
        this._startAOn = true;                                     // 起动电磁阀 A 得电（到发火转速才失电）
    }

    /** 玻璃盖：按一次上翻打开，再按一次翻下遮住 */
    toggleEmStopCover() {
        this.emStopCoverOpen = !this.emStopCoverOpen;
        return this.emStopCoverOpen;
    }

    /**
     * 机旁应急停车按钮（自锁）：
     *  · 盖打开时**按下 → 机旁紧急停车**（切断燃油立即停车，`emStopped = true`）；
     *  · **再按一次（弹出）→ 解除紧急停车**（报警清除，可重新起动）。
     * ⚠ 与安保系统的「停车激活」(`shutDown`，故障自动停车) **完全无关**：本动作不置 `shutDown`。
     */
    pressEmStop(by) {
        if (!this.emStopCoverOpen) return false;   // 玻璃盖遮住时不可操作
        if (this.emStopLatched) {
            // 弹出：**只复位按钮本身**。报警与停车保持 —— 必须由控制权面板把车钟拉回 STOP 才能复位（见 solve()）
            this.emStopLatched = false;
            return false;
        }
        this.emStopLatched = true;
        this.emStopBy = by || this.controlPos;     // 记录是哪个面板的急停开关动作
        this.localEmergencyStop();                 // 按下：紧急停车
        return true;
    }

    /**
     * 机旁紧急停车：燃油切断、立即停车。不置 shutDown（不点亮"停车激活"）。
     * ⚠ **不动车钟 / 给定**（`rpmCmd`、`leverRpm` 保持不变），因此对手动调速手柄没有任何影响。
     */
    localEmergencyStop() {
        this.emStopped = true;
        this._emResetHold = 0;                     // 复位计时清零
        this.starting = false;
        this.mainStartValveOpen = false;
        this.engineReady = false;                  // 状态条 Eng. Not Ready
        this.startBlocked = true;                  // Engine State：Start Blocked / START FAIL/BLOCK
        this.alarm = true;
        this.acked = false;
        this.silenced = false;
        const where = this.emStopBy || this.controlPos;
        this.alarmText = `EMERGENCY STOP SWITCH ${where}, ACTIVE`;
        this.messages = [`EMERGENCY STOP SWITCH ${where}, ACTIVE`, 'START FAIL/BLOCK, ACTIVE'];
    }

    /** 机旁应急停车 */
    emergencyStop() {
        this.shutDown = true;
        this.starting = false;
        this.mainStartValveOpen = false;
        this.rpmCmd = 0;
        this.leverIdx = 5;
        this.alarm = true;
        this.acked = false;
        this.silenced = false;
        this.alarmText = 'ENGINE TRIPPED, ACTIVE';
        this.messages = ['ENGINE TRIPPED, ACTIVE', 'START FAIL/BLOCK, ACTIVE'];
    }

    cancelSafety(kind) {
        if (kind === 'SHD') {
            this.cancelSHD = true;
            this.overspeedTripped = false;
            this.loLowLowShd = false;
            this.jcwLowShd = false;
            this._shutAlarmReturn();
        }
        if (kind === 'SLD') this.cancelSLD = true;
        if (kind === 'LIM') this.cancelLimits = true;
    }

    /** 切换型越控按钮：按一次置位（越控），再按一次复位 */
    toggleSafety(kind) {
        if (kind === 'SHD') {
            this.cancelSHD = !this.cancelSHD;
            if (this.cancelSHD) {
                this.overspeedTripped = false;   // 越控后解除超速锁存
                this.loLowLowShd = false;
                this.jcwLowShd = false;
                this._shutAlarmReturn();         // 故障消失 → 已应答则清除，未应答则转 RTN
            }
        }
        if (kind === 'SLD') this.cancelSLD = !this.cancelSLD;
        if (kind === 'LIM') this.cancelLimits = !this.cancelLimits;
        return kind === 'SHD' ? this.cancelSHD : (kind === 'SLD' ? this.cancelSLD : this.cancelLimits);
    }

    raiseAlarm(text) {
        this.alarm = true;
        this.alarmText = text || '主机报警';
        this.acked = false;
        this.silenced = false;
        this.pushMessage(this.alarmText);
    }

    /** 追加一条报警信息（去重，最多保留 2 条） */
    pushMessage(text) {
        if (!text) return;
        if (!this.messages) this.messages = [];
        if (this.messages.includes(text)) return;
        this.messages.unshift(text);
        if (this.messages.length > 2) this.messages.length = 2;
    }

    /** 清空报警信息队列 */
    clearMessages() {
        this.messages = [];
        this.alarmText = '';
    }

    /** 当前是否还有未恢复的故障（含越控产生的报警）——应答时据此决定"保持黄色"还是"直接清除" */
    _anyFaultActive() {
        if (this.emStopped || this.emStopLatched) return true;     // 应急停车：按确认只转黄，不清除
        if (this.overspeedTripped) return true;                    // 超速停车
        if (this.shutDown && !this.cancelSHD) return true;         // 停车动作未越控
        if (this.sldPre) return true;                              // 慢降预报警（延时未到）
        if (this.slowDown) return true;                            // 自动减速动作中（越控无效）
        if (this.startBlocked) return true;                        // 起动阻塞：确认只转黄，恢复工作才清除
        const C = this.cancelAlarmOn || {};
        return !!(C.shd || C.sld || C.lim);                        // 三个 Cancel 产生的报警
    }

    ack() {
        // 归档到报警历史后再清除当前报警
        const t = new Date();
        const hhmm = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
        (this.messages || []).slice().reverse().forEach((text, i) => {
            this.alarmHistory.unshift({ time: hhmm, id: `ALM-${101 + i}`, text });
        });
        if (this.alarmHistory.length > 8) this.alarmHistory.length = 8;
        this.acked = true;
        // 故障仍在（未恢复）→ 报警保留（已确认，页面显示黄色），只停止声光；
        // 故障已恢复 → 确认后直接清除报警与信息栏（超速与三个 Cancel 报警规则一致）
        if (!this._anyFaultActive()) {
            this.alarm = false;
            this.clearMessages();
            return;
        }
        // 仍有动作中的故障：已恢复（…, NORMAL）的信息在确认后移除，只保留仍在动作的条目
        const keep = (this.messages || []).filter((m) => !/, NORMAL$/.test(m));
        this.messages = keep;
        if (!keep.length) this.alarm = false;
        else this.alarmText = keep[0];
    }

    /**
     * 设置越控状态（面板三个 Cancel 按钮各自的开关 → 系统副作用）。
     * @param {'SHD'|'SLD'|'LIM'} kind
     * @param {boolean} on
     */
    setCancel(kind, on, where) {
        const w = where || this.controlPos;
        const key = { SHD: 'cancelSHDBy', SLD: 'cancelSLDBy', LIM: 'cancelLimBy' }[kind];
        if (!key) return false;
        this[key] = this[key] || { BRIDGE: false, ECR: false, LOCAL: false };
        this[key][w] = !!on;
        const any = Object.values(this[key]).some(Boolean);   // 任一位置按下即生效
        if (kind === 'SHD') {
            const before = this.cancelSHD;
            this.cancelSHD = any;
            if (any && !before) {
                this.overspeedTripped = false;
                this.loLowLowShd = false;
                this.jcwLowShd = false;
                this._shutAlarmReturn();
            }
        } else if (kind === 'SLD') {
            this.cancelSLD = any;
            // ⚠ 只有"尚未真正减速"时 Cancel SLD 才生效（暂停本次减速）；
            //    已经触发减速后按 Cancel SLD 对本次无效（仍需把车钟拉到 40 以下复位）
            this.sldCancelled = any && !this.slowDown;
            if (this.sldCancelled) {
                // 预报警期间越控：弹窗消失，**该条预报警信息同时从报警栏移除**
                // （否则温度回落后 sldPreAlarmClear 已无 sldPre 可清，信息会一直留在栏里）
                const pre = this.sldPre;
                this.sldPre = null;
                if (pre && pre.text) {
                    this.messages = (this.messages || []).filter((m) => !m.startsWith(pre.text));
                    if (!this.messages.length) this.alarm = false;
                    this.alarmText = this.messages[0] || '';
                }
            }
        } else this.cancelLimits = any;
        return !!on;
    }

    /**
     * 面板左侧越控按钮（Cancel SHD / SLD / Limits）产生的报警：
     * 按下 → 报警 `xxx, ACTIVE`（进入报警栏与 Sys. Non-Crit）；再按取消 → 已应答则清除，未应答转 `, NORMAL`。
     */
    setCancelAlarm(kind, on) {
        const txt = { shd: 'SHUTDOWN CANCELLED', sld: 'SLOWDOWN CANCELLED', lim: 'LIMITS CANCEL FROM ACP' }[kind];
        if (!txt) return;
        this.cancelAlarmOn = this.cancelAlarmOn || { shd: false, sld: false, lim: false };
        const act = `${txt}, ACTIVE`;
        const has = (this.messages || []).some((m) => m.startsWith(txt));
        if (on) {
            this.cancelAlarmOn[kind] = true;
            if (!has) this.raiseAlarm(act);        // 已存在则不重复报警（也不会把已确认状态打回未确认）
            return;
        }
        this.cancelAlarmOn[kind] = false;
        if (!has) return;
        if (this.acked) {
            // 已应答 → 该报警直接消失（不需要第二次应答）
            this.messages = (this.messages || []).filter((m) => !m.startsWith(txt));
            if (!this.messages.length) this.alarm = false;
            this.alarmText = (this.messages[0] || '');
            return;
        }
        // 未应答 → RTN：文字转 NORMAL，保持红色等待 ACK
        this.messages = (this.messages || []).map((m) => (m.startsWith(txt) ? `${txt}, NORMAL` : m));
        this.alarmText = this.messages[0] || '';
    }

    /**
     * 停车/超速故障消失（如越控 Cancel SHD）：
     * · 已应答（acked）→ 报警自动清除（不需要第二次应答）；
     * · 未应答 → 转 RTN：报警信息文字由 SHUTDN 改为 NORMAL，仍保持未复位状态等待 ACK。
     */
    _shutAlarmReturn() {
        this.engineReady = true;
        this.startBlocked = false;
        if (!this.alarm) return;
        if (this.acked) { this.alarm = false; this.clearMessages(); return; }
        this.messages = (this.messages || []).map((t) => t.replace(/SHUTDN$/, 'NORMAL'));
        this.alarmText = this.messages[0] || '';
    }
    silence() { this.silenced = true; }

    lampTest() { this.lampTest = true; this.lampTestTimer = 2.0; }

    /** 盘车机控制箱电源：只控制电源，**不改变盘车机脱开/合上** */
    toggleTurningGearPower() {
        this.turningGearPower = !this.turningGearPower;
        if (!this.turningGearPower) this.turningGearJog = 0;   // 断电即停机
        return this.turningGearPower;
    }

    /** 盘车机应急停止（遥控盒红色按钮）：只停盘车机，**不影响主机** */
    /**
     * 机旁起动旋钮：'BLOW' 冲车 / 'AUTO' 自动 / 'SLOW' 慢转起动
     * **只有控制权在机旁（controlPos === LOCAL）时才起作用**，其它位置调用返回 'blocked'、不改变状态。
     */
    setStartKnob(pos, by) {
        const p = (pos === 'BLOW' || pos === 'SLOW') ? pos : 'AUTO';
        this.startKnob = p;          // 旋钮本身任何控制位置都能转（无控制权时只是**不输出信号**）
        return p;
    }

    /** 取某项安保延时（s）；未设置时用默认值 */
    getSafetyDelay(key, dflt = 6) {
        const v = this.delays ? this.delays[key] : undefined;
        return Number.isFinite(v) ? v : dflt;
    }

    /** 设置某项安保延时（0~120 s，保留 1 位小数） */
    setSafetyDelay(key, sec) {
        if (!this.delays || !(key in this.delays)) return null;
        const v = Math.max(0, Math.min(120, Number(sec)));
        if (!Number.isFinite(v)) return this.delays[key];
        this.delays[key] = Math.round(v * 10) / 10;
        return this.delays[key];
    }

    /** 起动电磁阀 A 是否得电：冲车（BLOW）时得电；任何起动过程从开始保持到转速超过发火转速 */
    get startValveA() {
        if (this.shutDown || this.emStopped) return false;
        const blow = this.controlPos === CONTROL_POS.LOCAL && (this.startKnob || 'AUTO') === 'BLOW';
        if (Math.abs(this.rpm) > FIRE_RPM) return false;
        return !!this._startAOn || blow;
    }

    /** 起动空气阀（主起动阀 / 慢转起动阀）是否处于开启（进气）状态 */
    get airValveOpen() { return !!this.starting || !!this._airTurn; }

    /** 冲车 / 慢转是否正在由起动空气带转 */
    get airTurning() { return !!this._airTurn; }

    /** 切换盘车机控制方式：'LOCAL' 机旁控制箱 / 'REMOTE' 遥控盒 */
    setTurningGearMode(mode) {
        this.turningGearMode = (mode === 'LOCAL') ? 'LOCAL' : 'REMOTE';
        return this.turningGearMode;
    }

    /** 本地 ⇄ 遥控 切换 */
    toggleTurningGearMode() {
        return this.setTurningGearMode(this.turningGearMode === 'LOCAL' ? 'REMOTE' : 'LOCAL');
    }

    /** 盘车机是否正在转动（电源通 + 点动中） */
    get turningGearRunning() { return !!this.turningGearJog && !!this.turningGearPower; }

    /** 盘车机电机电流（A）：不转 0；脱开空转很小；合上带主机很大 */
    get turningGearCurrent() { return Math.round(this.tgCurrent * 10) / 10; }

    turningGearEmergencyStop() {
        this.turningGearJog = 0;
        return true;
    }

    /** 盘车机点动：dir = 1 正转 / -1 倒转 / 0 停机（仅在电源接通且选择开关在"本地"时有效） */
    setTurningGearJog(dir, by) {
        if (!this.turningGearPower) { this.turningGearJog = 0; return 0; }
        // 停止命令（dir = 0）任何来源都有效；起动命令只能由当前控制方式（本地/遥控）发出
        if (dir && by && by !== this.turningGearMode) return this.turningGearJog;
        this.turningGearJog = dir ? (dir > 0 ? 1 : -1) : 0;
        return this.turningGearJog;
    }

    toggleTurningGear() {
        this.turningGearOut = !this.turningGearOut;
        if (!this.turningGearOut && this.rpm > 5) this.raiseAlarm('主机运行中，禁止合上盘车机');
    }

    toggleLoadLimit() { this.loadLimit = !this.loadLimit; }

    // ══ 机旁应急操纵台（AC 20 机旁面板）══════════════════════════════
    //  100 操作部位转换阀 · 102 停车阀 · 101 起动阀 · 105 手动换向阀
    //  B 油门调节手轮 · A 锁紧手柄 · 锁定臂 · P 压紧手轮
    //  只有 100 在 Emergency 位（`isLocalManual()`）时，机旁器具有效：
    //  遥控气源切断 → 强制控制位置在机旁，车令由 102/101/105/B 给出；
    //  B 给出的不是转速给定而是油量（本仿真按 油量 % → 0…68 rpm 简化折算）。
    isLocalManual() { return !!(this.localMan && this.localMan.mode === 'EMERGENCY'); }

    /** 气动页「机旁 / 遥控」按钮：联动锁紧手柄 A、锁定臂、P 压紧手轮 */
    setFuelSource(local) {
        if (!this.localMan) return false;
        if (local) {
            this.setLockHandleA(true);          // A → 自由
            this.setBlockingArm('EMERGENCY');   // 锁定臂 → 应急
            this.setImpactHandwheel(true);      // P → 左下 135°（压紧，拉杆接手轮）
        } else {
            this.setImpactHandwheel(false);     // P → 右下 135°（松开）
            this.setBlockingArm('REMOTE');      // 锁定臂 → 遥控
            this.setLockHandleA(false);         // A → 锁紧
        }
        return !!local;
    }

    /** 当前油门由谁控制：true = 机旁调油手轮 */
    isFuelLocal() { return !!(this.localMan && this.localMan.arm === 'EMERGENCY'); }

    /** 100 操作部位转换阀：NORMAL（正常/遥控）⇄ EMERGENCY（机旁应急） */
    setLocalChangeover(mode) {
        if (!this.localMan) return 'NORMAL';
        const m = this.localMan;
        const to = (mode === 'EMERGENCY') ? 'EMERGENCY' : 'NORMAL';
        if (m.mode === to) return to;
        m.mode = to;
        if (to === 'EMERGENCY') {
            // 机旁气源接通、遥控气源切断：控制位置强制机旁，遥控车钟与给定失效
            this.controlPos = CONTROL_POS.LOCAL;
            this.transferReq = null;
            m.fuel = 0;
            // 102 停车阀为**自锁型**：切到机旁也**保持原阀位**（只有按 101 才气动复位）；
            // 车令归零靠 fuel = 0 + rpmCmd = 0 实现，不靠复位 102
            this.rpmCmd = 0;
            this.leverRpm.LOCAL = 0;
            this.pushMessage('LOCAL EMERGENCY MANOEUVRE, ACTIVE');
        } else {
            // 102 停车阀为**自锁型**（无复位弹簧），100 号阀切回遥控时**保持原阀位**，
            // 只有按下 101 起动阀才会把它气动复位 —— 这里不再清 m.stop
            m.starting = false;
            const lv = this.leverRpm[this.controlPos];
            this.rpmCmd = (typeof lv === 'number') ? lv : 0;
            this.pushMessage('LOCAL MANOEUVRE OFF, REMOTE CONTROL');
        }
        return m.mode;
    }

    toggleLocalChangeover() {
        return this.setLocalChangeover(this.isLocalManual() ? 'NORMAL' : 'EMERGENCY');
    }

    /** 102 停车阀：按下即上位通（停油），**不带复位弹簧**，要等 101 起动阀按下才气动复位 */
    /** 102 停车阀：按下即上位通（自锁）。**按钮动作无条件**（任何控制位置都能按下并保持），
     *  但只有在「机旁应急操纵」时才真正停油；遥控位按下只锁按钮、不影响系统。 */
    pressStopValve102() {
        const m = this.localMan;
        m.stop = true;
        if (this.isLocalManual()) {
            this.rpmCmd = 0;
            this.leverRpm.LOCAL = 0;
        }
        return true;
    }

    /**
     * 101 起动阀：**按住即起动**（气路先使 102 停车阀复位 ⇒ 停油解除），松手靠弹簧复位。
     *   · 任何操纵地点按下都无条件复位 102（按钮动作无条件）；
     *   · 只有**机旁应急操纵**（100 机旁 + 锁定臂应急）且换向阀不在停止档时才真正起动主机。
     */
    pressStartValve101() {
        const m = this.localMan;
        m.stop = false;                                  // 气路先使 102 停车阀复位
        m.startHeld = true;                               // 按住中（气动页 101 同步显示为压下）
        // 按住期间：101 上位 ⇒ 103 有气 ⇒ 128 卸油阀有气 ⇒ **断油**，主机只由起动空气带转
        return 'held';
    }

    /**
     * 101 起动阀松开（弹簧复位）：**松手才给油起动** ——
     *   101 回下位 ⇒ 103 失气 ⇒ 128 卸油阀失气 ⇒ 按调油手轮的油量供油 ⇒ 主机发火。
     *   仅机旁应急操纵、换向阀不在停止档、且无停车故障时有效；遥控位只复位按钮。
     */
    releaseStartValve101() {
        const m = this.localMan;
        if (!m) return false;
        m.startHeld = false;
        if (!this.isLocalManual()) return 'blocked';              // 遥控位：只复位按钮，不起动
        if ((m.dir || 'STOP') === 'STOP') return 'blocked-dir';   // 换向阀在停止档：无转向指令
        if (this.engineTripped || this.emStopped || this.overspeedTripped) return 'blocked';
        if (m.fuel < 2) { m.fuel = 40; m.bAngle = -135 + 40 * 2.7; }   // 手轮在 0：给 40 % 起动油量（≈27 rpm）
        // 起动空气已把转速带过 20 rpm ⇒ 调油手轮当场接管（否则松手瞬间会被判「无油」而掉速）
        if (Math.abs(this.rpm) >= 20) this._fuelCtrlOn = true;
        const dirSign = m.dir === 'ASTERN' ? -1 : 1;
        const cmd = dirSign * (m.fuel / 100) * 68;
        this.rpmCmd = cmd;
        this.leverRpm.LOCAL = cmd;
        // 只在主机还没被起动空气带起来时才需要走起动程序（已经在转就不要再"起动"，否则转速会被拉到 12 rpm）
        if (!this.running && !this.starting && Math.abs(this.rpm) < 5) this.startEngine(false);
        return 'ok';
    }

    /** 105 手动换向阀：三档 AHEAD ← STOP → ASTERN，步进到端点不循环（stop = 0 时为停止档）
     *  **手柄本身的操作是无条件的**（任何控制位置、主机运行中都能拨）；
     *  只有在「机旁应急操纵」时它才影响车令（遥控位时拨动对系统无影响）。 */
    stepReversing105(step) {
        const m = this.localMan;
        const ORDER = ['AHEAD', 'STOP', 'ASTERN'];
        const i = Math.max(0, ORDER.indexOf(m.dir || 'STOP'));
        const n = Math.max(0, Math.min(ORDER.length - 1, i + (step > 0 ? 1 : -1)));
        if (n !== i) {
            m.dir = ORDER[n];
            this.setFuelHandwheel(m.fuel);          // 换向位变化后重算车令（非机旁时 setFuelHandwheel 不改车令）
        }
        return m.dir;
    }

    /** 兼容旧接口：等价于顺时针步进一档 */
    toggleReversing105() { return this.stepReversing105(1); }

    setReversing105(dir) {
        const m = this.localMan;
        m.dir = (dir === 'ASTERN') ? 'ASTERN' : ((dir === 'STOP') ? 'STOP' : 'AHEAD');
        this.setFuelHandwheel(m.fuel);
        return m.dir;
    }

    /** B 油门调节手轮（0~100 %）：机旁给出的是油量，直接决定燃油量/转速 */
    /** B 调油手轮：给定**手轮角度**（−135…+135，0° 正上）
     *  **只有手轮已与油门拉杆接触（`fuelLinkSource() === 'HANDBWHEEL'`）时，转手轮才改变油门开度**；
     *  没接触时手轮可以空转，但开度不变（不产生任何油量指令）。 */
    setFuelWheelAngle(deg) {
        const m = this.localMan;
        if (!m) return 0;
        const d = Math.max(-135, Math.min(135, Number(deg) || 0));
        m.bAngle = d;
        if (this.fuelLinkSource() === 'HANDBWHEEL') {
            m.fuel = ((d + 135) / 270) * 100;      // 接着拉杆：手轮角度即油门开度
        }
        this._applyLocalFuelCmd();
        return m.fuel;
    }

    /** 兼容接口：按「油门开度 %」给手轮（内部换算成手轮角度） */
    setFuelHandwheel(v) {
        const pct = Math.max(0, Math.min(100, Number(v) || 0));
        return this.setFuelWheelAngle(-135 + pct * 2.7);
    }

    /** 由当前开度 + 换向位 + 停车阀算出机旁车令（只在机旁应急操纵时写 rpmCmd） */
    _applyLocalFuelCmd() {
        const m = this.localMan;
        if (!m || !this.isLocalManual()) return;
        const dirSign = m.dir === 'ASTERN' ? -1 : 1;
        const dirStop = (m.dir || 'STOP') === 'STOP';
        const linked = (this.fuelLinkSource() === 'HANDBWHEEL');
        const cmd = (m.stop || !linked || dirStop) ? 0 : dirSign * this.localFuelRpm(m.fuel);
        this.rpmCmd = cmd;
        this.leverRpm.LOCAL = cmd;
    }

    /** A 锁紧手柄：松开（free=true）后油门调节手轮 B 才自由可转 */
    setLockHandleA(free) { this.localMan.lockA = !!free; return this.localMan.lockA; }
    toggleLockHandleA() { return this.setLockHandleA(!this.localMan.lockA); }

    /** 锁定臂：REMOTE ⇄ EMERGENCY */
    setBlockingArm(pos) {
        const m = this.localMan;
        m.arm = (pos === 'EMERGENCY') ? 'EMERGENCY' : 'REMOTE';
        // 进应急位：按当前压紧手轮角度对齐拉杆；拨到遥控：**冻结**当前拉杆位置（不会自己回到右边）
        if (m.arm === 'EMERGENCY') this._syncRodPos();
        this.setFuelHandwheel(m.fuel);
        return m.arm;
    }

    /** 拉杆位移只由「应急位 + 压紧手轮角度」决定 */
    _syncRodPos() {
        const m = this.localMan;
        const a = (typeof m.pAngle === 'number') ? m.pAngle : 135;
        const before = this.fuelLinkSource();
        m.rodPos = Math.max(-15, Math.min(0, -15 * (135 - a) / 270));
        const after = this.fuelLinkSource();
        if (before !== after && after === 'HANDBWHEEL') {
            // 接合瞬间：手轮指针与当前开度对齐（此后手轮才改变开度）
            m.bAngle = -135 + (Number(m.fuel) || 0) * 2.7;
        }
        this._applyLocalFuelCmd();
    }
    toggleBlockingArm() {
        return this.setBlockingArm(this.localMan.arm === 'EMERGENCY' ? 'REMOTE' : 'EMERGENCY');
    }

    /** P 压紧手轮：拖动旋转（−135°…+135°，0° 正上）
     *  **转到左 130° 以上（pAngle ≤ −130°）** 时油门拉杆被拉到最左、与手轮 B 接触 —— 这才算「压紧」 */
    setImpactAngle(deg) {
        const m = this.localMan;
        const d = Math.max(-135, Math.min(135, Number(deg) || 0));
        m.pAngle = d;
        // **只有锁定臂在「应急」位时，转动手轮才带动油门拉杆**；遥控位只动手轮、不碰拉杆
        if (m.arm === 'EMERGENCY') this._syncRodPos();
        m.impact = d <= -130;
        this.setFuelHandwheel(m.fuel);
        return m.impact;
    }

    /** 油门拉杆位移（px）：0 = 常态（右端接电动执行器）；−15 = 完全左移（左端接手轮 B）
     *  只有锁定臂在「应急」位、逆时针转 P 时才带动拉杆左移 */
    localRodOffset() {
        const m = this.localMan;
        return m ? (Number(m.rodPos) || 0) : 0;
    }

    /** P 压紧手轮：点按式接口（压紧 = 左下 135°，松开 = 右下 135°） */
    setImpactHandwheel(on) {
        this.setImpactAngle(on ? -135 : 135);
        return this.localMan.impact;
    }
    toggleImpactHandwheel() { return this.setImpactHandwheel(!this.localMan.impact); }

    /** 油门拉杆当前由谁驱动：'GOVERNOR' 调速器 / 'HANDBWHEEL' 手轮 B / 'NONE' 未连接 */
    fuelLinkSource() {
        const r = this.localMan ? (Number(this.localMan.rodPos) || 0) : 0;
        if (r <= -14.5) return 'HANDBWHEEL';  // 拉杆被拉到最左：接手轮 B
        if (r >= -0.5) return 'GOVERNOR';     // 拉杆在右端：接电动执行器
        return 'NONE';                        // 行程中途：两端都不接
    }

    // ── 特殊运行模式（AC 20 状态条第 2 段显示）──────────────────────
    /** 5 种特殊模式：deadband / fuelSetp / roughSea / shaftGen / conslFuel */
    static get SPECIAL_MODE_LABELS() {
        return {
            deadband: 'Deadband',
            fuelSetp: 'Fuel Setp',
            roughSea: 'Rough Sea',
            shaftGen: 'Shaft Gen.',
            conslFuel: 'Consl. Fuel',
        };
    }

    setSpecialMode(key, on) {
        if (!this.specialModes || !(key in this.specialModes)) return false;
        const was = this.specialModes[key];
        this.specialModes[key] = !!on;
        if (was !== this.specialModes[key]) {
            const label = AC600Solver.SPECIAL_MODE_LABELS[key] || key;
            this.pushMessage(`${label} MODE ${this.specialModes[key] ? 'ON' : 'OFF'}`);
        }
        return this.specialModes[key];
    }

    toggleSpecialMode(key) { return this.setSpecialMode(key, !(this.specialModes || {})[key]); }

    /** 当前投入的特殊模式（多个同时投入时按定义顺序取第一个） */
    activeSpecialMode() {
        const L = AC600Solver.SPECIAL_MODE_LABELS;
        const sm = this.specialModes || {};
        for (const k of Object.keys(L)) {
            if (sm[k]) return { key: k, label: L[k] };
        }
        return null;
    }

    // ── 辅助鼓风机 / 液压动力泵（ME 主机页的电机控制盒）────────────
    /** 控制盒电源开关（OFF / ON） */
    setBlowerPower(on) { this.blowerPower = !!on; return this.blowerPower; }
    toggleBlowerPower() { return this.setBlowerPower(!this.blowerPower); }
    /** 控制方式（LOCAL 本地 / REMOTE 遥控） */
    setBlowerMode(m) { this.blowerMode = (m === 'LOCAL') ? 'LOCAL' : 'REMOTE'; this.blowerOverload = false; return this.blowerMode; }
    toggleBlowerMode() { return this.setBlowerMode(this.blowerMode === 'LOCAL' ? 'REMOTE' : 'LOCAL'); }
    /** 本地方式下的起动 / 停止按钮 */
    blowerStart() {
        if (!this.blowerPower) return false;
        this.blowerCmdRun = true;
        if (this.blowerMode === 'LOCAL') this.blowerOverload = false;
        return this.blowerRun;
    }
    blowerStop() {
        this.blowerCmdRun = false;
        this.blowerOverload = false;
        return this.blowerRun;
    }

    setHpsPower(on) { this.hpsPower = !!on; return this.hpsPower; }
    toggleHpsPower() { return this.setHpsPower(!this.hpsPower); }
    setHpsMode(m) { this.hpsMode = (m === 'LOCAL') ? 'LOCAL' : 'REMOTE'; this.hpsOverload = false; return this.hpsMode; }
    toggleHpsMode() { return this.setHpsMode(this.hpsMode === 'LOCAL' ? 'REMOTE' : 'LOCAL'); }
    hpsStart() {
        if (!this.hpsPower) return false;
        this.hpsCmdRun = true;
        if (this.hpsMode === 'LOCAL') this.hpsOverload = false;
        return this.hpsRun;
    }
    hpsStop() {
        this.hpsCmdRun = false;
        this.hpsOverload = false;
        return this.hpsRun;
    }

    /**
     * 辅助机械求解（20 fps）：
     *   ① **辅助鼓风机**：电源 OFF/ON、本地/遥控、起动/停止；
     *      遥控方式按**扫气箱空气压力**自动起停 —— 转速超过 20 rpm 时压力超过 0.07 MPa，鼓风机自动停止；
     *      本地方式强行运行且扫气压力已建立 → 过载保护动作（停机 + 过载灯）。
     *   ② **液压动力泵**：右上角 Master（电动机带动）/ 左侧 Ctrl（机带泵）。
     *      主机停止时机带泵不转，由电动泵提供液压动力；主机 20 rpm 以上机带泵压力足够，
     *      电动泵若在遥控方式则自动停止。两台泵都停 → 液压油压力衰减。
     */
    _stepAuxMachines(dt) {
        const absRpm = Math.abs(this.rpm);
        // 扫气箱压力组成（MPa）：
        //   · 增压器：**每增加 10 转 +0.02 MPa**（0.002 × rpm）
        //   · 辅助鼓风机：运行 0.04 MPa / 停止 0.001 MPa
        const turboMPa = 0.002 * absRpm;

        // ── ① 辅助鼓风机 ──
        if (!this.blowerPower) {
            this.blowerRun = false;
            this.blowerOverload = false;
        } else if (this.blowerMode === 'LOCAL') {
            if (this.blowerCmdRun) {
                if (turboMPa + 0.04 > 0.08 && this.blowerRun) {   // 压力已足够仍强行运行 → 过载
                    this.blowerRun = false;
                    this.blowerOverload = true;
                } else if (!this.blowerOverload) {
                    this.blowerRun = true;
                }
            } else {
                this.blowerRun = false;
                this.blowerOverload = false;
            }
        } else {
            // 遥控：扫气箱压力 **低于 0.03 MPa 自动起动**、**大于 0.08 MPa 自动停止**（0.03/0.08 回差防抖）
            this.blowerOverload = false;
            if (this.blowerRun) {
                if (turboMPa + 0.04 > 0.08) this.blowerRun = false;
            } else if (turboMPa + 0.001 < 0.03) {
                this.blowerRun = true;
            }
        }
        // 扫气箱实际压力（鼓风机状态确定后再算）
        this.scavPressMPa = turboMPa + (this.blowerRun ? 0.04 : 0.001);
        this.scavOkPress = this.scavPressMPa > 0.03;      // 「压力正常」灯：>0.03 MPa 即点亮
        this.auxBlower = this.blowerRun;                  // 机旁面板矩阵「辅助鼓风机运行」
        this.auxBlowerAlarm = this.blowerOverload;        // 「辅助鼓风机报警」= 过载

        // ── ② 液压动力泵（Ctrl 机带 / Master 电动）──
        const engPumpOk = absRpm > 20;   // 20 rpm 以上机带泵能产生足够压力
        this.engPumpOk = engPumpOk;
        if (!this.hpsPower) {
            this.hpsRun = false;
            this.hpsOverload = false;
        } else if (this.hpsMode === 'LOCAL') {
            if (this.hpsCmdRun) {
                if (engPumpOk && this.hpsRun) {      // 机带泵已建压仍强行运行电动泵 → 过载
                    this.hpsRun = false;
                    this.hpsOverload = true;
                } else if (!this.hpsOverload) {
                    this.hpsRun = true;
                }
            } else {
                this.hpsRun = false;
                this.hpsOverload = false;
            }
        } else {                                     // 遥控：主机停止时提供动力，20 rpm 以上自动停止
            this.hpsOverload = false;
            this.hpsRun = !engPumpOk;
        }

        // 液压油压力：机带泵或电动泵运行 → 280 bar；都停止 → 衰减
        const target = (engPumpOk || this.hpsRun) ? 280 : 0;
        this.hydOil += (target - this.hydOil) * Math.min(1, dt / 2.5);
        if (this.hydOil < 0.5) this.hydOil = 0;
    }


    /**
     * 曲轴箱油雾浓度高（故障设置注入 / 清除）。
     * 置 true 后由 solve() 计时：延时（`delays['sld-mist']`，默认 6 s）到 → `safetyAction('SLD','ME-MIST')`
     * 自动减速；置 false 后自动还原（减速动作锁存到车钟拉到 40 rpm 以下）。
     */
    setCrankcaseMist(on) {
        this.mistHigh = !!on;
        if (!this.mistHigh) {
            this._mistSldT = 0;
            this._mistPre = false;
        }
        return this.mistHigh;
    }

    /**
     * 滑油滤器脏堵（故障注入 / 清除）。
     * 置 true 后由 solve() 计时：**10 s 后滑油低压 → 自动停车**（`safetyAction('SHD','ME-LO-FLT')`），
     * 气动页 127 号阀随之**得电**；停车故障复位（车钟拉回 STOP）后 127 才失电。
     */
    setLoFilterClog(on) {
        this.loFilterClog = !!on;
        if (!this.loFilterClog) this._loFltT = 0;
        return this.loFilterClog;
    }

    // ═══════════════════════════════════════════════════════
    //  求解
    // ═══════════════════════════════════════════════════════

    solve(dt) {
        dt = Math.min(dt || 0, 0.2);

        // 停机时长累计（用于 slow turning 程序）
        if (this.running) this.stoppedTime = 0;
        else this.stoppedTime += dt;

        // 静止计时（过零换向过程中不触发重复起动）
        if (Math.abs(this.rpm) < 1) this._restTime += dt;
        else this._restTime = 0;

        // 车令稳定计时（拖车钟途中车令一直在变 → 不计时，松手稳定后才允许自动起动）
        if (this.rpmCmd !== this._lastCmdVal) { this._lastCmdVal = this.rpmCmd; this._cmdHold = 0; }
        else this._cmdHold += dt;

        // 机旁/面板应急停车复位：按钮弹出后，**拥有控制权的面板**把车钟拉回 STOP（|车令| < 0.5 rpm）才复位；
        // 弹出按钮本身不清报警 —— 警报不会自动消除
        if (this.emStopped && !this.emStopLatched) {
            // 必须把「控制权所在位置」的手柄拉回 STOP：驾驶台 / 集控室 = 车钟手柄，机旁 = 调速手柄
            const wCmd = (this.controlPos === CONTROL_POS.LOCAL)
                ? this.localSpeed
                : this.leverRpm[this.controlPos];
            if (Math.abs(wCmd) < 0.5) {
                this._emResetHold = (this._emResetHold || 0) + dt;
            } else {
                this._emResetHold = 0;
            }
            if (this._emResetHold >= 0.5) {            // 保持在 STOP 0.5 s 才复位（避免误判）
                this._emResetHold = 0;
                this.emStopped = false;
                this.emStopBy = null;
                if (!this.shutDown && !this.overspeedTripped) {
                    this.engineReady = true;           // 复位后备车完成 → Engine State: Ready for Start
                    this.startBlocked = false;
                }
                this.alarm = false;
                this.acked = true;
                this.clearMessages();
            }
        }

        // 超速保护：① 试验（两个开关都在 ON 且模拟转速超过试验值）
        //          ② 实际转速超过「Overspeed Level」动作值 —— 在转速检测页把动作值改到当前实际转速以下即立即动作
        // 每次只动作一次（越限后需先退出越限 / 关掉开关 / 把动作值调回其上方「重新武装」）
        const OT = this.overspeedTest;
        if (OT) {
            // 实际转速超过动作值：**动作后主机停车、实际转速归零**，无法再用"当前转速 > 动作值"判断，
            // 因此锁存动作那一瞬的实际转速，直到把 Overspeed Level 调回该值以上（或越控 / 复位）才解除
            const lv = Number(OT.osLevel);
            const lvOk = Number.isFinite(lv) && lv > 0.5;
            if (!this._osLevelTrip) {
                if (lvOk && !this.shutDown && !this.emStopped && Math.abs(this.rpm) > lv + 0.05) {
                    this._osLevelTrip = { rpm: Math.abs(this.rpm), level: lv };
                }
            } else if (!lvOk || this._osLevelTrip.rpm <= lv + 0.05) {
                this._osLevelTrip = null;          // 动作值已调回动作转速以上 → 超速条件消失
            }
            const testOver = OT.simOn && OT.osTestOn && OT.simRpm > OT.osTestRpm;
            const levelOver = !!this._osLevelTrip;
            const over = testOver || levelOver;
            if (over) {
                if (this._osTestArmed !== false) {
                    this._osTestArmed = false;
                    this._overspeedTrip();
                }
            } else {
                this._osTestArmed = true;
                // 试验条件消失（模拟转速降到试验值以下 / 关掉开关 / 动作值调回上方）→ **超速保护条件消失**，
                // 但**停车动作不自动复位**：故障停车必须由人把（控制位置的）车钟拉回 STOP 才解除
                //（见 solve 末尾的复位分支：`shutDown && shdResetArmed && _shdStopAck`）
                if (this.overspeedTripped) {
                    this.overspeedTripped = false;
                    if (!this.emStopLatched && this.shutDown) {
                        this.shdResetArmed = true;       // 待复位：车钟拉回 STOP 即解除
                        this._shdStopAck = false;
                    }
                }
            }
        }

        // 滑油滤器脏堵 → **10 s 后滑油低压 ⇒ 自动停车**（SHD）；127 号阀由气动页按 shutDown 驱动得电。
        // 停车故障未复位前一直保持（shutDown 需人工把车钟拉回 STOP 才解除）；故障修复后计时清零。
        if (this.loFilterClog) {
            if (!this.shutDown) {
                this._loFltT = (this._loFltT || 0) + dt;
                if (this._loFltT >= 10) this.safetyAction('SHD', 'ME-LO-FLT');
            }
        } else {
            this._loFltT = 0;
        }

        // 曲轴箱油雾浓度高 → 延时（Param. Change → Safety 的「曲轴箱油雾浓度高」，默认 6 s）自动减速
        //   故障消除后按既有规则还原（减速动作锁存到车钟拉到 40 rpm 以下）
        if (this.mistHigh) {
            if (this.sldCancelled && !this.slowDown) {
                // Cancel SLD 已取消本次减速（暂停）：不计时、不弹窗；松开后重新计时
                this._mistSldT = 0;
                this._mistPre = false;
            } else {
                // 越限立即预报警（主面板弹出可取消提示框），延时到才真正减速
                if (!this._mistPre) {
                    this._mistPre = true;
                    this.sldPreAlarm('ME-MIST');
                }
                this._mistSldT = (this._mistSldT || 0) + dt;
                const mistDelay = this.getSafetyDelay('sld-mist', 6);
                if (this._mistSldT >= mistDelay && !this._mistSld) {
                    this._mistSld = true;
                    this.safetyAction('SLD', 'ME-MIST');
                }
            }
        } else {
            this._mistSldT = 0;
            if (this._mistPre) {
                this._mistPre = false;
                this.sldPreAlarmClear('ME-MIST');
            }
            if (this._mistSld) {
                this._mistSld = false;
                this.safetyClear('SLD', 'ME-MIST');
            }
        }

        // 慢降锁存复位：减速原因已消失，且本船车令（控制位置车钟）拉到 40 rpm 以下 → 解除自动减速
        if (this.slowDown && this.sldAwaitReset
            && !Object.keys(this.sldCauses || {}).length
            && Math.abs(this.rpmCmd) < 40) {
            this.slowDown = false;
            this.sldAwaitReset = false;
            // 报警信息随复位处理：已应答 → 移除 SLOWDOWN ACTIVE 行；未应答 → 转 NORMAL
            if (this.alarm) {
                if (this.acked) {
                    this.messages = (this.messages || []).filter((m) => !m.startsWith('SLOWDOWN ACTIVE'));
                    if (!this.messages.length) this.alarm = false;
                } else {
                    this.messages = (this.messages || []).map((m) => (m.startsWith('SLOWDOWN ACTIVE')
                        ? 'SLOWDOWN ACTIVE, NORMAL' : m));
                }
                this.alarmText = this.messages[0] || '';
            }
        }

        // 慢降锁存期间（原因已消失、等车钟拉到 40 以下）：报警栏必须保留 SLOWDOWN ACTIVE 行
        if (this.slowDown && this.sldAwaitReset) {
            if (!(this.messages || []).some((m) => m.startsWith('SLOWDOWN ACTIVE'))) {
                this.messages = ['SLOWDOWN ACTIVE, ACTIVE', ...(this.messages || [])].slice(0, 2);
            }
            if (!this.alarm) this.alarm = true;
        }

        // 自动停车复位：安保停车后，把（控制位置的）车钟拉回 STOP → 解除停车、恢复备车
        if (this.shutDown && this.shdResetArmed && this._shdStopAck) {
            this.shdResetArmed = false;
            this._shdStopAck = false;
            this.shutDown = false;
            this.loLowLowShd = false;
            this.jcwLowShd = false;
            this.overspeedTripped = false;
            this._loFltT = 0;                          // 滑油滤器脏堵：复位后重新计时（故障仍在 ⇒ 10 s 后再次停车）
            this.cancelSHDBy = { BRIDGE: false, ECR: false, LOCAL: false };
            this.cancelSHD = false;
            if (!this.emStopped) {
                this.engineReady = true;               // 复位后备车完成
                this.startBlocked = false;
            }
            this._shutAlarmReturn();                   // 已应答 → 清除；未应答 → 转 NORMAL
        }

        // 起动电磁阀 A 的保持逻辑：起动中一直得电，转速升到发火转速以上（或停机/停车）后失电
        if (this.engineTripped) this._startAOn = false;
        else if (!this.starting && (Math.abs(this.rpm) > FIRE_RPM || Math.abs(this.rpm) <= 1)) this._startAOn = false;

        // 辅机子系统（主机滑油 / 缸套冷却水 / 液压控制油）缺失 → 主机停机原因判定（带延时 + 报警栏）
        this._syncAuxTrip(dt);

        // 手柄自动起动：手柄离开 STOP（有转速给定）且主机未运行 → 自动进入起动过程
        this._autoStart();

        // 起动过程：起动空气转车（约 3 s，转速由 0 平顺升到 ~12 rpm，不出现 10 rpm 平台）
        if (this.starting) {
            this.startTimer += dt;
            this.startAir = Math.max(21, this.startAir - dt * 2.2);
            if (this.startTimer > (this.slowTurning ? START_DURATION + (this.slowTurnDurS || 10) : START_DURATION)) {
                this.starting = false;
                this.mainStartValveOpen = false;
                this.running = true;
                this.rpm = this._startDir >= 0 ? Math.max(this.rpm, 12) : Math.min(this.rpm, -12);
            }
        } else {
            // 起动空气由空压机补气
            if (this.startAir < 28.3) this.startAir = Math.min(28.3, this.startAir + dt * 0.55);
        }
        // 调速手柄从「起动」位转到**调速区**：SETP 从当前转速接着走（无扰切换），
        // 否则 SETP 会从 0 重新爬升，把已经起来的转速又拉下去（至少保持在最低稳定转速 21 rpm）
        if (this._startLeverPrev && !this.startLever && Math.abs(this.rpm) > 1) this.setp = this.rpm;
        this._startLeverPrev = !!this.startLever;

        // ① 限制链路：由车令 rpmCmd 计算受限的 SETP（加速率 / 负荷程序 / 临界区避让 …）
        this._stepSetp(dt);

        // 机旁起动旋钮（冲车 / 慢转）：只有控制权在机旁、且未安保停车时才由起动空气带转
        const knobPos = this.startKnob || 'AUTO';
        const knobOk = this.controlPos === CONTROL_POS.LOCAL && knobPos !== 'AUTO'
            && !this.starting && !this.shutDown && !this.emStopped;
        // 操纵权在机旁 + 1 号气缸起动阀在工作（有气）：即使副车钟在 FWE（完车）也能操纵主机 ——
        // 由起动空气缓慢带转，最高到 LOCAL_AIR_RPM（35 rpm），实际转速由气缸组件同步显示
        // 机旁应急操纵：起动空气把转速带到 25 rpm 以上后，若高压油泵在机旁控制（手轮 B 接油门拉杆），
        // 改由调油手轮油量决定稳定转速（10 % → 21 rpm，90 % → 68 rpm；< 10 % 减速熄火）
        {
            const hwMode = this.isLocalManual() && this.controlPos === CONTROL_POS.LOCAL
                && this.isFuelLocal() && this.fuelLinkSource() === 'HANDBWHEEL'
                && !this.starting && !this.shutDown && !this.emStopped && !this.engineTripped;
            this._hwFuelMode = hwMode;
            const fuelPct = Number(this.localMan && this.localMan.fuel) || 0;
            // 接管条件：手轮 B 在控制燃油 + 油量给到 10 % 以上（有油可烧）+ 起动空气已把转速带到发火转速（25 rpm）以上
            const fuelCtrlOk = hwMode && fuelPct >= FUEL_RPM_LO;
            if (!fuelCtrlOk) this._fuelCtrlOn = false;
            else if (Math.abs(this.rpm) >= 25) this._fuelCtrlOn = true;
            // 熄火（停转）⇒ 解除接管：必须重新用「起动空气」把转速带到 25 rpm 以上才会再次喷油燃烧
            if (Math.abs(this.rpm) < 1) this._fuelCtrlOn = false;
        }
        // 起动空气把主机带转的条件：
        //   · 1 号气缸起动阀有气（空气分配器在工作）—— 与操纵地点无关；
        //   · 或**调速手柄在「起动」位**且尚未发火 —— 持续带转直到转速超过发火转速；
        // 发火后 / 停车 / 应急停车 / 正在起动时都不再由起动空气带转。
        const govFired = !!(this.governor && this.governor.fired);
        // 手柄在「起动」位时，一旦发火（到 25 rpm）就撤掉起动空气，改由调速器维持在自持转速
        const startAirOff = this.startLever && govFired;
        const remoteStartAir = !!(this.remote && this.remote.start90 && this.controlPos === CONTROL_POS.BRIDGE);
        const cylOk = ((!!this.cylStartAir && !startAirOff) || remoteStartAir
            || (this.startLever && !govFired && this.startPermit !== false))
            && !this.starting && !this.shutDown && !this.emStopped && !this._fuelCtrlOn;
        this._cylTurn = cylOk && !knobOk;
        this._airTurn = knobOk || this._cylTurn;
        const airTarget = knobPos === 'BLOW' ? BLOW_RPM : SLOWTURN_RPM;
        const airRate = knobPos === 'BLOW' ? BLOW_RATE : SLOWTURN_RATE;

        // 盘车机：点动时电机电流（转不转 × 脱开/合上），合上时带动主机很低速正/反转
        const tgJog = this.turningGearJog || 0;
        const tgRun = tgJog !== 0 && !!this.turningGearPower;
        const tgEngaged = !this.turningGearOut;
        const tgTargetA = tgRun ? (tgEngaged ? TG_LOAD_CURRENT : TG_FREE_CURRENT) : 0;
        this.tgCurrent += (tgTargetA - this.tgCurrent) * Math.min(1, dt / TG_CURRENT_TAU);
        this._tgDriven = tgRun && tgEngaged;

        if (this.starting) {
            // 起动空气转车阶段：**主起动阀开到位（1 s）之后**才按起动方向平顺转到约 ±12 rpm
            if (this.startTimer >= VALVE_STROKE) {
                const turn = (this._startDir || 1) * 12;
                this.rpm += (turn - this.rpm) * Math.min(1, dt * 1.2);
            }
        } else if (this._tgDriven) {
            // 盘车机合上 → 带主机低速正/反转（不是燃油运行）
            const turn = tgJog * TG_JOG_RPM;
            this.rpm += (turn - this.rpm) * Math.min(1, dt * 2.5);
        } else if (this._cylTurn) {
            // 1 号气缸起动阀的起动空气带转（任何操纵地点都有效）
            //   · 慢转电磁阀**未通电**（主起动阀工作）→ 缓慢升到 35 rpm 后保持
            //   · 慢转电磁阀**已通电**（主起动阀不工作，只经慢转阀）→ 3 s 升到 5 rpm 后保持不变
            const slowOn = !!this.slowTurnPower;
            const mag = slowOn ? LOCAL_SLOW_RPM : LOCAL_AIR_RPM;
            const dirS = this._startDirection();                       // 车令为 0 时按换向车钟（倒车起动为 −1）
            const tgt = dirS * mag;
            const rate = slowOn ? (LOCAL_SLOW_RPM / LOCAL_SLOW_SEC) : LOCAL_AIR_RATE;
            this.rpm = this.rpm + clamp(tgt - this.rpm, -rate * dt, rate * dt);
        } else if (this._airTurn) {
            // 冲车 / 慢转：起动空气带主机正转（冲车逐渐升到 20 rpm 后保持，慢转稳定在很低转速）
            this.rpm = Math.max(0, Math.min(airTarget, this.rpm + airRate * dt));
        } else {
            // ①5 静止且未起动：不自行升速（必须由起动程序用起动空气转起来）
            const atRest = !this.running && Math.abs(this.rpm) < 1;
            if (atRest) {
                this.rpm = 0;
            } else {
            // ② 主机转速追随 SETP（慢降时目标受限）
            let target = this.setp;
            // 机旁：高压油泵由手轮 B 控制时 ——
            //   · 已接管（转速 > 发火转速 25 rpm 且有油）：油量决定稳定转速（平滑升 / 降）
            //   · 未接管（转速低于发火转速 / 油量 < 10 % / 已熄火）：**不喷油、不产生扭矩**，
            //     转速只能靠起动空气带上去（起动空气本身走 _airTurn / _cylTurn 分支）
            if (this._hwFuelMode) {
                const lm = this.localMan || {};
                const dirStop = (lm.dir || 'STOP') === 'STOP';
                const sign = lm.dir === 'ASTERN' ? -1 : 1;
                target = (this._fuelCtrlOn && !lm.stop && !dirStop)
                    ? sign * this.localFuelRpm(lm.fuel) : 0;
            }
            // 调速手柄在「起动」位且已发火 ⇒ 维持在自持转速（25 rpm），与车令 0 无关
            if (this.startLever && govFired) {
                target = (this._startDir || (this.rpm >= 0 ? 1 : -1)) * SELF_SUSTAIN_RPM;
            }
            if (this.slowDown && !this.cancelSLD) target = Math.min(target, target > 0 ? 40 : target);
            // Engine Tripped（安保停车 / 辅机缺失 / 应急停车 / 超速）：燃油切断、转速快速降到 0
            const tripped = this.engineTripped;
            if (tripped) target = 0;
            // 实际喷油量为 0（卸油阀动作 / 停油）⇒ **不燃烧、不产生扭矩**：
            //   目标转速直接给 0 并按停车速率快速降下来（起动空气带转另走 _cylTurn / _airTurn 分支，
            //   那里最高只到 LOCAL_AIR_RPM = 35 rpm）
            // 起动空气正在带转时不算「无油停车」（否则起动空气与「不燃烧就停车」互相打架，转速卡在 25 以下）
            const airStarting = !!(this.remote && this.remote.start90 && this.controlPos === CONTROL_POS.BRIDGE) || this._cylTurn || this._airTurn;
            const noFuel = (typeof this.fuelInject === 'number' && this.fuelInject <= 0.01 && !this._fuelCtrlOn && !airStarting);
            if (noFuel) target = 0;
            // 速率（rpm/s）：停车动作 55；其余按主机惯性最快变化率（≈4.53 → 68→0 约 15 s）
            const localStop = this.isLocalManual() && this.localMan && this.localMan.stop;
            const rate = (tripped || localStop || noFuel) ? 55 : (this.inertiaRate || 68 / 15);
            const diff = target - this.rpm;
            if (Math.abs(diff) > 0.2) {
                this.rpm += clamp(diff, -rate * dt, rate * dt);
            } else {
                this.rpm = target;
            }
            }
        }
        // 不再把 rpm 取整到 0.1：惯性速率很慢（约 4.53 rpm/s），每帧取整会累积掉速
        if (Math.abs(this.rpm) < 0.05) this.rpm = 0;

        // 负荷随转速（22 % + 0.9 × |rpm|，上限 105 %；负荷限制时封顶 80 %）
        // 倒车同样按转速绝对值计负荷：反向转速越大，负荷越大
        const cap = (this.loadLimit && !this.cancelLimits) ? 80 : 105;
        const absRpm = Math.abs(this.rpm);
        const tLoad = (absRpm > 0.5 && !this._tgDriven && !this._airTurn) ? Math.min(cap, 22 + absRpm * 0.9) : 0;
        this.load += (tLoad - this.load) * Math.min(1, dt * 1.6);
        this.load = Math.round(this.load * 10) / 10;

        // 盘车机带转不算「主机运行」（不燃油、不算运行小时）
        this.running = !this.starting && Math.abs(this.rpm) > 1 && !this._tgDriven && !this._airTurn;

        // 主机遥控系统（驾驶台）自动操纵时序：84 停车 / 86 正车换向 / 88 倒车换向 / 90 起动
        this._stepRemoteSeq(dt);

        // 电子调速器：由给定 / 实际转速偏差算出油门开度指令（供电动执行器）
        this._stepGovernor(dt);

        // 转向不符（车钟与转向相反）：本仿真不触发该报警（换向制动过程中会误判）
        this.wrongWay = false;

        // 辅助鼓风机 / 液压动力泵（ME 主机页电机控制盒）
        this._stepAuxMachines(dt);

        // 备车条件：Start Blocked / Ready for Start 统一由模型计算（Engine State 页与状态条共用）
        this._syncReadiness();

        if (this.lampTestTimer > 0) {
            this.lampTestTimer -= dt;
            if (this.lampTestTimer <= 0) this.lampTest = false;
        }
        if (this.refuseFlash > 0) this.refuseFlash -= dt;

        // 运行小时与转数计数：**主机停转（|rpm| < 1）时不累加**
        if (Math.abs(this.rpm) > 1 && !this._tgDriven && !this._airTurn) {
            this.runHours += dt / 3600;
            this.rev += dt * 1.7 * (Math.abs(this.rpm) / 68);   // 转数与转速成正比，停转即停止计数
        }
    }
}

/** 取系统里的模型实例（组件统一走这里，缺省时就地创建） */
export function ac600Of(sys) {
    if (!sys) return null;
    if (!sys.ac600) sys.ac600 = new AC600Solver(sys);
    return sys.ac600;
}
