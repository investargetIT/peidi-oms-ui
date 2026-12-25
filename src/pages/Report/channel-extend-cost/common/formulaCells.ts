import ChannelExtendCostApi, {
  type FinanceFeeFormulaCell,
  type FinanceFeeFormulaType,
} from '@/services/channelExtendCostApi';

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


export interface FormulaCellRuleMatchCell {
  xCoord: string;
  yCoord: string;
  businessCode?: string | null;
  businessDesc?: string | null;
}

/** 通配坐标：* 匹配任意段；!a,!b 匹配排除 a、b 后的任意段（也支持 !a|b） */
export const matchFormulaSegment = (pattern: string, actual: string): boolean => {
  const p = String(pattern ?? '').trim();
  const a = String(actual ?? '').trim();
  if (p === '' ) return false;
  if (p === '*') return true;
  if (p.startsWith('!')) {
    const excluded = p
      .slice(1)
      .split(/[,|]/)
      .map((v) => v.trim().replace(/^!/, ''));
    return !excluded.includes(a);
  }
  return p === a;
};

/** x 坐标按 / 分段匹配：支持 *（任意段）和 !（排除段） */
export const matchFormulaXCoord = (pattern: string, actual: string): boolean => {
  const p = String(pattern ?? '').trim();
  const a = String(actual ?? '').trim();
  if (!p) return false;
  if (p === '*') return true;
  if (p === a) return true;
  if (!p.includes('*') && !p.includes('!')) return false;
  const pSegments = p.split('/');
  const aSegments = a.split('/');
  if (pSegments.length !== aSegments.length) return false;
  return pSegments.every((seg, idx) => matchFormulaSegment(seg, aSegments[idx] ?? ''));
};

/** y 坐标支持前导 -（扣减该项）以及 * / ! 匹配 */
export const parseFormulaYCoord = (yCoord: string): { pattern: string; sign: number } => {
  const raw = String(yCoord ?? '').trim();
  if (raw.startsWith('-')) return { pattern: raw.slice(1).trim(), sign: -1 };
  if (raw.startsWith('+')) return { pattern: raw.slice(1).trim(), sign: 1 };
  return { pattern: raw, sign: 1 };
};

export const matchFormulaYCoord = (pattern: string, actual: string): boolean =>
  matchFormulaSegment(pattern, actual);

export const formulaRuleMatchesCell = (
  rule: FormulaCellRuleLike | null | undefined,
  cell: FormulaCellRuleMatchCell,
): boolean => {
  if (!rule || !rule.xCoord || !rule.yCoord) return false;
  const { pattern } = parseFormulaYCoord(rule.yCoord);
  if (!matchFormulaYCoord(pattern, cell.yCoord)) return false;
  // 兼容历史按业务编码配置的规则：业务编码一致时直接命中（如拼多多按业务编码维护的默认规则）
  if (rule.businessCode && cell.businessCode && rule.businessCode === cell.businessCode) {
    return true;
  }
  return matchFormulaXCoord(rule.xCoord, cell.xCoord);
};

export const isRecordCellSelected = (
  row: FormulaCellRowLike,
  yCoord: string,
  rules?: FormulaCellRuleLike[],
): boolean => {
  if (!rules || rules.length === 0) return false;
  const cell = {
    xCoord: buildFormulaXCoord(row),
    yCoord,
    businessCode: row.businessCode,
    businessDesc: row.businessDesc,
  };
  return rules.some((rule) => formulaRuleMatchesCell(rule, cell));
};

export interface FormulaCellCandidate {
  xCoord: string;
  yCoord: string;
  value: number;
  businessCode?: string | null;
  businessDesc?: string | null;
  /** 明细面板展示用名称，不传则按 x/y 拼接 */
  label?: string;
  /** 供渠道拆分展示分组（如 合计行、分类行、钱包支出） */
  group?: string;
}

export interface FormulaEvaluationItem {
  label: string;
  value: number;
  xCoord: string;
  yCoord: string;
  group?: string;
}

export interface FormulaEvaluationResult {
  total: number;
  items: FormulaEvaluationItem[];
  /** 是否配置了规则；为 false 时调用方走历史默认逻辑 */
  matched: boolean;
}

/** 按数据库规则求值：逐金额格匹配，取首个命中规则并按 y 前导 - 取负 */
export const evaluateFormulaCandidates = (
  rules: FormulaCellRuleLike[] | null | undefined,
  candidates: FormulaCellCandidate[],
): FormulaEvaluationResult => {
  const activeRules = (rules || []).filter((r) => r && r.xCoord && r.yCoord);
  if (activeRules.length === 0) {
    return { total: 0, items: [], matched: false };
  }
  let total = 0;
  const items: FormulaEvaluationItem[] = [];
  candidates.forEach((candidate) => {
    const rule = activeRules.find((r) => formulaRuleMatchesCell(r, candidate));
    if (!rule) return;
    const { sign } = parseFormulaYCoord(rule.yCoord);
    const rawValue = Number.isFinite(candidate.value) ? candidate.value : 0;
    const value = rawValue * sign;
    total += value;
    items.push({
      label:
        candidate.label ||
        `${candidate.businessCode ? `${candidate.businessCode} ` : ''}${candidate.businessDesc || ''}（${candidate.yCoord}）`.trim(),
      value,
      xCoord: candidate.xCoord,
      yCoord: candidate.yCoord,
      group: candidate.group,
    });
  });
  return { total, items, matched: true };
};

export interface ChannelFormulaRules {
  [FORMULA_TYPE_CURRENT_EXPENSE]?: FinanceFeeFormulaCell[];
  [FORMULA_TYPE_CURRENT_COLLECTION]?: FinanceFeeFormulaCell[];
}

/** 并行加载渠道的「本期费用 / 本期收款」取数规则；单个失败按空数组处理，不阻塞页面 */
export const loadChannelFormulaRules = async (channel: string): Promise<ChannelFormulaRules> => {
  const load = async (formulaType: FinanceFeeFormulaType) => {
    try {
      const res = await ChannelExtendCostApi.getFeeFormulaCells({ channel, formulaType });
      if (res && res.code === 200 && Array.isArray(res.data)) return res.data;
    } catch (e) {
      console.warn(`加载 ${channel} ${formulaType} 取数规则失败`, e);
    }
    return [];
  };
  const [currentExpense, currentCollection] = await Promise.all([
    load(FORMULA_TYPE_CURRENT_EXPENSE),
    load(FORMULA_TYPE_CURRENT_COLLECTION),
  ]);
  return { currentExpense, currentCollection };
};
