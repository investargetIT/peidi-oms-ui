import React from 'react';

export interface PromotionFeeLogicNoteProps {
  /** 「站内推广费用名称」的平台口径说明 */
  promotionName: string;
  /** 平台额外说明（可选） */
  extra?: React.ReactNode;
}

/**
 * 「计算逻辑说明」中的推广费块口径（各渠道费用统计共用，放在各自说明的 <ul> 内）。
 *
 * 只写页面可见的列和算法，不写接口字段 / 匹配规则，方便财务直接对着页面核对。
 */
const PromotionFeeLogicNote: React.FC<PromotionFeeLogicNoteProps> = ({ promotionName, extra }) => (
  <li style={{ marginBottom: 2 }}>
    <strong>推广费块：</strong>和上方渠道余额对账是两套账户，
    <strong>不参与上方校验</strong>，只用于单独核对推广费账户。
    <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
      <div>· 站内推广费用名称：{promotionName}。</div>
      <div>
        · 列顺序：上月余额 → 期末余额 → 本月收入（充值）→ 本月支出（消耗）→ 计算余额 → 校验。
      </div>
      <div>
        · <strong>计算余额</strong> = 上月余额 + 本月收入 − 本月支出；
        <strong>校验</strong> = 计算余额 − 期末余额。
      </div>
      <div>· |校验| &lt; 0.001 显示绿色 0.00，否则红色显示实际差异。</div>
      <div>· 字段缺失按 0 参与计算；期末余额缺失时校验显示「-」。</div>
      <div>· 天猫多账户按账户名称分行展示；其他平台为单账户。</div>
      {extra ? <div>· {extra}</div> : null}
    </div>
  </li>
);

export default PromotionFeeLogicNote;
