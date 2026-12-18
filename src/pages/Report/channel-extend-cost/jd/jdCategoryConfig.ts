/**
 * 京东「费用分类统计」映射配置
 *
 * 弹窗（jd/index.tsx）与批量导出（batchStatBuilder.ts）共用，保证两边完全同口径。
 *
 * 金额默认取「京东账单收支计算列表」总计行；
 * source === 'jd2' 的行改取「京东钱包支出分类统计」对应分类。
 */

export interface JdCategoryMapping {
  major: string;
  category: string;
  desc: string;
  /** jd2 = 金额取「京东钱包支出分类统计」对应分类；不传 = 取「账单收支计算列表」总计行 */
  source?: 'jd2';
  /** 金额 = 账单收支总计行这些业务描述列之和（desc 仅作展示名，如佣金 = 佣金 + 价保返佣） */
  sumDescs?: string[];
}

/**
 * 单店口径（shopId 绑定）：
 * 这些店铺的「运营服务费」改取「京东钱包支出分类统计」的运营服务费。
 *
 * 杭州-京东-佩蒂京喜店（shopId = 64）：账单收支计算列表里没有「运营服务费」这一列，
 * 金额只出现在京东钱包支出分类统计里，因此单独绑定。
 * 后续新增店铺，把 shopId 加到这里即可。
 */
export const JD_OPERATION_FEE_FROM_JD2_SHOP_IDS: number[] = [64];

/** 该店铺的「运营服务费」是否改取京东钱包支出分类统计 */
export function isJdOperationFeeFromJd2(shopId?: number | null): boolean {
  return typeof shopId === 'number' && JD_OPERATION_FEE_FROM_JD2_SHOP_IDS.includes(shopId);
}

/** 取某一映射行的实际数据来源（把单店口径算进去） */
export function jdCategorySourceOf(
  m: JdCategoryMapping,
  shopId?: number | null,
): 'jd2' | undefined {
  if (m.desc === '运营服务费' && isJdOperationFeeFromJd2(shopId)) return 'jd2';
  return m.source;
}

// 费用分类统计：取「京东账单收支计算列表」总计行每列的合计，
// 按 分类/管报名称/业务描述 归类展示（样式参考拼多多费用统计弹窗）
export const JD1_CATEGORY_MAPPING: JdCategoryMapping[] = [
  { major: '推广费用', category: '京东联盟', desc: '京东联盟', source: 'jd2' },
  { major: '平台费用', category: '交易服务费', desc: '交易服务费' },
  { major: '平台费用', category: '白条', desc: '代收白条网络推广技术服务费' },
  { major: '平台费用', category: '佣金', desc: '佣金', sumDescs: ['佣金', '价保返佣'] },
  { major: '平台费用', category: '直营服务费', desc: '直营服务费' },
  { major: '平台费用', category: '运营服务费', desc: '运营服务费' },
  { major: '平台费用', category: '中转履约服务费', desc: '中转履约服务费' },
  { major: '其他', category: '其他', desc: '货款' },
  { major: '平台费用', category: '运费险', desc: '运费保险服务费' },
  { major: '平台费用', category: '京豆', desc: '随单送的京豆' },
  { major: '其他', category: '其他', desc: '平台券价保补贴' },
  { major: '其他', category: '其他', desc: '平台券价保补贴佣金' },
  { major: '其他', category: '其他', desc: '代收配送费' },
  { major: '其他', category: '其他', desc: '综合违约金' },
];

/** 已合并进「佣金」行的业务描述：不单独展示，也不再作为兜底列追加到末尾 */
export const MERGED_INTO_COMMISSION_DESCS = ['价保返佣'];

/** 即使当月无对应业务描述列也必须展示的行（金额显示 '-'） */
export const FORCED_SHOW_DESCS = ['交易服务费', '直营服务费', '运营服务费'];

/**
 * 按「第一层分类 → 第二层管报名称」排序后的映射（相同层的行排在一起，合并才连续），
 * 组间顺序按清单首次出现先后（稳定排序，组内保持原相对顺序）。
 * 注意：这里只排顺序，数据来源仍以 jdCategorySourceOf(m, shopId) 为准。
 */
export const SORTED_JD1_CATEGORY_MAPPING = (() => {
  const majorOrder: Record<string, number> = {};
  const categoryOrder: Record<string, number> = {};
  JD1_CATEGORY_MAPPING.forEach((m) => {
    if (majorOrder[m.major] === undefined) {
      majorOrder[m.major] = Object.keys(majorOrder).length;
    }
    const catKey = `${m.major}-${m.category}`;
    if (categoryOrder[catKey] === undefined) {
      categoryOrder[catKey] = Object.keys(categoryOrder).length;
    }
  });
  return JD1_CATEGORY_MAPPING.map((m, originIndex) => ({ ...m, originIndex })).sort(
    (a, b) =>
      majorOrder[a.major] - majorOrder[b.major] ||
      categoryOrder[`${a.major}-${a.category}`] - categoryOrder[`${b.major}-${b.category}`] ||
      a.originIndex - b.originIndex,
  );
})();

const JD_MAJOR_ORDER: Record<string, number> = {};
const JD_CATEGORY_ORDER: Record<string, number> = {};
SORTED_JD1_CATEGORY_MAPPING.forEach((m) => {
  if (JD_MAJOR_ORDER[m.major] === undefined) {
    JD_MAJOR_ORDER[m.major] = Object.keys(JD_MAJOR_ORDER).length;
  }
  const catKey = `${m.major}-${m.category}`;
  if (JD_CATEGORY_ORDER[catKey] === undefined) {
    JD_CATEGORY_ORDER[catKey] = Object.keys(JD_CATEGORY_ORDER).length;
  }
});

/**
 * 按 分类 → 管报名称 重排「费用分类统计」行（稳定排序）。
 *
 * 自定义映射可能把兜底业务描述归到固定的 分类/管报名称（如 商品保险服务费 →
 * 平台费用/运费险），必须让同组行连续，否则基于 rowSpan 的合并单元格会把后续行
 * 的前两列隐藏，导致业务描述错位显示到「分类」列。
 * 未在固定映射中的新分类/管报名称排在固定项之后，并保持首次出现顺序。
 */
export function sortJdCategoryRows<T extends { major: string; category: string }>(
  rows: T[],
): T[] {
  const unknownMajorOrder: Record<string, number> = {};
  const unknownCategoryOrder: Record<string, number> = {};
  let nextMajor = Object.keys(JD_MAJOR_ORDER).length;
  let nextCategory = Object.keys(JD_CATEGORY_ORDER).length;

  const majorRank = (major: string) => {
    if (JD_MAJOR_ORDER[major] !== undefined) return JD_MAJOR_ORDER[major];
    if (unknownMajorOrder[major] === undefined) unknownMajorOrder[major] = nextMajor++;
    return unknownMajorOrder[major];
  };
  const categoryRank = (major: string, category: string) => {
    const catKey = `${major}-${category}`;
    if (JD_CATEGORY_ORDER[catKey] !== undefined) return JD_CATEGORY_ORDER[catKey];
    if (unknownCategoryOrder[catKey] === undefined) {
      unknownCategoryOrder[catKey] = nextCategory++;
    }
    return unknownCategoryOrder[catKey];
  };

  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        majorRank(a.row.major) - majorRank(b.row.major) ||
        categoryRank(a.row.major, a.row.category) -
          categoryRank(b.row.major, b.row.category) ||
        a.index - b.index,
    )
    .map((it) => it.row);
}
