import type { FinanceCostCategoryStatVo } from '@/services/channelExtendCostApi';
import {
  summaryGroups,
  getFeeCategory,
  feeCategoryOrder,
  getFeeMajorCategory,
  feeMajorCategoryOrder,
  getPddFeeClassificationByDesc,
} from './businessCodes';
import { groupPromotionRows, splitStatData, type PromotionFeeGroup } from './promotionFee';
import { resolveCustomFeeClassification } from './customFeeMapping';
import {
  buildFormulaXCoord,
  evaluateFormulaCandidates,
  formulaCellValue,
  FORMULA_Y_CALCULATE,
  FORMULA_Y_TOTAL_INCOME,
  FORMULA_Y_TOTAL_EXPENSE,
  FORMULA_Y_INCOME_SUM,
  FORMULA_Y_EXPENSE_SUM,
  type FormulaCellCandidate,
  type FormulaCellRuleLike,
} from './formulaCells';

/**
 * 渠道推广费用 - 站内外推广费统计 通用计算工具
 *
 * 原逻辑内联在 ChannelExtendCostBase.tsx 的「费用统计」弹窗里，
 * 这里抽成纯函数后，弹窗渲染和「批量导出 Excel」共用同一份计算结果，
 * 保证两边展示完全一致。
 */

export interface SummaryRow {
  /** 账单月份，格式 yyyy-MM */
  billMonth: string;
  /** 渠道（拼多多/天猫/抖音/京东） */
  platform: string;
  /** 店铺名称（已走 displayShopName） */
  accountName: string;
  /** 本月期末余额（来自各渠道月账单 endingBalance） */
  endBalance: number;
  /** 上月期末余额 = 本月期初余额 */
  lastMonthBalance: number;
  /** 本期收款：业务编码 ∈ summaryGroups[0] 的 calculate 之和 */
  currentCollection: number;
  /** 本期费用：业务编码 ∈ summaryGroups[1] 的 calculate 之和 */
  currentExpense: number;
  /** 提现：业务编码 ∈ summaryGroups[2] 的 calculate 之和 */
  withdraw: number;
  /** 结息：当前固定为 0 */
  interest: number;
  /** 计算余额 = lastMonthBalance + currentCollection + currentExpense + withdraw + interest */
  calculatedBalance: number;
  /** 校验 = calculatedBalance - endBalance，绝对值 < 0.001 视为平衡 */
  checkDiff: number;
  /** 逐项拆解（说明面板展示用，不影响计算）：收款 / 费用 / 提现各自按业务编码列出 */
  breakdown?: {
    collection: { label: string; value: number }[];
    expense: { label: string; value: number }[];
    withdraw: { label: string; value: number }[];
  };
}

export interface DetailRow {
  /** 一级分类（合并单元格用） */
  feeMajorCategory: string;
  /** 二级分类（合并单元格用） */
  feeCategory: string;
  /** 按二级分类聚合的 收入金额合计 */
  incomeSum: number;
  /** 按二级分类聚合的 支出金额合计 */
  expenseSum: number;
  /** 业务编码 */
  businessCode: string;
  /** 业务描述 */
  businessDesc: string;
  /** 收入金额 */
  totalIncome: number;
  /** 支出金额 */
  totalExpense: number;
  /** 计算结果（后端给的值，不在前端算） */
  calculate: number;
  /** 行底色类型（Excel / 弹窗行底色用） */
  rowColor: 'collection' | 'deduction' | 'withdraw' | null;
}

export interface DetailGroupMeta {
  /** 一级分类 -> 行数 */
  majorCount: Record<string, number>;
  /** 一级分类 -> 首次出现的行索引（用于 rowSpan） */
  majorFirstIndex: Record<string, number>;
  /** 二级分类 -> 行数 */
  categoryCount: Record<string, number>;
  /** 二级分类 -> 首次出现的行索引 */
  categoryFirstIndex: Record<string, number>;
}

export interface StatResult {
  summary: SummaryRow;
  detail: DetailRow[];
  detailGroupMeta: DetailGroupMeta;
  /** 各平台推广费（按 accountName 分组；无数据时为空数组） */
  promotionGroups: PromotionFeeGroup[];
}

export interface BuildStatResultArgs {
  /** getCostCategoryStat 原始返回 */
  statData: FinanceCostCategoryStatVo[];
  /** 上月期末余额（= 本月期初）。null 表示后端没拿到 */
  beginningBalance: number | null;
  /** 本月期末余额。null 表示后端没拿到 */
  endingBalance: number | null;
  yearMonth: string;
  channel: string;
  shopName: string;
  /**
   * 前端维护的汇总金额取数单元格（当前用于「本期费用」）：
   * xCoord = 一级分类/二级分类/业务描述，yCoord = 计算结果 / 收入金额 / 支出金额。
   * 命中的单元格金额会额外计入本期费用（已由默认扣款编码计入的格子不重复计）。
   */
  formulaCells?: FormulaCellRuleLike[];
  /** 数据库维护的本期收款取数规则；不传 / 空数组时回退历史默认逻辑 */
  collectionFormulaCells?: FormulaCellRuleLike[];
}

