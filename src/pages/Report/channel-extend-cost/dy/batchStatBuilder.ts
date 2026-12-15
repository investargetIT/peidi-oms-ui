import type { FinanceDyCostStatVo } from '@/services/channelExtendCostApi';
import { dyBizDescOf, dyColumnMetaOf, dyOutgoOf } from './dyFeeMapping';

/**
 * 抖音 - 批量导出统计计算
 *
 * 从 DyExtendCostBase「费用统计」弹窗里的 useMemo 计算逻辑抽成纯函数，
 * 弹窗渲染和「批量导出 Excel」共用同一份口径，保证两边展示完全一致。
 */

/** 每个分类的「纯收支」元信息 */
export interface DyCategoryMeta {
  /**
   * pure = 除「收入金额（入账）/ 支出金额（出账）」外，其余明细列
   * （含 订单净收入 及各费用列）均为 0，即后端未给出任何费用拆分
   */
  pure: boolean;
  /**
   * orderNetIncome = 该分类在「订单净收入」列展示 / 汇总的有效值：
   *   小额打款 → 首层 value；
   *   纯收支分类 → 收入金额（入账）＝首层 value 为正的部分；
   *   其余（含 提现 / 评价有礼活动资金回退）→ details 里「订单净收入」原值
   */
  orderNetIncome: number;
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
  /** 每个分类的纯收支元信息 */
  categoryMeta: Map<string, DyCategoryMeta>;
  /** 各明细列纵向合计（含最右侧「收入金额」「支出金额」两列合计） */
  summaryRow: Record<string, number>;
  /** 抖音余额对账（顶部汇总表） */
  balance: DyBalanceSummary;
  /** 汇总费用表行（弹窗「汇总费用」表，与 dyExpenseSummaryRows 完全同口径） */
  expenseSummaryRows: DyExpenseRow[];
}

