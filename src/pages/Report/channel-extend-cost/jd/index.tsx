import React, { useMemo, useState } from 'react';
import {
  resolveCustomFeeClassification,
  useCustomFeeMappingVersion,
} from '../common/customFeeMapping';
import { Tooltip, Collapse, Modal, Table, message } from 'antd';
import dayjs from 'dayjs';
import ChannelExtendCostApi, {
  type FinanceJdCostStatVo,
  type FinanceJd1CalculateStatVo,
  type FinanceJd2ExpenseStatVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import {
  evaluateFormulaCandidates,
  formulaRuleMatchesCell,
  loadChannelFormulaRules,
  type ChannelFormulaRules,
} from '../common/formulaCells';
import { useFormulaCellEditing } from '../common/useFormulaCellEditing';
import FormulaEditToolbar from '../shared/FormulaEditToolbar';
import ChannelExtendCostBase from '../shared/ChannelExtendCostBase';
import { fetchBillBalances } from '../shared/billBalanceFetcher';
import PromotionFeeBlock from '../shared/PromotionFeeBlock';
import {
  ContributionAmount,
  ContributionDetailPanel,
  CONTRIBUTION_CELL_CLASS,
  type ContributionKind,
} from '../shared/ContributionHighlight';
import { usePromotionFee } from '../shared/usePromotionFee';
import {
  LogicInfoSplitLayout,
  ModalTitleWithLogic,
  LogicBreakdown,
  LogicBalanceSource,
  LogicMappingTable,
} from '../shared/LogicInfoModal';
import PromotionFeeLogicNote from '../shared/PromotionFeeLogicNote';
import JdBatchExportButton from './BatchExportButton';
import { buildJdFormulaCandidates } from './batchStatBuilder';
import {
  JD1_CATEGORY_MAPPING,
  SORTED_JD1_CATEGORY_MAPPING,
  MERGED_INTO_COMMISSION_DESCS,
  FORCED_SHOW_DESCS,
  isJdOperationFeeFromJd2,
  jdCategorySourceOf,
  sortJdCategoryRows,
} from './jdCategoryConfig';

/**
 * 京东 - 渠道推广费用
 *
 * 列表复用 Base，调 /oms/finance/channel-extend-cost/group/page；
 * 「费用统计」按钮通过 onCustomStatClick 拦截，改为调
 *   GET /oms/finance/channel-extend-cost/jd-cost-stat
 * 请求参数：{ shopId, startDate, endDate }（start/end 取选中月份的月初/月末）
 * 响应：{ jd2ExpenseStat: 钱包支出分类, jd1CalculateStat: 账单收支计算 }
 */

// 京东余额对账扣减分类（钱包支出分类统计）
// TODO: 这些项目前写死，等后端补「哪些分类需要扣」配置后改用配置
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
const COLLECTION_DEDUCT_CATEGORIES = ['直赔代扣', '违约金', '价保', '售后', '先行赔付', '挽单补偿险'];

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

const JdExtendCostPanel: React.FC = () => {
  // 跟踪 Base 搜索栏当前选中的年月，供「批量导出」按钮展示当前月份
  const [exportYearMonth, setExportYearMonth] = useState<string>(
    dayjs().subtract(1, 'month').format('YYYY-MM'),
  );
  // 京东费用统计弹窗状态
  const [modalVisible, setModalVisible] = useState(false);
  const [logicVisible, setLogicVisible] = useState(false);
  // 当前点击高亮的汇总项（收款 / 本期费用）
  const [activeContribution, setActiveContribution] = useState<ContributionKind | null>(null);
  const toggleContribution = (kind: ContributionKind) =>
    setActiveContribution((prev) => (prev === kind ? null : kind));
  // 数据库维护的「收款 / 本期费用」取数规则
  const [formulaRules, setFormulaRules] = useState<ChannelFormulaRules>({});
  const formulaEditing = useFormulaCellEditing({
    channel: '京东',
    rules: formulaRules,
    onSaved: (kind, saved) =>
      setFormulaRules((prev) => ({ ...prev, [kind]: saved })),
  });
  const [jd1CollapseKey, setJd1CollapseKey] = useState<string[]>([]);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentShopId, setCurrentShopId] = useState<number | null>(null);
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
      const [res, rules] = await Promise.all([
        ChannelExtendCostApi.getJdCostStat({
          shopId,
          startDate,
          endDate,
        }),
        loadChannelFormulaRules('京东'),
      ]);
      if (res.code === 200) {
        const data: FinanceJdCostStatVo = res.data || ({} as FinanceJdCostStatVo);
        setJd2Data(data.jd2ExpenseStat || []);
        setJd1Data(data.jd1CalculateStat || []);
        setLastMonthJd1CalculateStat(data.lastMonthJd1CalculateStat || []);
        setFormulaRules(rules || {});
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
    setCurrentShopId(params.shopId);
    setCurrentYearMonth(params.yearMonth);
    setJd1Data([]);
    setJd2Data([]);
    setLastMonthJd1CalculateStat([]);
    setBillBeginningBalance(null);
    setBillEndingBalance(null);
    setActiveContribution(null);
    setFormulaRules({});
    formulaEditing.cancelEdit();
    setJd1CollapseKey([]);
    resetPromotionFee();
    setModalVisible(true);
    fetchJdStat(params.shopId, params.yearMonth);
    return true; // 已处理，Base 不再弹默认统计弹窗
  };

  const handleBeginJdEdit = (kind: 'currentCollection' | 'currentExpense') => {
    formulaEditing.beginEdit(kind);
    setJd1CollapseKey(['jd1']);
  };

  const handleCancelJdEdit = () => {
    formulaEditing.cancelEdit();
    setJd1CollapseKey([]);
  };

  const handleSaveJdEdit = async () => {
    await formulaEditing.save();
    setJd1CollapseKey([]);
  };

  const handleCloseModal = () => {
    setModalVisible(false);
    setLogicVisible(false);
    setActiveContribution(null);
    formulaEditing.cancelEdit();
    setJd1CollapseKey([]);
    setCurrentShopId(null);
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

  const jd2Row = pivotedJd2Data[0];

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

  // 业务描述列动态宽度：按最长的业务描述字数估算（fontSize 12px + 左右 padding 8×2 + 余量）
  const jd1DescColumnWidth = useMemo(() => {
    const maxLen = Math.max(
      ...SORTED_JD1_CATEGORY_MAPPING.map((m) => m.desc.length),
      '业务描述'.length,
    );
    return maxLen * 12 + 40;
  }, []);

  // 自定义映射变化时触发重算（避免新增/修改映射后仍然使用旧分类）
  const customMappingVersion = useCustomFeeMappingVersion();

  // 费用分类统计数据行 + 分类合并(rowSpan)元信息（映射排序见模块级 SORTED_JD1_CATEGORY_MAPPING）
  const jd1CategoryTable = useMemo(() => {
    // 1) 先按固定映射拼出所有候选行（含金额）；source/sumDescs 逻辑同前
    const candidateRows = SORTED_JD1_CATEGORY_MAPPING.map((m, index) => {
      const catKey = `${m.major}-${m.category}`;
      // 列在账单收支数据里不存在时 amount 为 undefined（展示 '-'）；
      // source === 'jd2' 的行（推广费-京东联盟）金额改从「京东钱包支出分类统计」对应分类取；
      // sumDescs 的行金额 = 这些业务描述列之和（佣金 = 总计的佣金 + 总计的价保返佣）
      let amount: number | undefined;
      if (jdCategorySourceOf(m, currentShopId) === 'jd2') {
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
      const custom = resolveCustomFeeClassification('京东', '', '', desc);
      const customMajor = custom ? custom.firstLevel : '';
      const customCategory = custom ? custom.secondLevel : '';
      const catKey = `${customMajor}-${customCategory}`;
      candidateRows.push({
        major: customMajor,
        category: customCategory,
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

    // 3) 按 分类/管报名称 重排，保证自定义映射归入固定分组后同组行连续（rowSpan 合并依赖连续）
    //    再按过滤后的最终顺序重算 rowSpan 合并元信息（keyIndex 对齐最终下标，渲染比对才成立）
    const sortedRows = sortJdCategoryRows(filteredRows);
    const majorCount: Record<string, number> = {};
    const categoryCount: Record<string, number> = {};
    const majorFirstIndex: Record<string, number> = {};
    const categoryFirstIndex: Record<string, number> = {};
    const rows = sortedRows.map((r, index) => {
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
  }, [jd1SummaryRow, jd1BusinessDescList, pivotedJd2Data, currentShopId, customMappingVersion]);

  const jd1SummaryCellOf = (desc: string) => ({
    xCoord: '账单收支计算列表/总计行',
    yCoord: desc,
  });

  const jd1SummaryDefaultCellOf = (
    desc: string,
    kind: 'currentCollection' | 'currentExpense' | null,
  ) => {
    if (!kind) return false;
    return kind === 'currentCollection'
      ? COLLECTION_A_CATEGORIES.includes(desc)
      : EXPENSE_JD1_CATEGORIES.includes(desc);
  };

  const jd1SummaryCellPropsOf = (desc: string) => {
    const cell = jd1SummaryCellOf(desc);
    const isDefault = jd1SummaryDefaultCellOf(desc, formulaEditing.editingKind);
    let highlighted = false;
    if (formulaEditing.editingKind) {
      highlighted = isDefault || formulaEditing.isCellSelectedInEditing(cell);
    }
    const editable = !!formulaEditing.editingKind && !isDefault;
    const editingLabel =
      formulaEditing.editingKind === 'currentCollection'
        ? '本期收款'
        : formulaEditing.editingKind === 'currentExpense'
          ? '本期费用'
          : '';
    return {
      className:
        [highlighted ? CONTRIBUTION_CELL_CLASS : '', editable ? 'stat-formula-edit-cell' : '']
          .filter(Boolean)
          .join(' ') || undefined,
      onClick: editable ? () => formulaEditing.toggleCell(cell) : undefined,
      title: formulaEditing.editingKind
        ? isDefault
          ? `已按默认规则计入${editingLabel}`
          : `点击选择/取消该金额格（计入${editingLabel}）`
        : undefined,
    };
  };

  const jd2FormulaCellOf = (cat: string) => ({
    xCoord: '京东钱包支出分类统计',
    yCoord: cat,
  });

  const jd2DefaultCellOf = (
    cat: string,
    kind: 'currentCollection' | 'currentExpense' | null,
  ) => {
    if (!kind) return false;
    return kind === 'currentCollection'
      ? COLLECTION_DEDUCT_CATEGORIES.includes(cat)
      : EXPENSE_JD2_CATEGORIES.includes(cat);
  };

  const jd2CellPropsOf = (cat: string) => {
    const cell = jd2FormulaCellOf(cat);
    const isDefault = jd2DefaultCellOf(cat, formulaEditing.editingKind);
    let highlighted = false;
    if (formulaEditing.editingKind) {
      highlighted = isDefault || formulaEditing.isCellSelectedInEditing(cell);
    } else if (activeContribution === 'currentCollection') {
      const rules = formulaRules.currentCollection;
      highlighted =
        rules && rules.length > 0
          ? rules.some((r) => formulaRuleMatchesCell(r, cell))
          : COLLECTION_DEDUCT_CATEGORIES.includes(cat);
    } else if (activeContribution === 'currentExpense') {
      // 保持同一笔金额只高亮一处：费用分类统计已有同额行时，钱包表不再重复高亮
      const categoryRow = jd1CategoryTable.rows.find(
        (row) => jdCategorySourceOf(row, currentShopId) === 'jd2' && row.desc === cat,
      );
      if (!categoryRow) {
        const rules = formulaRules.currentExpense;
        highlighted =
          rules && rules.length > 0
            ? rules.some((r) => formulaRuleMatchesCell(r, cell))
            : EXPENSE_JD2_CATEGORIES.includes(cat);
      }
    }
    const editable = !!formulaEditing.editingKind && !isDefault;
    const editingLabel =
      formulaEditing.editingKind === 'currentCollection'
        ? '本期收款'
        : formulaEditing.editingKind === 'currentExpense'
          ? '本期费用'
          : '';
    return {
      className:
        [highlighted ? CONTRIBUTION_CELL_CLASS : '', editable ? 'stat-formula-edit-cell' : '']
          .filter(Boolean)
          .join(' ') || undefined,
      onClick: editable ? () => formulaEditing.toggleCell(cell) : undefined,
      title: formulaEditing.editingKind
        ? isDefault
          ? `已按默认规则计入${editingLabel}`
          : `点击选择/取消该金额格（计入${editingLabel}）`
        : undefined,
    };
  };

  // 京东钱包支出分类统计列：每个 remarkCategory 一列
  const jd2Columns = useMemo(
    () =>
      jd2CategoryList.map((cat) => ({
        title: cat,
        dataIndex: cat,
        key: cat,
        width: 130,
        align: 'left' as const,
        onCell: () => jd2CellPropsOf(cat),
        render: renderAmount,
      })),
    [
      jd2CategoryList,
      activeContribution,
      jd2Row,
      jd1CategoryTable,
      currentShopId,
      formulaRules,
      formulaEditing,
    ],
  );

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
    let collection = collectionA - collectionDeduct;

    // 本期费用 = jd1 总计行各费用列（EXPENSE_JD1_CATEGORIES）之和 − jd2 京东联盟/运营服务费
    const expenseJd1Sum = EXPENSE_JD1_CATEGORIES.reduce(
      (sum, desc) => sum + (typeof jd1SummaryRow[desc] === 'number' ? jd1SummaryRow[desc] : 0),
      0,
    );
    const expenseJd2Value = EXPENSE_JD2_CATEGORIES.reduce(
      (sum, cat) => sum + (typeof jd2Row[cat] === 'number' ? jd2Row[cat] : 0),
      0,
    );
    let currentPeriodExpense = expenseJd1Sum - expenseJd2Value;

    // 逐项拆解（说明面板展示用，不影响计算；即使金额为 0 也展示）
    const collectionBaseItems = COLLECTION_A_CATEGORIES.filter(
      (desc) => typeof jd1SummaryRow[desc] === 'number',
    ).map((desc) => ({ label: `${desc}（总计行）`, value: jd1SummaryRow[desc] as number }));
    const collectionDeductItems = COLLECTION_DEDUCT_CATEGORIES.filter(
      (cat) => typeof jd2Row[cat] === 'number',
    ).map((cat) => ({ label: `${cat}（钱包支出，扣减）`, value: -(jd2Row[cat] as number) }));
    const expenseJd1Items = EXPENSE_JD1_CATEGORIES.filter(
      (desc) => typeof jd1SummaryRow[desc] === 'number',
    ).map((desc) => ({ label: `${desc}（总计行）`, value: jd1SummaryRow[desc] as number }));
    const expenseJd2Items = EXPENSE_JD2_CATEGORIES.filter(
      (cat) => typeof jd2Row[cat] === 'number',
    ).map((cat) => ({ label: `${cat}（钱包支出，扣减）`, value: -(jd2Row[cat] as number) }));

    // 数据库取数规则优先；未配置时回退历史默认逻辑
    const candidates = buildJdFormulaCandidates({ jd1SummaryRow, jd2Row: jd2Row || {} });
    const collectionEval = evaluateFormulaCandidates(
      formulaRules.currentCollection,
      candidates,
    );
    const expenseEval = evaluateFormulaCandidates(formulaRules.currentExpense, candidates);
    if (collectionEval.matched) {
      collection = collectionEval.total;
      collectionBaseItems.length = 0;
      collectionDeductItems.length = 0;
      collectionEval.items.forEach((it) => {
        const target = it.group === 'jd2' ? collectionDeductItems : collectionBaseItems;
        target.push({ label: it.label, value: it.value });
      });
    }
    if (expenseEval.matched) {
      currentPeriodExpense = expenseEval.total;
      expenseJd1Items.length = 0;
      expenseJd2Items.length = 0;
      expenseEval.items.forEach((it) => {
        const target = it.group === 'jd2' ? expenseJd2Items : expenseJd1Items;
        target.push({ label: it.label, value: it.value });
      });
    }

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
    formulaRules,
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

  // 点击「收款 / 本期费用」后，判断明细行/单元格是否参与当前取数（用于黄底高亮）
  // 即使金额为 0 也参与高亮
  const jd1CategoryContributes = (row: any) => {
    if (!activeContribution) return false;
    const source = jdCategorySourceOf(row, currentShopId);
    if (activeContribution === 'currentExpense') {
      if (source === 'jd2') {
        return EXPENSE_JD2_CATEGORIES.includes(row.desc);
      }
      if (Array.isArray(row.sumDescs) && row.sumDescs.length > 0) {
        return row.sumDescs.some((desc: string) => EXPENSE_JD1_CATEGORIES.includes(desc));
      }
      return EXPENSE_JD1_CATEGORIES.includes(row.desc);
    }
    // 收款：来自账单收支计算列表总计行的收款基数（钱包扣减在京东钱包支出分类统计表单独高亮）
    if (source === 'jd2') return false;
    if (Array.isArray(row.sumDescs) && row.sumDescs.length > 0) {
      return row.sumDescs.some((desc: string) => COLLECTION_A_CATEGORIES.includes(desc));
    }
    return COLLECTION_A_CATEGORIES.includes(row.desc);
  };

  // 账单收支计算列表总计行的每个金额已在「费用分类统计」表有对应行展示并高亮，
  // 不再额外高亮折叠列表里的总计行，避免同一笔金额出现两个黄格。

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
        render: (value: number) => (
          <ContributionAmount
            value={value}
            kind="currentCollection"
            activeKind={activeContribution}
            onToggle={toggleContribution}
            title="收款（本期收款）"
          />
        ),
      },
      {
        title: '本期费用',
        dataIndex: 'currentPeriodExpense',
        key: 'currentPeriodExpense',
        width: 110,
        render: (value: number) => (
          <ContributionAmount
            value={value}
            kind="currentExpense"
            activeKind={activeContribution}
            onToggle={toggleContribution}
          />
        ),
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
    [activeContribution],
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
            <LogicBalanceSource
              rows={[
                {
                  label: '账单月份',
                  value: null,
                  source: <>{currentYearMonth || '-'}（弹窗标题里的月份）</>,
                },
                { label: '平台', value: null, source: <>固定「京东」</> },
                {
                  label: '账户名称',
                  value: null,
                  source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                },
                {
                  label: '期末余额',
                  value: jdBalanceSummary[0]?.endBalance,
                  source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                },
                {
                  label: '上月余额',
                  value: jdBalanceSummary[0]?.lastMonthBalance,
                  source: <>同上，取「各渠道月账单」的期初余额</>,
                },
                {
                  label: '收款',
                  value: jdBalanceSummary[0]?.collection,
                  source: (
                    <>
                      收款基数 − 扣减项，明细见下方拆解（账单收支计算列表「总计行」+
                      京东钱包支出分类统计）
                    </>
                  ),
                },
                {
                  label: '本期费用',
                  value: jdBalanceSummary[0]?.currentPeriodExpense,
                  source: <>费用基数 − 钱包扣减，明细见下方拆解</>,
                },
                {
                  label: '提现',
                  value: jdBalanceSummary[0]?.withdraw,
                  source: <>「京东钱包支出分类统计」里的「提现」金额</>,
                },
                {
                  label: '校验',
                  value: jdBalanceSummary[0]?.checkSum,
                  check: true,
                  source: (
                    <>期末余额 −（上月余额 + 本期费用 + 收款 − 提现），注意方向与其他平台相反</>
                  ),
                },
                {
                  label: '本月入账',
                  value: jdBalanceSummary[0]?.currentMonthIn,
                  source: (
                    <>账单收支计算列表「总计行」总计 − 钱包支出的扣减项；只展示，不参与校验</>
                  ),
                },
              ]}
              detail={
                <LogicBreakdown
                  title="余额对账的「收款 / 本期费用 / 提现」由这些明细相加"
                  groups={[
                    {
                      title: '一、收款：收款基数（账单收支计算列表「总计行」各列）',
                      items: jdBalanceSummary[0]?.collectionBaseItems || [],
                      subtotal: (jdBalanceSummary[0]?.collectionBaseItems || []).reduce(
                        (sum, it) => sum + it.value,
                        0,
                      ),
                      subtotalLabel: '收款基数',
                    },
                    {
                      title: '二、收款：扣减项（京东钱包支出分类统计，已取负）',
                      items: jdBalanceSummary[0]?.collectionDeductItems || [],
                      subtotal:
                        (jdBalanceSummary[0]?.collectionBaseItems || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ) +
                        (jdBalanceSummary[0]?.collectionDeductItems || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ),
                      subtotalLabel: '= 余额对账「收款」',
                    },
                    {
                      title: '三、本期费用：费用基数（总计行各列）',
                      items: jdBalanceSummary[0]?.expenseJd1Items || [],
                      subtotal: (jdBalanceSummary[0]?.expenseJd1Items || []).reduce(
                        (sum, it) => sum + it.value,
                        0,
                      ),
                      subtotalLabel: '费用基数',
                    },
                    {
                      title: '四、本期费用：钱包扣减（京东联盟 / 运营服务费，已取负）',
                      items: jdBalanceSummary[0]?.expenseJd2Items || [],
                      subtotal:
                        (jdBalanceSummary[0]?.expenseJd1Items || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ) +
                        (jdBalanceSummary[0]?.expenseJd2Items || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ),
                      subtotalLabel: '= 余额对账「本期费用」',
                    },
                  ]}
                  result={[]}
                />
              }
            />
          }
          note={
            <>
              {isJdOperationFeeFromJd2(currentShopId) && (
                <div
                  style={{
                    color: '#cf1322',
                    fontSize: 22,
                    fontWeight: 800,
                    lineHeight: 1.5,
                    marginBottom: 10,
                  }}
                >
                  {`⚠️ 本店（${currentShopName}）的「运营服务费」取「京东钱包支出分类统计」的运营服务费，不取「账单收支计算列表」！`}
                </div>
              )}
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                <li>
                  <strong>
                    一、明细表怎么取数（看「京东钱包支出分类统计」+「账单收支计算列表」）
                  </strong>
                  <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                    <div>
                      · <strong>收款</strong> = 收款基数 − 扣减项。 收款基数 = 总计行的 代收配送费 +
                      货款 + 价保扣款 + 平台券价保补贴 + 平台券价保补贴佣金 + 售后卖家赔付费 +
                      综合违约金； 扣减项 = 钱包支出分类统计里的 直赔代扣 + 违约金 + 价保 + 售后 +
                      先行赔付 + 挽单补偿险。
                    </div>
                    <div>
                      · <strong>本期费用</strong> = 费用基数 − 京东联盟 − 运营服务费。 费用基数 =
                      总计行的 代收白条网络推广技术服务费 + 交易服务费 + 随单送的京豆 +
                      运费保险服务费 + 价保返佣 + 佣金 + 直营服务费 + 商品保险服务费 +
                      智能礼金新客推广费 + 中转履约服务费；京东联盟、运营服务费取钱包支出分类统计。
                    </div>
                    <div>
                      · <strong>提现</strong> = 「京东钱包支出分类统计」里的「提现」金额。
                    </div>
                    <div>
                      · <strong>本月入账</strong> = 总计行「总计」− 钱包支出的
                      提现、京东联盟、违约金、其他、价保、直赔代扣、售后、先行赔付、挽单补偿险、逆向价保险、运营服务费；只展示，不参与校验。
                    </div>
                    <div>
                      · 页面上没有出现的列按 0 算；页面金额本身带正负号，直接按上面的加 /
                      减符号代入，不要取绝对值。
                    </div>
                    <div style={{ color: '#cf1322' }}>
                      注意：下方「费用分类统计」表含「其他」类（货款等），不要整表加总当本期费用。
                    </div>
                  </div>
                </li>
                <li>
                  <strong>二、核对公式</strong>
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
                      jdCategorySourceOf(m, currentShopId) === 'jd2'
                        ? '京东钱包支出分类统计'
                        : '账单收支计算列表总计行',
                    ])}
                  />
                </li>
              </ul>
            </>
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

          <ContributionDetailPanel
            kind={activeContribution}
            title={
              activeContribution === 'currentCollection' ? '本期收款（页面列名「收款」）' : undefined
            }
            hint={
              activeContribution === 'currentExpense'
                ? '同一笔金额只高亮一处：京东联盟 / 运营服务费在「费用分类统计」表有同额行时高亮该行，钱包表不重复高亮。'
                : undefined
            }
            groups={
              activeContribution === 'currentCollection'
                ? [
                    {
                      title: '一、收款基数（账单收支计算列表「总计行」各列）',
                      items: jdBalanceSummary[0]?.collectionBaseItems || [],
                      subtotal: (jdBalanceSummary[0]?.collectionBaseItems || []).reduce(
                        (sum, it) => sum + it.value,
                        0,
                      ),
                      subtotalLabel: '收款基数',
                    },
                    {
                      title: '二、扣减项（京东钱包支出分类统计，已取负）',
                      items: jdBalanceSummary[0]?.collectionDeductItems || [],
                      subtotal: (jdBalanceSummary[0]?.collectionDeductItems || []).reduce(
                        (sum, it) => sum + it.value,
                        0,
                      ),
                      subtotalLabel: '扣减项合计',
                    },
                  ]
                : activeContribution === 'currentExpense'
                  ? [
                      {
                        title: '一、费用基数（账单收支计算列表「总计行」各列）',
                        items: jdBalanceSummary[0]?.expenseJd1Items || [],
                        subtotal: (jdBalanceSummary[0]?.expenseJd1Items || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ),
                        subtotalLabel: '费用基数',
                      },
                      {
                        title:
                          '二、钱包扣减（京东联盟 / 运营服务费；同额行已在费用分类统计表高亮时，钱包表不重复高亮）',
                        items: jdBalanceSummary[0]?.expenseJd2Items || [],
                        subtotal: (jdBalanceSummary[0]?.expenseJd2Items || []).reduce(
                          (sum, it) => sum + it.value,
                          0,
                        ),
                        subtotalLabel: '钱包扣减合计',
                      },
                    ]
                  : []
            }
            total={
              activeContribution === 'currentCollection'
                ? jdBalanceSummary[0]?.collection
                : activeContribution === 'currentExpense'
                  ? jdBalanceSummary[0]?.currentPeriodExpense
                  : null
            }
            onClose={() => setActiveContribution(null)}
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
          <div className="stat-section-title" style={{ justifyContent: 'space-between' }}>
            <span>
              费用分类统计
              <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
                （编辑时点击下方展开的「京东账单收支计算列表」总计行或「京东钱包支出分类统计」金额格；金额 = 京东账单收支计算列表「总计行」各业务列的合计；推广费-京东联盟
                取自京东钱包支出分类统计
                {isJdOperationFeeFromJd2(currentShopId) && (
                  <strong style={{ color: '#cf1322' }}>
                    ；本店「运营服务费」也取自京东钱包支出分类统计
                  </strong>
                )}
                ）
              </span>
            </span>
            <FormulaEditToolbar
              editingKind={formulaEditing.editingKind}
              saving={formulaEditing.saving}
              disabled={modalLoading || (!pivotedJd2Data.length && !jd1BusinessDescList.length)}
              onBegin={handleBeginJdEdit}
              onCancel={handleCancelJdEdit}
              onSave={handleSaveJdEdit}
            />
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
                onCell: (record: any) =>
                  jd1CategoryContributes(record) ? { className: CONTRIBUTION_CELL_CLASS } : {},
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
          <Collapse
            activeKey={jd1CollapseKey}
            onChange={(keys) =>
              setJd1CollapseKey(Array.isArray(keys) ? keys : [keys])
            }
          >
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
                          {jd1BusinessDescList.map((desc, idx) => {
                            const cellProps = jd1SummaryCellPropsOf(desc);
                            return (
                              <Table.Summary.Cell
                                key={desc}
                                index={idx + 1}
                                align="left"
                                className={cellProps.className}
                              >
                                <span
                                  style={{ fontSize: 12, fontWeight: 'bold', display: 'block' }}
                                  onClick={cellProps.onClick}
                                  title={cellProps.title}
                                >
                                  {jd1SummaryRow[desc].toFixed(2)}
                                </span>
                              </Table.Summary.Cell>
                            );
                          })}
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
