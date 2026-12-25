import type { FinanceDyCostStatVo } from '@/services/channelExtendCostApi';
import { dyBizDescOf, dyColumnMetaOf, dyIncomeOf, dyOutgoOf } from './dyFeeMapping';
import {
  evaluateFormulaCandidates,
  type FormulaCellCandidate,
  type FormulaCellRuleLike,
} from '../common/formulaCells';

/**
 * 抖音 - 批量导出统计计算
 *
 * 从 DyExtendCostBase「费用统计」弹窗里的计算逻辑抽成纯函数，
 * 弹窗渲染和「批量导出 Excel」共用同一份口径，保证两边展示完全一致。
 */

/** 本期费用五个费用列 */
const DY_EXPENSE_FEE_COLUMNS = ['平台服务费', '佣金', '服务商佣金', '招商服务费', '站外推广费'];
const DY_SUMMARY_X_COORD = '合计';
const DY_Y_INCOME = '收入金额（入账）';
const DY_Y_EXPENSE = '支出金额（出账）';

const dyRowXCoordOf = (cat: FinanceDyCostStatVo) => {
  const name = cat.name || '';
  const meta = dyBizDescOf(name);
  return `${meta.category}/${meta.mgmtName}/${name}`;
};

const dyRowHasColumn = (cat: FinanceDyCostStatVo, yCoord: string) => {
  if (yCoord === DY_Y_INCOME || yCoord === DY_Y_EXPENSE || yCoord === '订单净收入') return true;
  return (cat.details || []).some((d) => d.name === yCoord);
};

const dyRowCellValueOf = (cat: FinanceDyCostStatVo, yCoord: string) => {
  if (yCoord === '订单净收入') {
    if (cat.name === '小额打款') return typeof cat.value === 'number' ? cat.value : 0;
    const d = (cat.details || []).find((x) => x.name === '订单净收入');
    return d && typeof d.value === 'number' ? d.value : 0;
  }
  const v = typeof cat.value === 'number' ? cat.value : 0;
  if (yCoord === DY_Y_INCOME) return dyIncomeOf(v);
  if (yCoord === DY_Y_EXPENSE) return dyOutgoOf(v);
  const detail = (cat.details || []).find((d) => d.name === yCoord);
  return detail && typeof detail.value === 'number' ? detail.value : 0;
};

const dySummaryCellValueOf = (summaryRow: Record<string, number>, yCoord: string) => {
  if (yCoord === DY_Y_INCOME) {
    return typeof summaryRow['收入金额'] === 'number' ? summaryRow['收入金额'] : 0;
  }
  if (yCoord === DY_Y_EXPENSE) {
    return typeof summaryRow['支出金额'] === 'number' ? summaryRow['支出金额'] : 0;
  }
  return typeof summaryRow[yCoord] === 'number' ? summaryRow[yCoord] : 0;
};

const dyIsExpenseCategory = (cat: FinanceDyCostStatVo) => {
  const meta = dyBizDescOf(cat.name || '');
  return meta.category === '平台费用' || meta.category === '推广费用';
};

/**
 * 抖音金额格坐标候选：
 *   明细行 x = 分类/管报名称/业务描述（分类别），y = 动态列名 / 收入金额（入账）/ 支出金额（出账）
 *   合计行 x = 合计，y = 动态列名 / 收入金额（入账）/ 支出金额（出账）
 */
export function buildDyFormulaCandidates(args: {
  data: FinanceDyCostStatVo[];
  summaryRow: Record<string, number>;
  columnNames: string[];
}): FormulaCellCandidate[] {
  const { data, summaryRow, columnNames } = args;
  const candidates: FormulaCellCandidate[] = [];
  data.forEach((cat) => {
    const xCoord = dyRowXCoordOf(cat);
    const yCoords = new Set<string>([DY_Y_INCOME, DY_Y_EXPENSE, '订单净收入']);
    columnNames.forEach((y) => yCoords.add(y));
    (cat.details || []).forEach((d) => {
      if (d.name) yCoords.add(d.name);
    });
    const hasOrderNetIncome =
      cat.name === '小额打款' ||
      (cat.details || []).some((d) => d.name === '订单净收入');
    yCoords.forEach((yCoord) => {
      if (!dyRowHasColumn(cat, yCoord)) return;
      if (yCoord === '订单净收入' && !hasOrderNetIncome) return;
      candidates.push({
        xCoord,
        yCoord,
        value: dyRowCellValueOf(cat, yCoord),
        businessDesc: cat.name,
        label: `${cat.name || '-'}（${yCoord}）`,
        group: dyIsExpenseCategory(cat) ? 'category' : 'detail',
      });
    });
  });
  const summaryYCoords = new Set<string>([DY_Y_INCOME, DY_Y_EXPENSE, ...columnNames]);
  summaryYCoords.forEach((yCoord) => {
    candidates.push({
      xCoord: DY_SUMMARY_X_COORD,
      yCoord,
      value: dySummaryCellValueOf(summaryRow, yCoord),
      label: `${DY_SUMMARY_X_COORD} / ${yCoord}`,
      group: 'summary',
    });
  });
  return candidates;
}