/**
 * 根据业务编码判断行底色
 */
function getRowColor(businessCode: string): DetailRow['rowColor'] {
  if (summaryGroups[0].codes.includes(businessCode)) return 'collection';
  if (summaryGroups[1].codes.includes(businessCode)) return 'deduction';
  if (summaryGroups[2].codes.includes(businessCode)) return 'withdraw';
  return null;
}

/**
 * 把后端 3 个接口的原始数据组装成「汇总 + 排序后明细」
 *
 * 排序规则（与原弹窗一致）：
 *   1. 一级分类按 feeMajorCategoryOrder 排序
 *   2. 二级分类按 feeCategoryOrder 排序
 *   3. 业务编码字典序
 */
export function buildStatResult(args: BuildStatResultArgs): StatResult {
  const { statData, beginningBalance, endingBalance, yearMonth, channel, shopName } = args;

  // 推广费行（infoName 不为 null）单独抽出来，不参与业务编码明细 / 汇总计算
  const { detailData, promotionRows } = splitStatData(statData);
  const promotionGroups = groupPromotionRows(promotionRows);

  // 分类解析：拼多多特殊业务描述优先；否则用原业务编码映射；分类/管报名称为「其他」或「空」时按业务描述匹配自定义映射
  const classificationOf = (it: FinanceCostCategoryStatVo) => {
    const special = getPddFeeClassificationByDesc(channel, it.businessDesc);
    if (special) return special;
    const rawCat = getFeeCategory(it.businessCode);
    const rawMajor = getFeeMajorCategory(rawCat);
    const custom = resolveCustomFeeClassification(channel, rawMajor, rawCat, it.businessDesc);
    if (custom) {
      return { feeMajorCategory: custom.firstLevel, feeCategory: custom.secondLevel };
    }
    return { feeMajorCategory: rawMajor, feeCategory: rawCat };
  };
  const orderOf = (list: string[], value: string, fallback: number) => {
    const idx = list.indexOf(value);
    return idx === -1 ? fallback : idx;
  };

  // === 1. 排序 ===
  const sorted = [...detailData].sort((a, b) => {
    const ca = classificationOf(a).feeCategory;
    const cb = classificationOf(b).feeCategory;
    const ma = orderOf(feeMajorCategoryOrder, classificationOf(a).feeMajorCategory, feeMajorCategoryOrder.length);
    const mb = orderOf(feeMajorCategoryOrder, classificationOf(b).feeMajorCategory, feeMajorCategoryOrder.length);
    if (ma !== mb) return ma - mb;
    const ia = orderOf(feeCategoryOrder, ca, feeCategoryOrder.length);
    const ib = orderOf(feeCategoryOrder, cb, feeCategoryOrder.length);
    if (ia !== ib) return ia - ib;
    return (a.businessCode || '').localeCompare(b.businessCode || '');
  });

  // === 2. 明细 + rowSpan 聚合 ===
  const majorCount: Record<string, number> = {};
  const majorFirstIndex: Record<string, number> = {};
  const categoryCount: Record<string, number> = {};
  const categoryFirstIndex: Record<string, number> = {};
  const categoryIncomeSum: Record<string, number> = {};
  const categoryExpenseSum: Record<string, number> = {};

  sorted.forEach((it, idx) => {
    const resolved = classificationOf(it);
    const cat = resolved.feeCategory;
    const major = resolved.feeMajorCategory;
    majorCount[major] = (majorCount[major] || 0) + 1;
    if (majorFirstIndex[major] === undefined) majorFirstIndex[major] = idx;
    categoryCount[cat] = (categoryCount[cat] || 0) + 1;
    if (categoryFirstIndex[cat] === undefined) categoryFirstIndex[cat] = idx;
    categoryIncomeSum[cat] = (categoryIncomeSum[cat] || 0) + (it.totalIncome || 0);
    categoryExpenseSum[cat] = (categoryExpenseSum[cat] || 0) + (it.totalExpense || 0);
  });

  const detail: DetailRow[] = sorted.map((it) => {
    const resolved = classificationOf(it);
    const cat = resolved.feeCategory;
    return {
      feeMajorCategory: resolved.feeMajorCategory,
      feeCategory: cat,
      incomeSum: categoryIncomeSum[cat] || 0,
      expenseSum: categoryExpenseSum[cat] || 0,
      businessCode: it.businessCode,
      businessDesc: it.businessDesc,
      totalIncome: it.totalIncome || 0,
      totalExpense: it.totalExpense || 0,
      calculate: it.calculate || 0,
      rowColor: getRowColor(it.businessCode),
    };
  });

  // === 3. 汇总 3 类（优先按数据库取数规则；未配置时回退历史默认逻辑） ===
  const pddYCoords = [
    FORMULA_Y_CALCULATE,
    FORMULA_Y_TOTAL_INCOME,
    FORMULA_Y_TOTAL_EXPENSE,
    FORMULA_Y_INCOME_SUM,
    FORMULA_Y_EXPENSE_SUM,
  ];
  const formulaCandidates: FormulaCellCandidate[] = detail.flatMap((row) =>
    pddYCoords.map((yCoord) => ({
      xCoord: buildFormulaXCoord(row),
      yCoord,
      value: formulaCellValue(row, yCoord),
      businessCode: row.businessCode,
      businessDesc: row.businessDesc,
      label:
        yCoord === FORMULA_Y_CALCULATE
          ? `${row.businessCode} ${row.businessDesc || ''}`.trim()
          : `${row.businessCode} ${row.businessDesc || ''}（${yCoord}）`.trim(),
    })),
  );

  const collectionDefaultItems = detailData
    .filter((it) => summaryGroups[0].codes.includes(it.businessCode))
    .map((it) => ({
      label: `${it.businessCode} ${it.businessDesc || ''}`.trim(),
      value: it.calculate || 0,
    }));
  const expenseDefaultItems = detailData
    .filter((it) => summaryGroups[1].codes.includes(it.businessCode))
    .map((it) => ({
      label: `${it.businessCode} ${it.businessDesc || ''}`.trim(),
      value: it.calculate || 0,
    }));
  const collectionEval = evaluateFormulaCandidates(
    args.collectionFormulaCells,
    formulaCandidates,
  );
  const collectDefaultCodes = summaryGroups[0].codes;
  const hasCollectionDefaultRule = (args.collectionFormulaCells || []).some(
    (r) => r.businessCode && collectDefaultCodes.includes(r.businessCode),
  );
  // 迁移过渡：若数据库只有历史自定义规则、尚未执行全量种子 SQL，则保留「默认规则 + 自定义」口径
  const useCollectionRules = collectionEval.matched && hasCollectionDefaultRule;

  const expenseDefaultCodes = summaryGroups[1].codes;
  const hasExpenseDefaultRule = (args.formulaCells || []).some(
    (r) => r.businessCode && expenseDefaultCodes.includes(r.businessCode),
  );
  const expenseEval = evaluateFormulaCandidates(args.formulaCells, formulaCandidates);
  let expenseCustomEval = { total: 0, items: [] as { label: string; value: number }[] };
  let useExpenseRules = expenseEval.matched;
  if (expenseEval.matched && !hasExpenseDefaultRule) {
    useExpenseRules = false;
    // 排除默认编码的「计算结果」单元格，避免与默认逻辑重复计入
    const customCandidates = formulaCandidates.filter(
      (c) =>
        !(expenseDefaultCodes.includes(c.businessCode || '') && c.yCoord === FORMULA_Y_CALCULATE),
    );
    const customEval = evaluateFormulaCandidates(args.formulaCells, customCandidates);
    expenseCustomEval = {
      total: customEval.total,
      items: customEval.items.map((it) => ({ label: it.label, value: it.value })),
    };
  }

  const collectionTotal = useCollectionRules
    ? collectionEval.total
    : collectionDefaultItems.reduce((s, it) => s + it.value, 0);
  const deductionTotal = useExpenseRules
    ? expenseEval.total
    : expenseDefaultItems.reduce((s, it) => s + it.value, 0) + expenseCustomEval.total;
  const collectionItems = useCollectionRules
    ? collectionEval.items.map((it) => ({ label: it.label, value: it.value }))
    : collectionDefaultItems;
  const expenseItems = useExpenseRules
    ? expenseEval.items.map((it) => ({ label: it.label, value: it.value }))
    : [...expenseDefaultItems, ...expenseCustomEval.items];
  const withdrawTotal = detailData
    .filter((it) => summaryGroups[2].codes.includes(it.businessCode))
    .reduce((s, it) => s + (it.calculate || 0), 0);

  const lastMonthBalance = beginningBalance || 0;
  const currentMonthEndBalance = endingBalance || 0;
  const interest = 0;
  const calculatedBalance =
    lastMonthBalance + collectionTotal + deductionTotal + withdrawTotal + interest;
  const checkDiff = calculatedBalance - currentMonthEndBalance;

  const summary: SummaryRow = {
    billMonth: yearMonth,
    platform: channel,
    accountName: shopName,
    endBalance: currentMonthEndBalance,
    lastMonthBalance,
    currentCollection: collectionTotal,
    currentExpense: deductionTotal,
    withdraw: withdrawTotal,
    interest,
    calculatedBalance,
    checkDiff,
    breakdown: {
      collection: collectionItems,
      expense: expenseItems,
      withdraw: detailData
        .filter((it) => summaryGroups[2].codes.includes(it.businessCode))
        .map((it) => ({
          label: `${it.businessCode} ${it.businessDesc || ''}`.trim(),
          value: it.calculate || 0,
        })),
    },
  };

  return {
    summary,
    detail,
    detailGroupMeta: {
      majorCount,
      majorFirstIndex,
      categoryCount,
      categoryFirstIndex,
    },
    promotionGroups,
  };
}

/**
 * 计算上一个年月，跨年自动处理（2026-01 -> 2025-12）
 */
export function getPrevYearMonth(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  let py = y;
  let pm = m - 1;
  if (pm === 0) {
    py = y - 1;
    pm = 12;
  }
  return `${py}-${String(pm).padStart(2, '0')}`;
}
