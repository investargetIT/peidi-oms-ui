import type { FinanceFeeFormulaCell } from '@/services/channelExtendCostApi';

/**
 * 渠道推广费用「汇总金额取数单元格」坐标工具
 *
 * 用户在费用统计弹窗中点击金额格维护「本期费用」计算逻辑时，
 * 使用 x/y 坐标定位一个金额格：
 *   xCoord = 一级分类 / 二级分类 / 业务描述（如：平台费用/赔付/售后费用-欺诈发货）
 *   yCoord = 列名（计算结果 / 收入金额 / 支出金额）
 */

export const FORMULA_TYPE_CURRENT_EXPENSE = 'currentExpense' as const;
export const FORMULA_TYPE_CURRENT_COLLECTION = 'currentCollection' as const;

export const FORMULA_Y_CALCULATE = '计算结果';
export const FORMULA_Y_TOTAL_INCOME = '收入金额';
export const FORMULA_Y_TOTAL_EXPENSE = '支出金额';
export const FORMULA_Y_INCOME_SUM = '收入金额合计';
export const FORMULA_Y_EXPENSE_SUM = '支出金额合计';

/** 明细表中允许点击维护的金额列（行级金额，不含合并的合计列） */
export const FORMULA_EDITABLE_Y_COORDS = [
  FORMULA_Y_TOTAL_INCOME,
  FORMULA_Y_TOTAL_EXPENSE,
  FORMULA_Y_CALCULATE,
];

export interface FormulaCellRowLike {
  feeMajorCategory?: string | null;
  feeCategory?: string | null;
  businessCode?: string | null;
  businessDesc?: string | null;
  totalIncome?: number | null;
  totalExpense?: number | null;
  calculate?: number | null;
  incomeSum?: number | null;
  expenseSum?: number | null;
}

export interface FormulaCellRuleLike {
  xCoord: string;
  yCoord: string;
  businessCode?: string | null;
  businessDesc?: string | null;
}

export const buildFormulaXCoord = (row: FormulaCellRowLike): string =>
  [row.feeMajorCategory, row.feeCategory, row.businessDesc]
    .map((v) => String(v ?? '').trim())
    .join('/');

export const formulaCoordKey = (xCoord: string, yCoord: string): string =>
  `${xCoord}||${yCoord}`;

export const formulaCellKeyOfRecord = (row: FormulaCellRowLike, yCoord: string): string =>
  formulaCoordKey(buildFormulaXCoord(row), yCoord);

export const isFormulaEditableY = (yCoord: string): boolean =>
  FORMULA_EDITABLE_Y_COORDS.includes(yCoord);

/** 取某个单元格对应的金额（用于把该格加入本期费用） */
export const formulaCellValue = (row: FormulaCellRowLike, yCoord: string): number => {
  let value: number | null | undefined;
  switch (yCoord) {
    case FORMULA_Y_TOTAL_INCOME:
      value = row.totalIncome;
      break;
    case FORMULA_Y_TOTAL_EXPENSE:
      value = row.totalExpense;
      break;
    case FORMULA_Y_CALCULATE:
      value = row.calculate;
      break;
    case FORMULA_Y_INCOME_SUM:
      value = row.incomeSum;
      break;
    case FORMULA_Y_EXPENSE_SUM:
      value = row.expenseSum;
      break;
    default:
      value = undefined;
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
};

export const isRecordCellSelected = (
  row: FormulaCellRowLike,
  yCoord: string,
  rules?: FormulaCellRuleLike[],
): boolean => {
  if (!rules || rules.length === 0) return false;
  const key = formulaCellKeyOfRecord(row, yCoord);
  return rules.some((rule) => {
    if (!rule || !rule.xCoord || !rule.yCoord) return false;
    return formulaCoordKey(rule.xCoord, rule.yCoord) === key;
  });
};

/** 从规则列表里按 x/y 坐标去重 */
export const dedupeFormulaCellRules = <T extends FormulaCellRuleLike>(rules: T[]): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  (rules || []).forEach((rule) => {
    if (!rule || !rule.xCoord || !rule.yCoord) return;
    const key = formulaCoordKey(rule.xCoord, rule.yCoord);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(rule);
  });
  return out;
};

export type FormulaCellLike = FinanceFeeFormulaCell;