/**
 * 订单净收入：仅「小额打款」按行金额回填，其余取 details 里的「订单净收入」原值
 */
export function getDyOrderNetIncome(cat: FinanceDyCostStatVo): number {
  if (cat.name === '小额打款') {
    return typeof cat.value === 'number' ? cat.value : 0;
  }
  const detail = (cat.details || []).find((d) => d.name === '订单净收入');
  return detail && typeof detail.value === 'number' ? detail.value : 0;
}

export interface DyBalanceSummary {
  billMonth: string;
  accountName: string;
  platform: string;
  endBalance: number;
  lastMonthBalance: number;
  currentCollection: number;
  currentExpense: number;
  withdraw: number;
  interest: number;
  calculatedBalance: number;
  checkDiff: number;
}

/** 汇总费用表行（只含 平台费用 / 推广费用 两类） */
export interface DyExpenseRow {
  key: string;
  category: string;
  mgmtName: string;
  desc: string;
  amount: number;
}

export interface DyBatchStatResult {
  /** 动态明细列名（「订单净收入」固定第一个，其余按出现顺序） */
  columnNames: string[];
  /** 各明细列纵向合计（含最右侧「收入金额」「支出金额」两列合计） */
  summaryRow: Record<string, number>;
  /** 抖音余额对账（顶部汇总表） */
  balance: DyBalanceSummary;
  /** 汇总费用表行（弹窗「汇总费用」表，与 dyExpenseSummaryRows 完全同口径） */
  expenseSummaryRows: DyExpenseRow[];
}

/**
 * 动态明细列名：取所有分类 details 里 name 的去重并集（保持出现顺序）
 * 「订单净收入」固定为第一列；「动账金额」「收入金额」「支出金额」三项明细
 * 与最右侧固定两列含义重复，滤除不再单独展示。
 */
