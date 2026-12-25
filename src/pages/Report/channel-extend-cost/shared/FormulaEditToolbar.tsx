import React from 'react';
import { Button, Space } from 'antd';
import {
  CONTRIBUTION_KIND_LABEL,
  type ContributionKind,
} from './ContributionHighlight';

export interface FormulaEditToolbarProps {
  editingKind: ContributionKind | null;
  saving?: boolean;
  disabled?: boolean;
  onBegin: (kind: ContributionKind) => void;
  onCancel: () => void;
  onSave: () => void;
}

/** 各渠道费用统计明细表右上角：编辑本期费用 / 本期收款 + 保存 / 取消 */
const FormulaEditToolbar: React.FC<FormulaEditToolbarProps> = ({
  editingKind,
  saving,
  disabled,
  onBegin,
  onCancel,
  onSave,
}) => {
  if (editingKind) {
    return (
      <Space size={8} style={{ fontWeight: 'normal' }}>
        <span style={{ fontSize: 12, color: '#8c6d1f' }}>
          当前编辑：{CONTRIBUTION_KIND_LABEL[editingKind]}；点击金额格选择/取消，选好后点保存（滑过不高亮）
        </span>
        <Button type="primary" size="small" loading={saving} onClick={onSave}>
          保存
        </Button>
        <Button size="small" onClick={onCancel} disabled={saving}>
          取消
        </Button>
      </Space>
    );
  }
  return (
    <Space size={8} style={{ fontWeight: 'normal' }}>
      <Button size="small" disabled={disabled} onClick={() => onBegin('currentExpense')}>
        编辑本期费用
      </Button>
      <Button size="small" disabled={disabled} onClick={() => onBegin('currentCollection')}>
        编辑本期收款
      </Button>
    </Space>
  );
};

export default FormulaEditToolbar;
