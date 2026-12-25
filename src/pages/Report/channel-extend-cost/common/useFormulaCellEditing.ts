import { useState } from 'react';
import { message } from 'antd';
import ChannelExtendCostApi, { type FinanceFeeFormulaCell } from '@/services/channelExtendCostApi';
import {
  CONTRIBUTION_KIND_LABEL,
  type ContributionKind,
} from '../shared/ContributionHighlight';
import {
  dedupeFormulaCellRules,
  formulaCoordKey,
  formulaRuleMatchesCell,
  type ChannelFormulaRules,
  type FormulaCellRuleLike,
} from './formulaCells';

export interface ToggleFormulaCellArgs {
  xCoord: string;
  yCoord: string;
  businessCode?: string | null;
  businessDesc?: string | null;
}

/**
 * 本期收款 / 本期费用 取数单元格编辑通用状态：
 *   - beginEdit(kind)：载入对应规则的副本
 *   - toggleCell：按 x/y 坐标选择或取消
 *   - save：调用后端按 kind 覆盖保存，并回调更新对应规则
 */
export function useFormulaCellEditing(args: {
  channel: string;
  rules: ChannelFormulaRules;
  onSaved: (kind: ContributionKind, saved: FinanceFeeFormulaCell[]) => void;
}) {
  const { channel, rules, onSaved } = args;
  const [editingKind, setEditingKind] = useState<ContributionKind | null>(null);
  const [editingCells, setEditingCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [saving, setSaving] = useState(false);

  const beginEdit = (kind: ContributionKind) => {
    const source = kind === 'currentCollection' ? rules.currentCollection : rules.currentExpense;
    setEditingCells(dedupeFormulaCellRules((source || []).map((it) => ({ ...it }))));
    setEditingKind(kind);
  };

  const cancelEdit = () => {
    setEditingKind(null);
    setEditingCells([]);
  };

  const toggleCell = (cell: ToggleFormulaCellArgs) => {
    if (!editingKind) return;
    if (!cell.xCoord || !cell.yCoord) return;
    const key = formulaCoordKey(cell.xCoord, cell.yCoord);
    setEditingCells((prev) => {
      if (prev.some((it) => formulaCoordKey(it.xCoord, it.yCoord) === key)) {
        return prev.filter((it) => formulaCoordKey(it.xCoord, it.yCoord) !== key);
      }
      return [
        ...prev,
        {
          channel,
          formulaType: editingKind,
          xCoord: cell.xCoord,
          yCoord: cell.yCoord,
          businessCode: cell.businessCode || undefined,
          businessDesc: cell.businessDesc || undefined,
        },
      ];
    });
  };

  const save = async () => {
    if (!editingKind) return;
    const savingKind = editingKind;
    setSaving(true);
    try {
      const res = await ChannelExtendCostApi.saveFeeFormulaCells({
        channel,
        formulaType: savingKind,
        items: dedupeFormulaCellRules(editingCells).map((it) => ({
          xCoord: it.xCoord,
          yCoord: it.yCoord,
          businessCode: it.businessCode || undefined,
          businessDesc: it.businessDesc || undefined,
        })),
      });
      if (res && res.code === 200) {
        const saved = Array.isArray(res.data) ? res.data : [];
        onSaved(savingKind, saved);
        setEditingKind(null);
        setEditingCells([]);
        message.success(`${CONTRIBUTION_KIND_LABEL[savingKind]}计算逻辑已保存`);
      } else {
        message.error(res?.msg || '保存失败');
      }
    } catch (e) {
      console.error(`保存${CONTRIBUTION_KIND_LABEL[savingKind]}计算逻辑失败:`, e);
      message.error('保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const isCellSelectedInEditing = (cell: FormulaCellRuleLike) =>
    editingCells.some((rule) => formulaRuleMatchesCell(rule, cell));

  return {
    editingKind,
    editingCells,
    saving,
    beginEdit,
    cancelEdit,
    toggleCell,
    save,
    isCellSelectedInEditing,
  };
}