export function getDyDetailColumnNames(data: FinanceDyCostStatVo[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const collect = (detailName: string | undefined) => {
    if (!detailName) return;
    if (detailName === '动账金额' || detailName === '收入金额' || detailName === '支出金额') return;
    if (!seen.has(detailName)) {
      seen.add(detailName);
      names.push(detailName);
    }
  };
  collect('订单净收入');
  data.forEach((cat) => {
    (cat.details || []).forEach((d) => {
      collect(d.name);
    });
  });
  return names;
}

/**
 * 抖音费用统计各明细列纵向合计（每列 = 所有分类该列金额之和），
 * 作为表格的合计行展示，便于核对「汇总各费用项」。
 * 订单净收入：仅小额打款按行金额回填，其余取 details 原值。
 * 右端两列合计：收入金额 = 各分类首层 value 正数之和；支出金额 = 各分类 value 负数之和。
 */
export function getDySummaryRow(data: FinanceDyCostStatVo[]): Record<string, number> {
  const acc: Record<string, number> = {};
  let incomeSum = 0;
  let expenseSum = 0;
  data.forEach((cat) => {
    (cat.details || []).forEach((d) => {
      if (
        d.name === '动账金额' ||
        d.name === '收入金额' ||
        d.name === '支出金额' ||
        d.name === '订单净收入'
      ) {
        return;
      }
      if (d.name && typeof d.value === 'number') {
        acc[d.name] = (acc[d.name] || 0) + d.value;
      }
    });
    acc['订单净收入'] = (acc['订单净收入'] || 0) + getDyOrderNetIncome(cat);
    const v = typeof cat.value === 'number' ? cat.value : 0;
    incomeSum += dyIncomeOf(v);
    expenseSum += dyOutgoOf(v);
  });
  acc['收入金额'] = incomeSum;
  acc['支出金额'] = expenseSum;
  return acc;
}

/**
 * 汇总费用表（与弹窗 dyExpenseSummaryRows 完全同口径，只取 平台费用 / 推广费用 两类）：
 *   1) 首层分类行（业务描述（分类别）映射后属于 平台费用 / 推广费用）：
 *      金额 = 该分类首层 value（净额）＝ 支出金额（出账，为负）＋ 收入金额（入账，为正）
 *   2) 费用列行（动态明细列的费用分类属于 平台费用 / 推广费用）：
 *      金额 = 该列的纵向合计（当列总计，即 summaryRow 对应列的值）
 * 排序：平台费用 → 推广费用（组间固定顺序）；组内先首层分类行、后费用列行，保持出现顺序。
 */
export function getDyExpenseSummaryRows(args: {
  data: FinanceDyCostStatVo[];
  columnNames: string[];
  summaryRow: Record<string, number>;
}): DyExpenseRow[] {
  const { data, columnNames, summaryRow } = args;
  const rows: DyExpenseRow[] = [];
  data.forEach((cat) => {
    const name = cat.name || '';
    if (!name) return;
    const meta = dyBizDescOf(name);
    if (meta.category !== '平台费用' && meta.category !== '推广费用') return;
    const v = typeof cat.value === 'number' ? cat.value : 0;
    rows.push({
      key: `biz-${name}`,
      category: meta.category,
      mgmtName: meta.mgmtName,
      desc: name,
      amount: v,
    });
  });
  columnNames.forEach((col) => {
    const meta = dyColumnMetaOf(col);
    if (meta.feeType !== '平台费用' && meta.feeType !== '推广费用') return;
    rows.push({
      key: `col-${col}`,
      category: meta.feeType,
      mgmtName: meta.mgmtName,
      desc: col,
      amount: typeof summaryRow[col] === 'number' ? summaryRow[col] : 0,
    });
  });
  const categoryOrder: Record<string, number> = { 平台费用: 0, 推广费用: 1 };
  return rows.sort((a, b) => (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9));
}

/**
 * 抖音余额对账（最上面的汇总表）：
 *   本期收款 = 订单净收入合计（合计行「订单净收入」列；仅小额打款按行金额回填）
 *   本期费用 = 合计行五个费用列 + 分类为 平台费用 / 推广费用 的各行
 *              （支出金额（出账）+ 收入金额（入账））
 *   提现 = 「提现」分类行的支出金额（出账，首层 value 为负的部分）；结息 = 默认 0
 *   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
 *   校验     = 计算余额 - 期末余额
 */
export function getDyBalanceSummary(args: {
  data: FinanceDyCostStatVo[];
  summaryRow: Record<string, number>;
  columnNames: string[];
  beginningBalance: number | null;
  endingBalance: number | null;
  yearMonth: string;
  shopName: string;
  formulaCells?: FormulaCellRuleLike[];
  collectionFormulaCells?: FormulaCellRuleLike[];
}): DyBalanceSummary {
  const { data, summaryRow } = args;
  const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
  const candidates = buildDyFormulaCandidates({
    data,
    summaryRow,
    columnNames: args.columnNames,
  });

  // 本期收款 = 数据库规则；未配置时回退：合计行「订单净收入」列（小额打款行金额回填）
  const collectionDefault = data.reduce((sum, cat) => sum + getDyOrderNetIncome(cat), 0);
  const collectionEval = evaluateFormulaCandidates(args.collectionFormulaCells, candidates);
  const currentCollection = collectionEval.matched ? collectionEval.total : collectionDefault;

  // 本期费用 = 数据库规则；未配置时回退：合计行五个费用列 + 平台费用/推广费用分类行收支
  const feeColumnTotal = DY_EXPENSE_FEE_COLUMNS.reduce(
    (sum, key) => sum + (typeof summaryRow[key] === 'number' ? summaryRow[key] : 0),
    0,
  );
  const categoryExpenseTotal = data.reduce((sum, cat) => {
    if (!dyIsExpenseCategory(cat)) return sum;
    const v = typeof cat.value === 'number' ? cat.value : 0;
    return sum + dyIncomeOf(v) + dyOutgoOf(v);
  }, 0);
  const expenseEval = evaluateFormulaCandidates(args.formulaCells, candidates);
  const currentExpense = expenseEval.matched
    ? expenseEval.total
    : feeColumnTotal + categoryExpenseTotal;

  const lastMonthBalance = safeNum(args.beginningBalance);
  const endBalance = safeNum(args.endingBalance);
  const withdrawCat = data.find((c) => c.name === '提现');
  const withdrawValue = typeof withdrawCat?.value === 'number' ? withdrawCat.value : 0;
  const withdraw = withdrawCat ? (withdrawValue < 0 ? withdrawValue : 0) : 0;
  const interest = 0;
  const calculatedBalance =
    lastMonthBalance + currentCollection + currentExpense + withdraw + interest;
  const checkDiff = calculatedBalance - endBalance;

  return {
    billMonth: args.yearMonth,
    accountName: args.shopName,
    platform: '抖音',
    endBalance,
    lastMonthBalance,
    currentCollection,
    currentExpense,
    withdraw,
    interest,
    calculatedBalance,
    checkDiff,
  };
}

/**
 * 组装抖音批量导出所需的全部统计结果
 */
export function buildDyStat(args: {
  dyStatData: FinanceDyCostStatVo[];
  beginningBalance: number | null;
  endingBalance: number | null;
  yearMonth: string;
  shopName: string;
  formulaCells?: FormulaCellRuleLike[];
  collectionFormulaCells?: FormulaCellRuleLike[];
}): DyBatchStatResult {
  const columnNames = getDyDetailColumnNames(args.dyStatData);
  const summaryRow = getDySummaryRow(args.dyStatData);
  const balance = getDyBalanceSummary({
    data: args.dyStatData,
    summaryRow,
    columnNames,
    beginningBalance: args.beginningBalance,
    endingBalance: args.endingBalance,
    yearMonth: args.yearMonth,
    shopName: args.shopName,
    formulaCells: args.formulaCells,
    collectionFormulaCells: args.collectionFormulaCells,
  });
  const expenseSummaryRows = getDyExpenseSummaryRows({
    data: args.dyStatData,
    columnNames,
    summaryRow,
  });
  return { columnNames, summaryRow, balance, expenseSummaryRows };
}