/** 该分类 details 里某明细项的值（缺失 / 非数字按 0 处理） */
function detailValue(cat: FinanceDyCostStatVo, name: string): number {
  const d = (cat.details || []).find((x) => x.name === name);
  return d && typeof d.value === 'number' ? d.value : 0;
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
 * 每个分类的「纯收支」元信息（业务描述（分类别）除 小额打款 / 提现 / 评价有礼活动资金回退 外判断）
 */
export function getDyCategoryMeta(
  data: FinanceDyCostStatVo[],
  columnNames: string[],
): Map<string, DyCategoryMeta> {
  const map = new Map<string, DyCategoryMeta>();
  data.forEach((cat) => {
    const name = cat.name || '';
    if (name === '小额打款') {
      map.set(name, {
        pure: false,
        orderNetIncome: typeof cat.value === 'number' ? cat.value : 0,
      });
      return;
    }
    // 提现 / 评价有礼活动资金回退：按「其余分类」处理，
    // 订单净收入取 details 里「订单净收入」原值（不按纯收支规则用「收入金额（入账）」替代）
    if (name === '提现' || name === '评价有礼活动资金回退') {
      map.set(name, { pure: false, orderNetIncome: detailValue(cat, '订单净收入') });
      return;
    }
    const pure = columnNames.every((col) => Math.abs(detailValue(cat, col)) < 1e-9);
    const incomeAmount = typeof cat.value === 'number' && cat.value > 0 ? cat.value : 0;
    map.set(name, {
      pure,
      orderNetIncome: pure ? incomeAmount : detailValue(cat, '订单净收入'),
    });
  });
  return map;
}

/**
 * 抖音费用统计各明细列纵向合计（每列 = 所有分类该列金额之和），
 * 作为表格的合计行展示，便于核对「汇总各费用项」。
 * 右端两列合计：收入金额 = 各分类首层 value 正数之和；支出金额 = 各分类 value 负数之和。
 */
export function getDySummaryRow(
  data: FinanceDyCostStatVo[],
  categoryMeta: Map<string, DyCategoryMeta>,
): Record<string, number> {
  const acc: Record<string, number> = {};
  let incomeSum = 0;
  let expenseSum = 0;
  data.forEach((cat) => {
    (cat.details || []).forEach((d) => {
      // 「动账金额」「收入金额」「支出金额」明细项与最右侧固定列重复，不计入列合计
      if (d.name === '动账金额' || d.name === '收入金额' || d.name === '支出金额') return;
      if (d.name && typeof d.value === 'number') {
        // 订单净收入特殊口径：
        //   小额打款 → 取首层 value；
        //   纯收支分类 → 收入金额（入账）＝首层 value 为正的部分；
        //   其余 → details 原值
        let dv = d.value;
        if (d.name === '订单净收入' && cat.name === '小额打款') {
          dv = typeof cat.value === 'number' ? cat.value : 0;
        } else if (d.name === '订单净收入' && cat.name && categoryMeta.get(cat.name)?.pure) {
          dv = typeof cat.value === 'number' && cat.value > 0 ? cat.value : 0;
        }
        acc[d.name] = (acc[d.name] || 0) + dv;
      }
    });
    const v = typeof cat.value === 'number' ? cat.value : 0;
    if (v > 0) incomeSum += v;
    // 支出金额（出账）：取动账金额为负的部分
    expenseSum += dyOutgoOf(v);
  });
  acc['收入金额'] = incomeSum;
  acc['支出金额'] = expenseSum;
  return acc;
}

/**
 * 汇总费用表（与弹窗 dyExpenseSummaryRows 完全同口径，只取 平台费用 / 推广费用 两类）：
 *   1) 首层分类行（业务描述（分类别）映射后属于 平台费用 / 推广费用）：
 *      金额 = 该分类首层 value（净额）＝ 支出金额（出账，为负）＋ 收入金额（入账，为正），
 *      即「支出金额（出账）」为负的部分与「收入金额（入账）」为正的部分一并纳入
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
  // 1) 首层分类行：行的数据取首层 value 净额（支出为负 + 收入为正，即含「收入金额（入账）」）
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
  // 2) 费用列行：列的数据取当列总计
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
  // 组间排序：平台费用 → 推广费用（sort 为稳定排序，组内顺序不变）
  const categoryOrder: Record<string, number> = { 平台费用: 0, 推广费用: 1 };
  return rows.sort((a, b) => (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9));
}

/**
 * 抖音余额对账（最上面的汇总表）：
 *   本期收款 = 订单净收入合计（小额打款取首层 value、纯收支分类取收入金额（入账）、其余取 details 原值）
 *   本期费用 = 平台服务费 + 佣金 + 服务商佣金 + 招商服务费 + 站外推广费（五列合计，保留负号）
 *              + 除 小额打款 / 提现 / 评价有礼活动资金回退 外各「纯收支」分类的支出金额（出账）
 *              + 分类为 平台费用 / 推广费用 的各行 的收入金额（入账，首层 value 为正的部分，冲减）
 *              + 兼容：上门取件-支付快递费 / 退换货运费险 / 充值基础保证金 / 消费者赔付
 *                若未命中「纯收支」（罕见），仍单独把支出金额（出账）计入本期费用
 *   提现 = 「提现」分类行的支出金额（出账，首层 value 为负的部分）；结息 = 默认 0
 *   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
 *   校验     = 计算余额 - 期末余额
 */
export function getDyBalanceSummary(args: {
  data: FinanceDyCostStatVo[];
  categoryMeta: Map<string, DyCategoryMeta>;
  summaryRow: Record<string, number>;
  beginningBalance: number | null;
  endingBalance: number | null;
  yearMonth: string;
  shopName: string;
}): DyBalanceSummary {
  const { data, categoryMeta, summaryRow } = args;
  const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);

  // 本期收款 = 订单净收入合计
  let incomeTotal = 0;
  data.forEach((cat) => {
    if (cat.name === '小额打款') {
      if (typeof cat.value === 'number') {
        incomeTotal += cat.value;
      }
      return;
    }
    if (cat.name && categoryMeta.get(cat.name)?.pure) {
      incomeTotal += typeof cat.value === 'number' && cat.value > 0 ? cat.value : 0;
      return;
    }
    const net = (cat.details || []).find((d) => d.name === '订单净收入');
    if (net && typeof net.value === 'number') {
      incomeTotal += net.value;
    }
  });

  // 本期费用
  const asNegative = (n: number | undefined) => {
    if (typeof n !== 'number') return 0;
    return n < 0 ? n : -n;
  };
  const outgoOf = (cat: FinanceDyCostStatVo | undefined) => (cat ? dyOutgoOf(cat.value) : 0);
  let expenseTotal = 0;
  ['平台服务费', '佣金', '服务商佣金', '招商服务费', '站外推广费'].forEach((key) => {
    expenseTotal += asNegative(summaryRow[key]);
  });
  data.forEach((cat) => {
    if (!cat.name || cat.name === '小额打款' || cat.name === '提现') return;
    if (categoryMeta.get(cat.name)?.pure) {
      expenseTotal += outgoOf(cat);
    }
  });
  ['上门取件-支付快递费', '退换货运费险', '充值基础保证金', '消费者赔付'].forEach(
    (categoryName) => {
      const cat = data.find((c) => c.name === categoryName);
      const meta = cat ? categoryMeta.get(categoryName) : undefined;
      if (cat && !(meta && meta.pure)) {
        expenseTotal += outgoOf(cat);
      }
    },
  );
  // 分类为 平台费用 / 推广费用 的各行：其收入金额（入账，首层 value 为正的部分）计入本期费用（冲减）；
  // 纯收支行（如权益保险）的收入已在「本期收款」计入，这里跳过，避免重复计算
  data.forEach((cat) => {
    const name = cat.name || '';
    if (!name) return;
    const category = dyBizDescOf(name).category;
    if (category !== '平台费用' && category !== '推广费用') return;
    if (categoryMeta.get(name)?.pure) return;
    const v = typeof cat.value === 'number' ? cat.value : 0;
    if (v > 0) expenseTotal += v;
  });

  const lastMonthBalance = safeNum(args.beginningBalance);
  const endBalance = safeNum(args.endingBalance);
  const currentCollection = incomeTotal;
  const currentExpense = expenseTotal;
  // 提现 = 「提现」分类首层 value 为负的部分（保留负号），非负则计 0
  const withdrawCat = data.find((c) => c.name === '提现');
  const withdrawValue = typeof withdrawCat?.value === 'number' ? withdrawCat.value : 0;
  const withdraw = withdrawCat ? (withdrawValue < 0 ? withdrawValue : 0) : 0;
  const interest = 0; // 结息固定 0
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
}): DyBatchStatResult {
  const columnNames = getDyDetailColumnNames(args.dyStatData);
  const categoryMeta = getDyCategoryMeta(args.dyStatData, columnNames);
  const summaryRow = getDySummaryRow(args.dyStatData, categoryMeta);
  const balance = getDyBalanceSummary({
    data: args.dyStatData,
    categoryMeta,
    summaryRow,
    beginningBalance: args.beginningBalance,
    endingBalance: args.endingBalance,
    yearMonth: args.yearMonth,
    shopName: args.shopName,
  });
  const expenseSummaryRows = getDyExpenseSummaryRows({
    data: args.dyStatData,
    columnNames,
    summaryRow,
  });
  return { columnNames, categoryMeta, summaryRow, balance, expenseSummaryRows };
}
