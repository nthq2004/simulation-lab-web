/**
 * Konva 转换开关（旋钮）绘制工具 —— 供机旁面板 / 遥控面板复用
 *
 * 外观（平台标准）：白色外框圆 + 黑色圆面 + 白色指示条 + 端部指示块
 * 档位：2 档 → 左 −45° / 右 +45°；3 档 → 左 −90° / 中 0° / 右 +90°
 * 操作：点右半区顺时针、左半区逆时针；端点不循环
 */

export const KNOB_R = 22;

/** 底座（静态层）：白框 + 黑面 */
export function drawKnobBase(g, cx, cy, R = KNOB_R) {
    g.add(new Konva.Circle({ x: cx, y: cy, radius: R, fill: '#ffffff', stroke: '#9aa0a0', strokeWidth: 1.2 }));
    g.add(new Konva.Circle({ x: cx, y: cy, radius: R - 6, fill: '#141414', stroke: '#000000', strokeWidth: 1 }));
}

/** 手柄（动态层），返回 Konva.Group（用 rotation 表示档位） */
export function makeKnobHandle(cx, cy, R = KNOB_R) {
    const g = new Konva.Group({ x: cx, y: cy, rotation: 0 });
    g.add(new Konva.Rect({
        x: -3.5, y: -(R - 5), width: 7, height: (R - 5) * 2, cornerRadius: 3.5,
        fill: 'rgba(0,0,0,0)', stroke: '#ffffff', strokeWidth: 1.8,
    }));
    g.add(new Konva.Rect({ x: -2, y: -(R - 10), width: 4, height: 9, cornerRadius: 1, fill: '#ffffff' }));
    return g;
}

/** 档位角度表 */
export function knobAngles(n) {
    if (n <= 1) return [0];
    if (n === 2) return [-45, 45];
    return [-90, 0, 90];
}

/** 由（指针位置 / 事件）判断换档方向：右半区 +1、左半区 −1 */
export function knobDir(node, e) {
    const stage = node && node.getStage && node.getStage();
    const evt = e && (e.evt || e);
    const ptr = (evt && typeof evt.clientX === 'number' && stage)
        ? stage.getPointerPosition()
        : null;
    if (!ptr) return 1;                                  // 程序化点击 → 顺时针
    const box = node.getClientRect();
    return ptr.x >= box.x + box.width / 2 ? 1 : -1;
}
