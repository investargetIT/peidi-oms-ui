import { resolveCustomFeeClassification } from '../common/customFeeMapping';
import type { FinanceXhsCostStatItemVo } from '@/services/channelExtendCostApi';

/**
 * 小红书 - 批量导出统计计算
 *
 * 从 XhsExtendCostBase「费用统计」弹窗里的 useMemo 计算逻辑抽成纯函数，
 * 弹窗渲染和「批量导出 Excel」共用同一份口径，保证两边展示完全一致。
 */

/** 小红书费用统计项的分类归属：固定两种——「平台费用」「其他」
 *  规则：计佣基数 / 提现 → 其他；其余（赔付薯券 / 买手佣金 / 运费宝 / 平台佣金等）→ 平台费用 */
export const XHS_CATEGORY_ORDER = ['平台费用', '其他'];
export const getXhsCategory = (name: string | undefined) =>
  name === '计佣基数' || name === '提现' ? '其他' : '平台费用';

export interface XhsBalanceSummary {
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

export interface XhsDetailRow {
  /** 分类（平台费用 / 其他，合并单元格用） */
  category: string;
  /** 管报名称（计佣基数 → 其他（净收入）） */
  name: string;
  /** 原始业务描述（接口 name，用于自定义映射回填/税率匹配） */
  businessDesc?: string;
  income: number;
  expense: number;
}

export interface XhsBatchStatResult {
  /** 小红书余额对账（顶部汇总表），income/expense/total 供合计行使用 */
  summary: XhsBalanceSummary & { income: number; expense: number; total: number };
  /** 明细表行（按分类排序：平台费用 / 其他） */
  rows: XhsDetailRow[];
  /** 分类合并单元格用：分类 -> 行数 / 首行下标 */
  catCount: Record<string, number>;
  catFirstIndex: Record<string, number>;
}

/**
 * 组装小红书批量导出所需的全部统计结果。
 *
 * 余额对账口径：
 *   本期收款 = 收入列之和（type 为「收入」的各项之和，value 为正）
 *   本期费用 = 支出列之和（type 为「支出」的各项之和，保留负号）
 *   提现     = 「提现」项原值（保留正负号），不并入本期收款 / 本期费用
 *   结息     = 默认 0
 *   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
 *   校验     = 计算余额 - 期末余额
 */
export function buildXhsStat(args: {
  xhsStatData: FinanceXhsCostStatItemVo[];
  beginningBalance: number | null;
  endingBalance: number | null;
  yearMonth: string;
  shopName: string;
}): XhsBatchStatResult {
  const { xhsStatData, beginningBalance, endingBalance, yearMonth, shopName } = args;

  // —— 汇总 ——
  let incomeAll = 0; // 明细表收入列之和（含提现，供合计行使用）
  let expenseAll = 0; // 明细表支出列之和（含提现，保留负号）
  let withdraw = 0; // 提现：取「提现」项原值（保留正负号）
  xhsStatData.forEach((it) => {
    const v = typeof it.value === 'number' ? it.value : 0;
    if (it.name === '提现') {
      withdraw = v;
    }
    if (it.type === '收入') {
      incomeAll += v;
    } else {
      expenseAll += v;
    }
  });
  // 余额对账的本期收款 / 本期费用不含提现（提现单独一列），避免重复计算
  const withdrawInIncome = xhsStatData.find((it) => it.name === '提现' && it.type === '收入');
  const withdrawInExpense = xhsStatData.find((it) => it.name === '提现' && it.type !== '收入');
  const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
  const lastMonthBalance = safeNum(beginningBalance);
  const endBalance = safeNum(endingBalance);
  const currentCollection = incomeAll - (withdrawInIncome ? withdraw : 0);
  const currentExpense = expenseAll - (withdrawInExpense ? withdraw : 0);
  const interest = 0; // 结息固定 0
  const calculatedBalance =
    lastMonthBalance + currentCollection + currentExpense + withdraw + interest;
  const checkDiff = calculatedBalance - endBalance;

  const summary = {
    billMonth: yearMonth,
    accountName: shopName,
    platform: '小红书',
    endBalance,
    lastMonthBalance,
    currentCollection,
    currentExpense,
    withdraw,
    interest,
    calculatedBalance,
    checkDiff,
    // 明细表合计行使用的收入 / 支出 / 总金额（含提现，与明细行一致）
    income: incomeAll,
    expense: expenseAll,
    total: incomeAll + expenseAll,
  };

  // —— 明细行：把接口返回项映射为「分类 / 管报名称 / 收入 / 支出」 ——
  const byCat: Record<string, XhsDetailRow[]> = {};
  xhsStatData.forEach((it) => {
    const rawCat = getXhsCategory(it.name);
    const v = typeof it.value === 'number' ? it.value : 0;
    // 展示名：计佣基数 →「其他（净收入）」，其余沿用接口返回 name
    const rawName = it.name === '计佣基数' ? '其他（净收入）' : it.name || '-';
    const custom = resolveCustomFeeClassification('小红书', rawCat, rawName, it.name);
    const cat = custom ? custom.firstLevel : rawCat;
    const displayName = custom ? custom.secondLevel : rawName;
    const row: XhsDetailRow = {
      category: cat,
      name: displayName,
      businessDesc: it.name || '',
      income: it.type === '收入' ? v : 0,
      expense: it.type === '支出' ? v : 0,
    };
    (byCat[cat] = byCat[cat] || []).push(row);
  });
  const rows: XhsDetailRow[] = [];
  const orderedCats = [...XHS_CATEGORY_ORDER];
  Object.keys(byCat).forEach((cat) => {
    if (!orderedCats.includes(cat)) orderedCats.push(cat);
  });
  orderedCats.forEach((cat) => {
    (byCat[cat] || []).forEach((r) => rows.push(r));
  });
  // 分类列合并计数 / 首行下标
  const catCount: Record<string, number> = {};
  const catFirstIndex: Record<string, number> = {};
  rows.forEach((r, i) => {
    if (catCount[r.category] === undefined) {
      catCount[r.category] = 1;
      catFirstIndex[r.category] = i;
    } else {
      catCount[r.category] += 1;
    }
  });

  return { summary, rows, catCount, catFirstIndex };
}
