import React, { useMemo, useState } from 'react';
import { Tooltip, Collapse, Modal, Table, message } from 'antd';
import dayjs from 'dayjs';
import ChannelExtendCostApi, {
  type FinanceJdCostStatVo,
  type FinanceJd1CalculateStatVo,
  type FinanceJd2ExpenseStatVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import ChannelExtendCostBase from '../shared/ChannelExtendCostBase';
import { fetchBillBalances } from '../shared/billBalanceFetcher';
import PromotionFeeBlock from '../shared/PromotionFeeBlock';
import { usePromotionFee } from '../shared/usePromotionFee';
import {
  LogicInfoSplitLayout,
  ModalTitleWithLogic,
  LogicBreakdown,
  formatSignedValue,
  LogicMappingTable,
} from '../shared/LogicInfoModal';
import PromotionFeeLogicNote from '../shared/PromotionFeeLogicNote';
import JdBatchExportButton from './BatchExportButton';

/**
 * 京东 - 渠道推广费用
 *
 * 列表复用 Base，调 /oms/finance/channel-extend-cost/group/page；
 * 「费用统计」按钮通过 onCustomStatClick 拦截，改为调
 *   GET /oms/finance/channel-extend-cost/jd-cost-stat
 * 请求参数：{ shopId, startDate, endDate }（start/end 取选中月份的月初/月末）
 * 响应：{ jd2ExpenseStat: 钱包支出分类, jd1CalculateStat: 账单收支计算 }
 */

// 费用分类统计：取「京东账单收支计算列表」总计行每列的合计，
// 按 分类/管报名称/业务描述 归类展示（样式参考拼多多费用统计弹窗）
// source: 'jd2' 表示该行金额不从账单收支取，改从「京东钱包支出分类统计」对应分类取
// sumDescs: 金额 = 账单收支总计行这些业务描述列之和（desc 仅作展示名，如佣金 = 佣金 + 价保返佣）
const JD1_CATEGORY_MAPPING: {
  major: string;
  category: string;
  desc: string;
  source?: 'jd2';
  sumDescs?: string[];
}[] = [
  { major: '推广费', category: '京东联盟', desc: '京东联盟', source: 'jd2' },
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

// 已合并进「佣金」行的业务描述：不单独展示，也不再作为兜底列追加到末尾
const MERGED_INTO_COMMISSION_DESCS = ['价保返佣'];

// 即使当月无对应业务描述列也必须展示的行（金额显示 '-'）
const FORCED_SHOW_DESCS = ['交易服务费', '直营服务费', '运营服务费'];

// 按「第一层分类 → 第二层管报名称」排序后的映射（相同层的行排在一起，合并才连续），
// 组间顺序按清单首次出现先后（稳定排序，组内保持原相对顺序）。
// 表格数据行与「计算逻辑说明」里的清单共用这一份排序结果，保证两边展示顺序一致。
const SORTED_JD1_CATEGORY_MAPPING = (() => {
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

const JdExtendCostPanel: React.FC = () => {
  // 跟踪 Base 搜索栏当前选中的年月，供「批量导出」按钮展示当前月份
  const [exportYearMonth, setExportYearMonth] = useState<string>(
    dayjs().subtract(1, 'month').format('YYYY-MM'),
  );
  // 京东费用统计弹窗状态
  const [modalVisible, setModalVisible] = useState(false);
  const [logicVisible, setLogicVisible] = useState(false);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentYearMonth, setCurrentYearMonth] = useState<string>('');
  const [modalLoading, setModalLoading] = useState(false);
  const [jd2Data, setJd2Data] = useState<FinanceJd2ExpenseStatVo[]>([]);
  const [jd1Data, setJd1Data] = useState<FinanceJd1CalculateStatVo[]>([]);
  // 新增：上月末日明细（6/30 之类的结转凭证）
  const [lastMonthJd1CalculateStat, setLastMonthJd1CalculateStat] = useState<
    FinanceJd1CalculateStatVo[]
  >([]);
  // 各渠道月账单余额：上月余额 = 期初（beginningBalance），期末余额 = endingBalance
  const [billBeginningBalance, setBillBeginningBalance] = useState<number | null>(null);
  const [billEndingBalance, setBillEndingBalance] = useState<number | null>(null);
  // 各平台推广费（GET /cost-category-stat 中 infoName 不为 null 的行）
  const { promotionGroups, promotionLoading, loadPromotionFee, resetPromotionFee } =
    usePromotionFee();

  // 按 yyyy-MM 算出当月 startDate / endDate
  const getMonthRange = (yearMonth: string) => {
    const m = dayjs(`${yearMonth}-01`);
    return {
      startDate: m.startOf('month').format('YYYY-MM-DD'),
      endDate: m.endOf('month').format('YYYY-MM-DD'),
    };
  };

  const fetchJdStat = async (shopId: number, yearMonth: string) => {
    setModalLoading(true);
    const { startDate, endDate } = getMonthRange(yearMonth);
    try {
      const res = await ChannelExtendCostApi.getJdCostStat({
        shopId,
        startDate,
        endDate,
      });
      if (res.code === 200) {
        const data: FinanceJdCostStatVo = res.data || ({} as FinanceJdCostStatVo);
        setJd2Data(data.jd2ExpenseStat || []);
        setJd1Data(data.jd1CalculateStat || []);
        setLastMonthJd1CalculateStat(data.lastMonthJd1CalculateStat || []);

        // 余额对账改取「各渠道月账单」：期初 = 上月余额，期末 = 本月期末余额
        const balances = await fetchBillBalances({ yearMonth, channel: '京东', shopId });
        setBillBeginningBalance(balances.beginningBalance);
        setBillEndingBalance(balances.endingBalance);

        // 推广费：/cost-category-stat 的 infoName 行（失败不影响主表）
        void loadPromotionFee({ shopId, yearMonth, channel: '京东' });
      } else if (res.code === 500) {
        message.error(typeof res.data === 'string' ? res.data : res.msg || '查询失败');
      } else {
        message.error(res.msg || '查询失败');
      }
    } catch (error) {
      console.error('查询京东费用统计失败:', error);
      message.error('查询京东费用统计失败');
    } finally {
      setModalLoading(false);
    }
  };

  // 拦截 Base 的「费用统计」按钮：调京东自己的 getJdCostStat
  const handleCustomStatClick = (params: {
    wdtName: string | undefined;
    yearMonth: string | undefined;
    shopId: number | undefined;
    channel: string | undefined;
  }): boolean => {
    if (params.shopId === undefined || params.shopId === null) {
      message.error('该店铺没有 ID，无法查询');
      return true;
    }
    if (!params.yearMonth) {
      message.error('缺少月份信息');
      return true;
    }
    setCurrentShopName(displayShopName(params.wdtName) || '');
    setCurrentYearMonth(params.yearMonth);
    setJd1Data([]);
    setJd2Data([]);
    setLastMonthJd1CalculateStat([]);
    setBillBeginningBalance(null);
    setBillEndingBalance(null);
    resetPromotionFee();
    setModalVisible(true);
    fetchJdStat(params.shopId, params.yearMonth);
    return true; // 已处理，Base 不再弹默认统计弹窗
  };

  const handleCloseModal = () => {
    setModalVisible(false);
    setLogicVisible(false);
    setJd1Data([]);
    setJd2Data([]);
    setLastMonthJd1CalculateStat([]);
    setBillBeginningBalance(null);
    setBillEndingBalance(null);
  };

  // 金额统一渲染：右对齐、12px 字号、保留 2 位小数
  const renderAmount = (value: number) => (
    <span style={{ fontSize: 12 }}>
      {value !== undefined && value !== null ? value.toFixed(2) : '-'}
    </span>
  );

  // 京东余额对账汇总金额渲染：参考拼多多「费用统计」最上面那张表，12px 加粗
  const renderAmountBold = (value: number) => (
    <span style={{ fontSize: 12, fontWeight: 'bold' }}>
      {value !== undefined && value !== null ? value.toFixed(2) : '-'}
    </span>
  );

  // 京东钱包支出分类统计 - 透视成「一行 N 列」
  // 后端返回：[{ remarkCategory, totalExpense }, ...]
  // 在前端 pivot 成：[{ [cat1]: 值, [cat2]: 值, ... }]（只有一行）
  // 每个 remarkCategory 当成表头，单行展示对应的支出金额
  const { pivotedJd2Data, jd2CategoryList, jd2ScrollX } = useMemo(() => {
    const row: Record<string, any> = {};
    const catOrder: string[] = [];
    const catSeen = new Set<string>();

    jd2Data.forEach((item) => {
      const cat = item.remarkCategory;
      if (cat) {
        // 同一分类可能多条，按金额累加
        const prev = typeof row[cat] === 'number' ? row[cat] : 0;
        row[cat] = prev + (item.totalExpense ?? 0);
        if (!catSeen.has(cat)) {
          catSeen.add(cat);
          catOrder.push(cat);
        }
      }
    });

    // 横向滚动宽度 = 列数 × 130
    const scrollX = 130 * catOrder.length;

    return {
      pivotedJd2Data: catOrder.length > 0 ? [row] : [],
      jd2CategoryList: catOrder,
      jd2ScrollX: scrollX,
    };
  }, [jd2Data]);

  // 京东钱包支出分类统计列：每个 remarkCategory 一列
  const jd2Columns = useMemo(
    () =>
      jd2CategoryList.map((cat) => ({
        title: cat,
        dataIndex: cat,
        key: cat,
        width: 130,
        align: 'left' as const,
        render: renderAmount,
      })),
    [jd2CategoryList],
  );

  // 京东账单收支计算列表 - 动态列
  // 后端返回：jd1CalculateStat（当月每日明细）+ lastMonthJd1CalculateStat（上月末日单日明细）
  // 合并后按 billDate 倒序（最新在前；6/30 自然落到最后一行），再 pivot：
  //   [{ billDate, [业务描述1]: 值, [业务描述2]: 值, ..., total: 总计 }, ...]
  // 每一行 = 一个账单日期；列 = 数据里出现过的 businessDesc
  const { pivotedJd1Data, jd1BusinessDescList, jd1ScrollX } = useMemo(() => {
    // 合并当月 + 上月末日（保持原顺序：先当月后上月，便于业务列按"先出现"顺序排）
    const combined: FinanceJd1CalculateStatVo[] = [...jd1Data, ...lastMonthJd1CalculateStat];
    // 按 billDate 倒序：日期字符串用 localeCompare 即可（YYYY-MM-DD 字典序 == 时间序）
    combined.sort((a, b) => (b.billDate || '').localeCompare(a.billDate || ''));

    const rowMap = new Map<string, Record<string, any>>();
    // 用数组保序 + Set 去重，保证列的出现顺序与数据中首次出现顺序一致
    const descOrder: string[] = [];
    const descSeen = new Set<string>();

    combined.forEach((item) => {
      const date = item.billDate || '';
      if (!rowMap.has(date)) {
        rowMap.set(date, { billDate: date });
      }
      const row = rowMap.get(date)!;
      const desc = item.businessDesc;
      if (desc) {
        // 同一 (billDate, businessDesc) 可能出现多次，按金额累加
        const prev = typeof row[desc] === 'number' ? row[desc] : 0;
        row[desc] = prev + (item.calculate ?? 0);
        if (!descSeen.has(desc)) {
          descSeen.add(desc);
          descOrder.push(desc);
        }
      }
    });

    // 计算每行总计 = 该行所有业务描述列的金额之和
    // 显式标注数组元素类型，避免 spread 丢失 Record<string, any> 索引签名
    const pivoted: (Record<string, any> & { total: number })[] = Array.from(rowMap.values()).map(
      (row) => {
        const sum = descOrder.reduce(
          (acc, desc) => acc + (typeof row[desc] === 'number' ? row[desc] : 0),
          0,
        );
        return { ...row, total: sum };
      },
    );

    // 横向滚动宽度 = 账单日期(110) + 业务列数 × 130 + 总计(130)
    const scrollX = 240 + 130 * descOrder.length;

    return {
      pivotedJd1Data: pivoted,
      jd1BusinessDescList: descOrder,
      jd1ScrollX: scrollX,
    };
  }, [jd1Data, lastMonthJd1CalculateStat]);

  // 京东账单收支计算列表列：账单日期 + 动态业务列 + 总计
  const jd1Columns = useMemo(
    () => [
      {
        title: '账单日期',
        dataIndex: 'billDate',
        key: 'billDate',
        width: 110,
        fixed: 'left' as const,
        align: 'left' as const,
        render: (text: string) => <span style={{ fontSize: 12 }}>{text || '-'}</span>,
      },
      ...jd1BusinessDescList.map((desc) => ({
        title: desc,
        dataIndex: desc,
        key: desc,
        width: 130,
        align: 'left' as const,
        render: renderAmount,
      })),
      {
        // 总计列：固定右侧、加粗高亮
        title: '总计',
        dataIndex: 'total',
        key: 'total',
        width: 130,
        align: 'left' as const,
        fixed: 'right' as const,
        render: (value: number) => (
          <span style={{ fontSize: 12, fontWeight: 'bold' }}>
            {value !== undefined && value !== null ? value.toFixed(2) : '-'}
          </span>
        ),
      },
    ],
    [jd1BusinessDescList],
  );

  // 当月最后一天（如 2026-07-31）：用于排除总计行
  // 6/30 不会和 7/31 冲突，所以 lastMonthJd1CalculateStat 那行仍会进总计行
  const lastDayOfCurrentMonth = useMemo(
    () =>
      currentYearMonth ? dayjs(`${currentYearMonth}-01`).endOf('month').format('YYYY-MM-DD') : '',
    [currentYearMonth],
  );

  // "总计行"：每列 = 所有数据（pivotedJd1Data）的列总和，不受分页影响
  // 排除当月最后一天（如 7/31），但保留上月末日（6/30）
  const jd1SummaryRow = useMemo(() => {
    const filtered = lastDayOfCurrentMonth
      ? pivotedJd1Data.filter((r) => r.billDate !== lastDayOfCurrentMonth)
      : pivotedJd1Data;
    const sums: Record<string, number> = {};
    jd1BusinessDescList.forEach((desc) => {
      sums[desc] = filtered.reduce(
        (acc, row) => acc + (typeof row[desc] === 'number' ? row[desc] : 0),
        0,
      );
    });
    // 总计列的总和 = 过滤后所有行"总计"列的累加
    sums.total = filtered.reduce(
      (acc, row) => acc + (typeof row.total === 'number' ? row.total : 0),
      0,
    );
    return sums;
  }, [pivotedJd1Data, jd1BusinessDescList, lastDayOfCurrentMonth]);

  // 京东余额对账
  // 本月入账 = 京东账单收支计算列表(总计行的总计)
  //         - 京东钱包支出分类统计的几个扣减项之和
  // 扣减项：提现、京东联盟、违约金、其他、价保、直赔代扣、售后、先行赔付、挽单补偿险、逆向价保险
  // TODO: 这 10 项写死，等后端补"哪些分类需要扣"配置后改用配置
  const DEDUCT_CATEGORIES = [
    '提现',
    '京东联盟',
    '违约金',
    '其他',
    '价保',
    '直赔代扣',
    '售后',
    '先行赔付',
    '挽单补偿险',
    '逆向价保险',
    '运营服务费',
  ];

  // 收款 = A − 直赔代扣 − 违约金 − 价保 − 售后 − 先行赔付 − 挽单补偿险
  // A = 京东账单收支计算列表(总计行)里 7 个业务描述的合计
  // 扣减项里 "直赔代扣/违约金/价保/售后/先行赔付/挽单补偿险" 来自京东钱包支出分类统计
  // 注："中转履约服务费" 原作为收款加项，现改为计入「本期费用」（见 EXPENSE_JD1_CATEGORIES）
  // 注："价保扣款" 当前后端 jd1CalculateStat 还没返回，写在这等后续补上后自动生效
  const COLLECTION_A_CATEGORIES = [
    '代收配送费',
    '货款',
    '价保扣款',
    '平台券价保补贴',
    '平台券价保补贴佣金',
    '售后卖家赔付费',
    '综合违约金',
  ];
  const COLLECTION_DEDUCT_CATEGORIES = [
    '直赔代扣',
    '违约金',
    '价保',
    '售后',
    '先行赔付',
    '挽单补偿险',
  ];

  // 本期费用 = (代收白条网络推广技术服务费 + 交易服务费 + 随单送的京豆
  //           + 运费保险服务费 + 价保返佣 + 佣金 + 直营服务费
  //           + 商品保险服务费 + 智能礼金新客推广费 + 中转履约服务费) − 京东联盟 − 运营服务费
  // 前 10 项是 jd1（账单收支）"总计行"对应列的纵向合计，
  // "京东联盟"/"运营服务费"末尾没有"总计的"前缀，按现有约定取 jd2 钱包支出分类里的单值
  const EXPENSE_JD1_CATEGORIES = [
    '代收白条网络推广技术服务费',
    '交易服务费',
    '随单送的京豆',
    '运费保险服务费',
    '价保返佣',
    '佣金',
    '直营服务费',
    '商品保险服务费',
    '智能礼金新客推广费',
    '中转履约服务费',
  ];
  const EXPENSE_JD2_CATEGORIES = ['京东联盟', '运营服务费'];

  // 业务描述列动态宽度：按最长的业务描述字数估算（fontSize 12px + 左右 padding 8×2 + 余量）
  const jd1DescColumnWidth = useMemo(() => {
    const maxLen = Math.max(
      ...SORTED_JD1_CATEGORY_MAPPING.map((m) => m.desc.length),
      '业务描述'.length,
    );
    return maxLen * 12 + 40;
  }, []);

  // 费用分类统计数据行 + 分类合并(rowSpan)元信息（映射排序见模块级 SORTED_JD1_CATEGORY_MAPPING）
  const jd1CategoryTable = useMemo(() => {
    // 1) 先按固定映射拼出所有候选行（含金额）；source/sumDescs 逻辑同前
    const candidateRows = SORTED_JD1_CATEGORY_MAPPING.map((m, index) => {
      const catKey = `${m.major}-${m.category}`;
      // 列在账单收支数据里不存在时 amount 为 undefined（展示 '-'）；
      // source === 'jd2' 的行（推广费-京东联盟）金额改从「京东钱包支出分类统计」对应分类取；
      // sumDescs 的行金额 = 这些业务描述列之和（佣金 = 总计的佣金 + 总计的价保返佣）
      let amount: number | undefined;
      if (m.source === 'jd2') {
        const jd2Row = pivotedJd2Data[0];
        amount = jd2Row && typeof jd2Row[m.desc] === 'number' ? jd2Row[m.desc] : undefined;
      } else if (Array.isArray(m.sumDescs) && m.sumDescs.length > 0) {
        const present = m.sumDescs.filter((d) => jd1BusinessDescList.includes(d));
        amount =
          present.length > 0
            ? present.reduce((sum, d) => sum + (jd1SummaryRow[d] || 0), 0)
            : undefined;
      } else {
        amount = jd1BusinessDescList.includes(m.desc) ? jd1SummaryRow[m.desc] : undefined;
      }
      return { ...m, key: `${catKey}-${index}`, keyIndex: index, amount };
    });

    // 兜底：数据里出现但映射清单之外的业务描述 → 追加到末尾，归类为 空-空-业务描述
    // （已合并进其他行的 desc（如价保返佣）不再单独追加）
    const mappedDescs = new Set([
      ...JD1_CATEGORY_MAPPING.map((m) => m.desc),
      ...MERGED_INTO_COMMISSION_DESCS,
    ]);
    const unmappedDescs = jd1BusinessDescList.filter((desc) => !mappedDescs.has(desc));
    unmappedDescs.forEach((desc, i) => {
      const catKey = `${''}-${''}`;
      candidateRows.push({
        major: '',
        category: '',
        desc,
        originIndex: -1,
        key: `${catKey}-extra-${i}`,
        keyIndex: candidateRows.length,
        amount: jd1SummaryRow[desc],
      });
    });

    // 2) 过滤：业务描述没数据就不展示；交易服务费/直营服务费/运营服务费必须展示（没数据也展示 '-'）
    const filteredRows = candidateRows.filter(
      (r) => r.amount !== undefined || FORCED_SHOW_DESCS.includes(r.desc),
    );

    // 3) 按过滤后的最终顺序重算 rowSpan 合并元信息（keyIndex 对齐最终下标，渲染比对才成立）
    const majorCount: Record<string, number> = {};
    const categoryCount: Record<string, number> = {};
    const majorFirstIndex: Record<string, number> = {};
    const categoryFirstIndex: Record<string, number> = {};
    const rows = filteredRows.map((r, index) => {
      const majorKey = r.major;
      const catKey = `${r.major}-${r.category}`;
      if (majorFirstIndex[majorKey] === undefined) majorFirstIndex[majorKey] = index;
      if (categoryFirstIndex[catKey] === undefined) categoryFirstIndex[catKey] = index;
      majorCount[majorKey] = (majorCount[majorKey] || 0) + 1;
      categoryCount[catKey] = (categoryCount[catKey] || 0) + 1;
      return { ...r, keyIndex: index };
    });

    return { rows, majorCount, categoryCount, majorFirstIndex, categoryFirstIndex };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd1SummaryRow, jd1BusinessDescList, pivotedJd2Data]);

  const jdBalanceSummary = useMemo(() => {
    // 取 jd2 透视后那 1 行（pivotedJd2Data[0]），从中拿 5 个扣减项的金额
    const jd2Row = pivotedJd2Data[0] || {};
    const deductSum = DEDUCT_CATEGORIES.reduce(
      (sum, cat) => sum + (typeof jd2Row[cat] === 'number' ? jd2Row[cat] : 0),
      0,
    );
    // 本月入账 = jd1 总计行的总计 - 扣减项之和
    const currentMonthIn = (jd1SummaryRow.total || 0) - deductSum;

    // 收款 = A − 直赔代扣 − 违约金 − 价保 − 售后 − 先行赔付
    // A 来自 jd1 总计行各列；扣减项来自 jd2 钱包支出分类
    const collectionA = COLLECTION_A_CATEGORIES.reduce(
      (sum, desc) => sum + (typeof jd1SummaryRow[desc] === 'number' ? jd1SummaryRow[desc] : 0),
      0,
    );
    const collectionDeduct = COLLECTION_DEDUCT_CATEGORIES.reduce(
      (sum, cat) => sum + (typeof jd2Row[cat] === 'number' ? jd2Row[cat] : 0),
      0,
    );
    // "中转履约服务费" 已从收款中移出，改计入本期费用（见 EXPENSE_JD1_CATEGORIES）
    const collection = collectionA - collectionDeduct;

    // 本期费用 = jd1 总计行各费用列（EXPENSE_JD1_CATEGORIES）之和 − jd2 京东联盟/运营服务费
    const expenseJd1Sum = EXPENSE_JD1_CATEGORIES.reduce(
      (sum, desc) => sum + (typeof jd1SummaryRow[desc] === 'number' ? jd1SummaryRow[desc] : 0),
      0,
    );
    const expenseJd2Value = EXPENSE_JD2_CATEGORIES.reduce(
      (sum, cat) => sum + (typeof jd2Row[cat] === 'number' ? jd2Row[cat] : 0),
      0,
    );
    const currentPeriodExpense = expenseJd1Sum - expenseJd2Value;

    // 逐项拆解（说明面板展示用，不影响计算）
    const collectionBaseItems = COLLECTION_A_CATEGORIES.filter(
      (desc) => typeof jd1SummaryRow[desc] === 'number' && jd1SummaryRow[desc] !== 0,
    ).map((desc) => ({ label: `${desc}（总计行）`, value: jd1SummaryRow[desc] as number }));
    const collectionDeductItems = COLLECTION_DEDUCT_CATEGORIES.filter(
      (cat) => typeof jd2Row[cat] === 'number' && jd2Row[cat] !== 0,
    ).map((cat) => ({ label: `${cat}（钱包支出，扣减）`, value: -(jd2Row[cat] as number) }));
    const expenseJd1Items = EXPENSE_JD1_CATEGORIES.filter(
      (desc) => typeof jd1SummaryRow[desc] === 'number' && jd1SummaryRow[desc] !== 0,
    ).map((desc) => ({ label: `${desc}（总计行）`, value: jd1SummaryRow[desc] as number }));
    const expenseJd2Items = EXPENSE_JD2_CATEGORIES.filter(
      (cat) => typeof jd2Row[cat] === 'number' && jd2Row[cat] !== 0,
    ).map((cat) => ({ label: `${cat}（钱包支出，扣减）`, value: -(jd2Row[cat] as number) }));

    // 上月余额 = 各渠道月账单的期初余额（beginningBalance）
    // 期末余额 = 各渠道月账单的期末余额（endingBalance）
    // 取不到即为 null（表格显示 -），不再用「上月余额 + 本月入账」推算
    const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
    const lastMonthBalanceValue = billBeginningBalance;
    const endingBalanceValue = billEndingBalance;
    const withdrawValue = typeof jd2Row['提现'] === 'number' ? jd2Row['提现'] : 0;

    // 校验 = 期末余额 − （上月余额 + 本期费用 + 收款 − 提现）
    // 提现取自 jd2 钱包支出分类统计里的「提现」分类金额
    // 样式与拼多多一致：|值| < 0.001 显示绿色 0.00，否则红色实际值，12px 加粗
    const checkSum =
      safeNum(endingBalanceValue) -
      (safeNum(lastMonthBalanceValue) + currentPeriodExpense + collection - safeNum(withdrawValue));

    return [
      {
        billMonth: currentYearMonth,
        platform: '京东',
        accountName: currentShopName,
        endBalance: endingBalanceValue,
        lastMonthBalance: lastMonthBalanceValue,
        collection,
        currentPeriodExpense,
        withdraw: withdrawValue,
        checkSum,
        currentMonthIn,
        collectionBaseItems,
        collectionDeductItems,
        expenseJd1Items,
        expenseJd2Items,
      },
    ];
  }, [
    pivotedJd2Data,
    jd1SummaryRow,
    billBeginningBalance,
    billEndingBalance,
    currentYearMonth,
    currentShopName,
  ]);

  // 校验列渲染：参考拼多多，|值| < 0.001 绿色 0.00，否则红色实际值
  const renderCheckSum = (value: number) => {
    const num = value || 0;
    const isBalanced = Math.abs(num) < 0.001;
    const display = isBalanced ? '0.00' : num.toFixed(2);
    return (
      <span
        style={{
          fontSize: 12,
          fontWeight: 'bold',
          color: isBalanced ? 'green' : 'red',
        }}
      >
        {display}
      </span>
    );
  };

  // 京东余额对账汇总列：列顺序与拼多多「费用统计」最上面那张表一致
  // 账单月份 / 平台 / 账户名称 / 期末余额（元）/ 上月余额 / 收款 / 本期费用 / 提现 / 校验 / 本月入账
  const jdBalanceColumns = useMemo(
    () => [
      {
        title: '账单月份',
        dataIndex: 'billMonth',
        key: 'billMonth',
        width: 80,
        render: (text: string) => <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>,
      },
      {
        title: '平台',
        dataIndex: 'platform',
        key: 'platform',
        width: 60,
        render: (text: string) => <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>,
      },
      {
        title: '账户名称',
        dataIndex: 'accountName',
        key: 'accountName',
        width: 200,
        render: (text: string) => (
          <Tooltip title={text}>
            <span
              style={{
                display: 'inline-block',
                maxWidth: 184,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                verticalAlign: 'bottom',
                fontSize: 12,
                fontWeight: 'bold',
              }}
            >
              {text}
            </span>
          </Tooltip>
        ),
      },
      {
        title: '期末余额（元）',
        dataIndex: 'endBalance',
        key: 'endBalance',
        width: 110,
        render: renderAmountBold,
      },
      {
        title: '上月余额',
        dataIndex: 'lastMonthBalance',
        key: 'lastMonthBalance',
        width: 110,
        render: renderAmountBold,
      },
      {
        title: '收款',
        dataIndex: 'collection',
        key: 'collection',
        width: 110,
        render: renderAmountBold,
      },
      {
        title: '本期费用',
        dataIndex: 'currentPeriodExpense',
        key: 'currentPeriodExpense',
        width: 110,
        render: renderAmountBold,
      },
      {
        title: '提现',
        dataIndex: 'withdraw',
        key: 'withdraw',
        width: 110,
        render: renderAmountBold,
      },
      {
        title: '校验',
        dataIndex: 'checkSum',
        key: 'checkSum',
        width: 110,
        align: 'left' as const,
        render: renderCheckSum,
      },
      {
        title: '本月入账',
        dataIndex: 'currentMonthIn',
        key: 'currentMonthIn',
        width: 110,
        render: renderAmountBold,
      },
    ],
    [],
  );

  return (
    <>
      <ChannelExtendCostBase
        channel="京东"
        onCustomStatClick={handleCustomStatClick}
        onYearMonthChange={setExportYearMonth}
        extraActions={<JdBatchExportButton yearMonth={exportYearMonth} />}
      />

      <Modal
        rootClassName="stat-stat-modal"
        title={
          <ModalTitleWithLogic
            title={
              currentShopName
                ? `${currentShopName} ${currentYearMonth} 京东费用统计`
                : '京东费用统计'
            }
            logicOpen={logicVisible}
            onOpenLogic={() => setLogicVisible((prev) => !prev)}
          />
        }
        open={modalVisible}
        onCancel={handleCloseModal}
        footer={null}
        width={logicVisible ? 1820 : 1500}
        destroyOnClose
        maskClosable={false}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <style>{`
          .jd1-table-small tr td {
            padding: 4px 8px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            height: 28px !important;
            white-space: nowrap !important;
          }
          /* 表头：字号小一档、长列名自动换行、左对齐，确保所有列名完整可见 */
          .jd1-table-small tr th.ant-table-cell {
            padding: 6px 4px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            white-space: normal !important;
            word-break: break-all !important;
            text-align: left !important;
            font-weight: 500 !important;
            background: #fafafa !important;
            vertical-align: middle !important;
          }
          /* 覆盖 antd v5 内层 div 的 nowrap + ellipsis，让长列名能完整换行展示 */
          .jd1-table-small tr th .ant-table-column-title {
            white-space: normal !important;
            word-break: break-all !important;
            text-overflow: clip !important;
            overflow: visible !important;
            display: block !important;
          }
          /* 不参与总计行计算的数据行（如本月最后一天）：背景灰色标识 */
          .jd1-table-small tr.jd1-excluded-row > td {
            background: #f5f5f5 !important;
          }
          .jd1-table-small tr.jd1-excluded-row:hover > td {
            background: #ebebeb !important;
          }
          /* 费用分类统计（bordered）：统一边框颜色，合并单元格区域边框深浅一致 */
          .jd-category-table .ant-table-cell {
            border-color: #f0f0f0 !important;
          }
        `}</style>

        <LogicInfoSplitLayout
          logicOpen={logicVisible}
          onClose={() => setLogicVisible(false)}
          summary={
            <LogicBreakdown
              title="本店本月逐项拆解（数据来自下方两张表）"
              groups={[
                {
                  title: '一、收款：收款基数（账单收支计算列表「总计行」各列）',
                  items: jdBalanceSummary[0]?.collectionBaseItems || [],
                  subtotal: (jdBalanceSummary[0]?.collectionBaseItems || []).reduce(
                    (s, it) => s + it.value,
                    0,
                  ),
                  subtotalLabel: '收款基数',
                },
                {
                  title: '二、收款：扣减项（京东钱包支出分类统计，已取负）',
                  items: jdBalanceSummary[0]?.collectionDeductItems || [],
                  subtotal: (jdBalanceSummary[0]?.collectionDeductItems || []).reduce(
                    (s, it) => s + it.value,
                    0,
                  ),
                  subtotalLabel: '扣减合计',
                  formula: (
                    <>
                      {(jdBalanceSummary[0]?.collectionBaseItems || [])
                        .reduce((s, it) => s + it.value, 0)
                        .toFixed(2)}
                      （收款基数） +{' '}
                      {(jdBalanceSummary[0]?.collectionDeductItems || [])
                        .reduce((s, it) => s + it.value, 0)
                        .toFixed(2)}
                      （扣减） ={' '}
                      <strong>{formatSignedValue(jdBalanceSummary[0]?.collection ?? 0)}</strong>
                      （收款）
                    </>
                  ),
                },
                {
                  title: '三、本期费用：费用基数（总计行各列）',
                  items: jdBalanceSummary[0]?.expenseJd1Items || [],
                  subtotal: (jdBalanceSummary[0]?.expenseJd1Items || []).reduce(
                    (s, it) => s + it.value,
                    0,
                  ),
                  subtotalLabel: '费用基数',
                },
                {
                  title: '四、本期费用：钱包扣减（京东联盟 / 运营服务费，已取负）',
                  items: jdBalanceSummary[0]?.expenseJd2Items || [],
                  subtotal: (jdBalanceSummary[0]?.expenseJd2Items || []).reduce(
                    (s, it) => s + it.value,
                    0,
                  ),
                  subtotalLabel: '扣减合计',
                  formula: (
                    <>
                      {(jdBalanceSummary[0]?.expenseJd1Items || [])
                        .reduce((s, it) => s + it.value, 0)
                        .toFixed(2)}
                      （费用基数） +{' '}
                      {(jdBalanceSummary[0]?.expenseJd2Items || [])
                        .reduce((s, it) => s + it.value, 0)
                        .toFixed(2)}
                      （扣减） ={' '}
                      <strong>
                        {formatSignedValue(jdBalanceSummary[0]?.currentPeriodExpense ?? 0)}
                      </strong>
                      （本期费用）
                    </>
                  ),
                },
                {
                  title: '五、提现',
                  items: [
                    {
                      label: '提现（京东钱包支出分类统计）',
                      value: jdBalanceSummary[0]?.withdraw,
                    },
                  ],
                },
              ]}
              result={[
                { label: '上月余额', value: jdBalanceSummary[0]?.lastMonthBalance },
                { label: '收款', value: jdBalanceSummary[0]?.collection },
                {
                  label: '本期费用',
                  value: jdBalanceSummary[0]?.currentPeriodExpense,
                },
                { label: '提现', value: jdBalanceSummary[0]?.withdraw },
                {
                  label: '校验 = 期末 −（上月 + 本期费用 + 收款 − 提现）',
                  value: jdBalanceSummary[0]?.checkSum,
                  check: true,
                },
                { label: '期末余额', value: jdBalanceSummary[0]?.endBalance },
                {
                  label: '本月入账（只展示，不参与校验）',
                  value: jdBalanceSummary[0]?.currentMonthIn,
                },
              ]}
              totalFormula={
                <>
                  {formatSignedValue(jdBalanceSummary[0]?.endBalance ?? 0)}（期末） −（
                  {formatSignedValue(jdBalanceSummary[0]?.lastMonthBalance ?? 0)}（上月） +{' '}
                  {formatSignedValue(jdBalanceSummary[0]?.currentPeriodExpense ?? 0)}
                  （本期费用） + {formatSignedValue(jdBalanceSummary[0]?.collection ?? 0)}（收款） −
                  {formatSignedValue(jdBalanceSummary[0]?.withdraw ?? 0)}（提现））={' '}
                  {formatSignedValue(jdBalanceSummary[0]?.checkSum ?? 0)}（校验）
                </>
              }
            />
          }
          note={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>
                <strong>页面核对顺序</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>① 顶部「京东余额对账」：记下 上月余额、期末余额。</div>
                  <div>
                    ②
                    展开「京东账单收支计算列表」，看最底部「总计行」；再对照「京东钱包支出分类统计」。
                  </div>
                  <div>③ 按第 1、2 点算 收款 / 本期费用 / 提现，再代入第 4 点公式。</div>
                </div>
              </li>
              <li>
                <strong>一、收款怎么取（看两个表）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    · 收款基数 = 总计行的 代收配送费 + 货款 + 价保扣款 + 平台券价保补贴 +
                    平台券价保补贴佣金 + 售后卖家赔付费 + 综合违约金。
                  </div>
                  <div>
                    · 扣减项 = 钱包支出分类统计里的 直赔代扣 + 违约金 + 价保 + 售后 + 先行赔付 +
                    挽单补偿险。
                  </div>
                  <div>· 收款 = 收款基数 − 扣减项。</div>
                  <div>· 页面上没有出现的列，按 0 算。</div>
                </div>
              </li>
              <li>
                <strong>二、本期费用怎么取（看两个表）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    · 费用基数 = 总计行的 代收白条网络推广技术服务费 + 交易服务费 + 随单送的京豆 +
                    运费保险服务费 + 价保返佣 + 佣金 + 直营服务费 + 商品保险服务费 +
                    智能礼金新客推广费 + 中转履约服务费。
                  </div>
                  <div>· 再减钱包支出里的 京东联盟、运营服务费。</div>
                  <div>· 本期费用 = 费用基数 − 京东联盟 − 运营服务费。</div>
                  <div>· 页面金额本身带正负号，直接按上面的加 / 减符号代入，不要取绝对值。</div>
                  <div style={{ color: '#cf1322' }}>
                    注意：下方「费用分类统计」表含「其他」类（货款等），不要整表加总当本期费用。
                  </div>
                </div>
              </li>
              <li>
                <strong>三、提现 / 本月入账</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>· 提现 = 「京东钱包支出分类统计」里的「提现」金额。</div>
                  <div>
                    · 本月入账 = 总计行「总计」− 钱包支出的
                    提现、京东联盟、违约金、其他、价保、直赔代扣、售后、先行赔付、挽单补偿险、逆向价保险、运营服务费；只展示，不参与校验。
                  </div>
                </div>
              </li>
              <li>
                <strong>四、核对公式</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    <strong>校验 = 期末余额 −（上月余额 + 本期费用 + 收款 − 提现）</strong>。
                  </div>
                  <div>
                    余额缺失时表格显示「-」，校验按 0 代入；|校验| &lt; 0.001 显示绿色 0.00。
                  </div>
                  <div>总计行已排除本月最后一天（该行灰色）；上月末日结转凭证正常参与合计。</div>
                </div>
              </li>
              <PromotionFeeLogicNote
                promotionName="京准通"
                extra="推广费块单独看，不参与上方余额对账。"
              />
              <li>
                <strong>附：费用分类统计映射（只影响下方明细表展示，不影响校验）</strong>
                <LogicMappingTable
                  title="分类 / 管报名称 / 业务描述映射表"
                  columns={['分类', '管报名称', '业务描述', '数据来源']}
                  rows={JD1_CATEGORY_MAPPING.map((m) => [
                    m.major || '（未映射）',
                    m.category || '（未映射）',
                    m.desc,
                    m.source === 'jd2' ? '京东钱包支出分类统计' : '账单收支计算列表总计行',
                  ])}
                />
              </li>
            </ul>
          }
        >
          {/* 京东余额对账（汇总表，置于最上方，列顺序与样式参考拼多多「费用统计」最上面那张表） */}
          <div className="stat-section-title">京东余额对账</div>
          <Table
            columns={jdBalanceColumns}
            dataSource={jdBalanceSummary}
            rowKey={() => 'jd-balance'}
            loading={modalLoading}
            size="small"
            className="jd1-table-small"
            pagination={false}
            scroll={{ x: 1100 }}
            style={{ marginBottom: 16 }}
          />

          {/* 各平台推广费（infoName 不为 null 的行；无数据时整块不渲染） */}
          <PromotionFeeBlock
            groups={promotionGroups}
            yearMonth={currentYearMonth}
            platform="京东"
            className="jd1-table-small"
            loading={promotionLoading}
          />

          {/* 京东钱包支出分类统计 */}
          <div className="stat-section-title">
            京东钱包支出分类统计
            {jd2CategoryList.length > 0 && (
              <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
                （{jd2CategoryList.length} 个分类）
              </span>
            )}
          </div>
          <Table
            columns={jd2Columns}
            dataSource={pivotedJd2Data}
            rowKey={() => 'jd2-summary'}
            loading={modalLoading}
            size="small"
            className="jd1-table-small"
            pagination={false}
            scroll={{ x: jd2ScrollX }}
            style={{ marginBottom: 24 }}
          />

          {/* 费用分类统计：取账单收支计算列表「总计行」每列合计，按 分类/管报名称 归类（样式参考拼多多费用统计） */}
          <div className="stat-section-title">
            费用分类统计
            <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
              （金额 = 京东账单收支计算列表「总计行」各业务列的合计；推广费-京东联盟
              取自京东钱包支出分类统计）
            </span>
          </div>
          <Table
            columns={[
              {
                title: '分类',
                dataIndex: 'major',
                key: 'major',
                width: 90,
                render: (_: unknown, record: any) => {
                  const isFirst =
                    jd1CategoryTable.majorFirstIndex[record.major] === record.keyIndex;
                  return {
                    children: (
                      <span style={{ fontSize: 12, fontWeight: 'bold' }}>{record.major}</span>
                    ),
                    props: { rowSpan: isFirst ? jd1CategoryTable.majorCount[record.major] : 0 },
                  };
                },
              },
              {
                title: '管报名称',
                dataIndex: 'category',
                key: 'category',
                width: 100,
                render: (_: unknown, record: any) => {
                  const catKey = `${record.major}-${record.category}`;
                  const isFirst = jd1CategoryTable.categoryFirstIndex[catKey] === record.keyIndex;
                  return {
                    children: (
                      <span style={{ fontSize: 12, fontWeight: 'bold' }}>{record.category}</span>
                    ),
                    props: { rowSpan: isFirst ? jd1CategoryTable.categoryCount[catKey] : 0 },
                  };
                },
              },
              {
                title: '业务描述',
                dataIndex: 'desc',
                key: 'desc',
                // 动态宽度：按最长的业务描述字数估算（fontSize 12 + 左右 padding 8×2 + 余量）
                width: jd1DescColumnWidth,
                render: (text: string) => <span style={{ fontSize: 12 }}>{text}</span>,
              },
              {
                title: '金额',
                dataIndex: 'amount',
                key: 'amount',
                // 不设宽度：占满表格剩余宽度
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                    {typeof value === 'number' ? value.toFixed(2) : '-'}
                  </span>
                ),
              },
            ]}
            dataSource={jd1CategoryTable.rows}
            rowKey="key"
            loading={modalLoading}
            size="small"
            className="jd1-table-small jd-category-table"
            bordered
            pagination={false}
            style={{ marginBottom: 24 }}
          />

          {/* 京东账单收支计算列表：默认收起，点击展开查看明细 */}
          <Collapse defaultActiveKey={[]}>
            <Collapse.Panel
              key="jd1"
              header={
                <span style={{ fontSize: 14, fontWeight: 500 }}>
                  京东账单收支计算列表
                  {(jd1Data.length > 0 || lastMonthJd1CalculateStat.length > 0) && (
                    <span
                      style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}
                    >
                      （{pivotedJd1Data.length} 个日期 /{' '}
                      {jd1Data.length + lastMonthJd1CalculateStat.length} 条）
                    </span>
                  )}
                </span>
              }
            >
              <Table
                columns={jd1Columns}
                dataSource={pivotedJd1Data}
                rowKey="billDate"
                loading={modalLoading}
                size="small"
                className="jd1-table-small"
                scroll={{ x: jd1ScrollX }}
                pagination={false}
                // 第一行 = 本月最后一天（如 2026-07-31），已从总计行排除，背景标灰
                rowClassName={(record) =>
                  record.billDate === lastDayOfCurrentMonth ? 'jd1-excluded-row' : ''
                }
                summary={
                  pivotedJd1Data.length > 0
                    ? () => (
                        <Table.Summary.Row
                          style={{ background: '#fafafa' }}
                          className="jd1-summary-row"
                        >
                          {/* 账单日期列：总计标签 */}
                          <Table.Summary.Cell index={0} align="left">
                            <span style={{ fontSize: 12, fontWeight: 'bold' }}>总计</span>
                          </Table.Summary.Cell>
                          {/* 业务描述列：每列总和 */}
                          {jd1BusinessDescList.map((desc, idx) => (
                            <Table.Summary.Cell key={desc} index={idx + 1} align="left">
                              <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                                {jd1SummaryRow[desc].toFixed(2)}
                              </span>
                            </Table.Summary.Cell>
                          ))}
                          {/* 总计列：所有行总计的总和 */}
                          <Table.Summary.Cell index={jd1BusinessDescList.length + 1} align="left">
                            <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                              {jd1SummaryRow.total.toFixed(2)}
                            </span>
                          </Table.Summary.Cell>
                        </Table.Summary.Row>
                      )
                    : undefined
                }
              />
            </Collapse.Panel>
          </Collapse>
        </LogicInfoSplitLayout>
      </Modal>
    </>
  );
};

export default JdExtendCostPanel;
