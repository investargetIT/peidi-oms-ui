import React, { useEffect, useMemo, useState } from 'react';
import { Tooltip, Button, Input, Select, Table, Space, Modal, message, DatePicker } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ChannelExtendCostApi, {
  type PageRequest,
  type FinanceChannelExtendCostItemVo,
  type FinanceZfbCostStatVo,
  type FinanceZfbCostStatDetailItemVo,
  type ShopVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import { fetchBillBalances } from '../shared/billBalanceFetcher';
import {
  ContributionAmount,
  ContributionDetailPanel,
  CONTRIBUTION_CELL_CLASS,
  type ContributionKind,
} from '../shared/ContributionHighlight';
import {
  LogicInfoSplitLayout,
  ModalTitleWithLogic,
  LogicBreakdown,
  LogicMappingTable,
  LogicBalanceSource,
} from '../shared/LogicInfoModal';
import {
  remarkToCategory,
  TMALL_FEE_TYPE_GROUPS,
  TMALL_REMARK_CATEGORY_MAP,
  resolveTmallRowMeta,
  buildTmallFormulaCandidates,
} from './batchStatBuilder';
import {
  evaluateFormulaCandidates,
  formulaRuleMatchesCell,
  loadChannelFormulaRules,
  type ChannelFormulaRules,
} from '../common/formulaCells';
import { useFormulaCellEditing } from '../common/useFormulaCellEditing';
import FormulaEditToolbar from '../shared/FormulaEditToolbar';

// 「费用分类」映射（分类 → 推广费用 / 平台费用 / 其他）与「备注 → 分类」映射
// 均已抽到 batchStatBuilder（TMALL_FEE_TYPE_GROUPS / TMALL_FEE_TYPE_MAP / remarkToCategory），
// 弹窗与「批量导出」共用同一份，避免口径在两端各自维护而漂移。

export interface TmallExtendCostBaseProps {
  channel: string;
  extraActions?: React.ReactNode;
  onYearMonthChange?: (yearMonth: string) => void;
  onCustomStatClick?: (params: {
    wdtName: string | undefined;
    yearMonth: string | undefined;
    shopId: number | undefined;
    channel: string | undefined;
  }) => boolean | void;
}

/**
 * 天猫（天猫聚合） - 渠道推广费用 独立面板（由 zfb/ZfbExtendCostBase 拷贝而来，已与 Base 解耦）
 *
 * 天猫「费用统计」接口与支付宝一致，走专属接口：
 *   POST /oms/finance/channel-extend-cost/bill/zfb/detail-summary（账单明细汇总查询）
 * 请求参数 { financeBillConfigId, billDate: yyyy-MM }（financeBillConfigId 取当前行记录的账单配置ID）。
 * 余额对账：取「各渠道月账单」的 beginningBalance / endingBalance。
 */
const TmallExtendCostBase: React.FC<TmallExtendCostBaseProps> = ({
  channel,
  extraActions,
  onYearMonthChange,
  onCustomStatClick,
}) => {
  const [channelLoading, setChannelLoading] = useState(false);
  const [channelDataSource, setChannelDataSource] = useState<FinanceChannelExtendCostItemVo[]>([]);
  const [channelPagination, setChannelPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [shopList, setShopList] = useState<ShopVo[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);

  const [statModalVisible, setStatModalVisible] = useState(false);
  const [logicVisible, setLogicVisible] = useState(false);
  const [statModalTitle, setStatModalTitle] = useState('');
  const [statLoading, setStatLoading] = useState(false);
  const [statData, setStatData] = useState<FinanceZfbCostStatVo | null>(null);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentYearMonth, setCurrentYearMonth] = useState<string>('');
  // 余额（对账用，与抖音一致）：
  //   endingBalance = 本月期末余额；beginningBalance = 上月余额（本月期初）
  const [beginningBalance, setBeginningBalance] = useState<number | null>(null);
  const [endingBalance, setEndingBalance] = useState<number | null>(null);
  // 当前点击高亮的汇总项（本期收款 / 本期费用）
  const [activeContribution, setActiveContribution] = useState<ContributionKind | null>(null);
  const toggleContribution = (kind: ContributionKind) =>
    setActiveContribution((prev) => (prev === kind ? null : kind));
  // 数据库维护的「本期收款 / 本期费用」取数规则
  const [formulaRules, setFormulaRules] = useState<ChannelFormulaRules>({});
  const formulaEditing = useFormulaCellEditing({
    channel,
    rules: formulaRules,
    onSaved: (kind, saved) =>
      setFormulaRules((prev) => ({ ...prev, [kind]: saved })),
  });

  const [searchAccountType, setSearchAccountType] = useState<string>('');
  const [searchShopId, setSearchShopId] = useState<number | undefined>(undefined);
  const [searchYearMonth, setSearchYearMonth] = useState<Dayjs | null>(
    dayjs().subtract(1, 'month'),
  );

  const fetchShops = async () => {
    setShopsLoading(true);
    try {
      const params: any = {
        sortStr: '',
        searchStr: JSON.stringify({
          searchName: 'platform',
          searchValue: channel,
          searchType: 'like',
        }),
      };
      const res = await ChannelExtendCostApi.getShops(params);
      if (res.code === 200) {
        setShopList(res.data || []);
      } else {
        message.error('获取店铺列表失败');
      }
    } catch (error) {
      console.error('获取店铺列表失败:', error);
      message.error('获取店铺列表失败');
    } finally {
      setShopsLoading(false);
    }
  };

  const fetchChannelData = async (params: PageRequest = {}) => {
    setChannelLoading(true);
    try {
      const searchParams: any = {
        pageNum: channelPagination.current,
        pageSize: channelPagination.pageSize,
        accountType: searchAccountType || undefined,
        channel,
        shopId: searchShopId || undefined,
        ...params,
      };
      if (searchYearMonth) {
        searchParams.yearMonth = searchYearMonth.format('YYYY-MM');
      }
      const res = await ChannelExtendCostApi.getGroupPage(searchParams);
      if (res.code === 200) {
        setChannelDataSource(res.data.records || []);
        setChannelPagination({
          current: res.data.current || 1,
          pageSize: res.data.size || 10,
          total: res.data.total || 0,
        });
      } else if (res.code === 500) {
        message.error(typeof res.data === 'string' ? res.data : '获取数据失败');
      } else {
        message.error('获取数据失败');
      }
    } catch (error) {
      console.error('获取数据失败:', error);
      message.error('获取数据失败');
    } finally {
      setChannelLoading(false);
    }
  };

  // 打开天猫费用统计弹窗
  //   1) 天猫费用明细/汇总：专属接口 POST /bill/zfb/detail-summary
  //   2) 天猫余额对账：取「各渠道月账单」的 beginningBalance / endingBalance
  // 天猫聚合账户本身没有站内外推广费：推广费挂在「天猫支付宝」账单上，
  // 统一在「天猫支付宝」TAB 的费用统计里展示，这里不再查 / 展示推广费区块。
  const openStatModal = async (record: FinanceChannelExtendCostItemVo) => {
    const wdtName = record.wdtName;
    const yearMonth = record.yearMonth;
    const shopId = record.shopId;
    const financeBillConfigId = record.financeBillConfigId;
    const title = `${displayShopName(wdtName) || ''} ${yearMonth} 天猫费用统计`;
    setStatModalTitle(title);
    setStatData(null);
    setBeginningBalance(null);
    setEndingBalance(null);
    setCurrentShopName(displayShopName(wdtName) || '');
    setCurrentYearMonth(yearMonth || '');
    setActiveContribution(null);
    setFormulaRules({});
    formulaEditing.cancelEdit();
    setStatModalVisible(true);
    setStatLoading(true);
    try {
      if (!financeBillConfigId) {
        message.error('该店铺缺少账单配置ID，无法查询');
        return;
      }
      if (!yearMonth) {
        message.error('缺少月份信息');
        return;
      }

      // —— 明细/汇总：新接口 /bill/zfb/detail-summary + 数据库取数规则 ——
      const [res, rules] = await Promise.all([
        ChannelExtendCostApi.getZfbCostStat({
          financeBillConfigId,
          billDate: yearMonth,
        }),
        loadChannelFormulaRules(channel),
      ]);
      if (res.code !== 200) {
        message.error(typeof res.data === 'string' ? res.data : '获取统计数据失败');
        return;
      }
      setFormulaRules(rules || {});
      setStatData(res.data);

      // —— 余额对账：取「各渠道月账单」的期初（上月余额）/ 期末余额 ——
      const balances = await fetchBillBalances({
        yearMonth,
        channel,
        shopId,
        financeBillConfigId,
      });
      setBeginningBalance(balances.beginningBalance);
      setEndingBalance(balances.endingBalance);
    } catch (error) {
      console.error('获取天猫统计数据失败:', error);
      message.error('获取天猫统计数据失败');
    } finally {
      setStatLoading(false);
    }
  };

  const statRows = useMemo(() => statData?.rows || [], [statData]);
  const statTotal = statData?.total;
  const statIncomeTotal = useMemo(
    () => statTotal?.totalIncome ?? statRows.reduce((sum, r) => sum + (r.totalIncome || 0), 0),
    [statRows, statTotal],
  );
  const statExpenseTotal = useMemo(
    () => statTotal?.totalExpense ?? statRows.reduce((sum, r) => sum + (r.totalExpense || 0), 0),
    [statRows, statTotal],
  );
  // 明细行按「费用分类」分组排序（推广费用 → 平台费用 → 其他 → 未映射），组内保持接口原相对顺序。
  // rowSpan 合并要求相同费用分类的行连续，因此展示前先排序（仅影响明细表展示顺序，余额对账汇总不受影响）。
  const statDetailRows = useMemo(() => {
    const groupOrder: Record<string, number> = { 推广费用: 0, 平台费用: 1, 其他: 2, 空: 3 };
    // 兜底：映射之外的分类归为「空」，追加到末尾展示；其他/空时命中自定义业务映射
    const feeTypeOf = (row: FinanceZfbCostStatDetailItemVo) =>
      resolveTmallRowMeta(row).feeType;
    return statRows
      .map((row, index) => ({ row, index }))
      .sort(
        (a, b) =>
          (groupOrder[feeTypeOf(a.row)] ?? 3) - (groupOrder[feeTypeOf(b.row)] ?? 3) ||
          a.index - b.index,
      )
      .map((it) => it.row);
  }, [statRows]);

  // 费用分类合并(rowSpan)元信息：各费用分类在排序后明细行中的首行索引与行数
  const statFeeTypeSpan = useMemo(() => {
    const count: Record<string, number> = {};
    const firstIndex: Record<string, number> = {};
    statDetailRows.forEach((row, index) => {
      const feeType = resolveTmallRowMeta(row).feeType;
      if (firstIndex[feeType] === undefined) firstIndex[feeType] = index;
      count[feeType] = (count[feeType] || 0) + 1;
    });
    return { count, firstIndex };
  }, [statDetailRows]);

  // 分类列合并(rowSpan)：按「备注→分类」归一后的分类，仅在排序后明细行中连续出现的同一分类
  // 合并（其余费用分类组内若同分类被打断，也不会跨组误合，保证 rowSpan 连续合法）。
  const statCategoryRowSpan = useMemo(() => {
    const spans: number[] = new Array(statDetailRows.length).fill(0);
    const catOf = (row: FinanceZfbCostStatDetailItemVo) => resolveTmallRowMeta(row).category;
    statDetailRows.forEach((row, index) => {
      if (index === 0) {
        let c = 1;
        while (index + c < statDetailRows.length && catOf(statDetailRows[index + c]) === catOf(row)) {
          c += 1;
        }
        spans[index] = c;
      } else {
        const prevCat = catOf(statDetailRows[index - 1]);
        const curCat = catOf(row);
        if (prevCat !== curCat) {
          let c = 1;
          while (index + c < statDetailRows.length && catOf(statDetailRows[index + c]) === curCat) {
            c += 1;
          }
          spans[index] = c;
        }
      }
    });
    return spans;
  }, [statDetailRows]);

  // 天猫余额对账（顶部汇总表）：本期收款 / 提现 / 结息 / 本期费用
  //   按「账单明细汇总 rows 的分类」归类：
  //     本期收款 = "收款" 分类的收入金额 + 支出金额
  //     提现     = "提现" 分类的收入金额 + 支出金额
  //     结息     = "结息" 分类的收入金额 + 支出金额
  //     本期费用 = 移除 收款 / 提现 / 结息 后，其余分类的收入金额 + 支出金额 之和
  //   期末余额 / 上月余额 = 各渠道月账单的 endingBalance / beginningBalance
  //   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
  //   校验     = 计算余额 - 期末余额
  const statSummary = useMemo(() => {
    const sumOf = (r: FinanceZfbCostStatDetailItemVo) =>
      (r.totalIncome || 0) + (r.totalExpense || 0);
    let collection = 0; // 本期收款
    let withdraw = 0; // 提现
    let interest = 0; // 结息
    let expense = 0; // 本期费用（其余分类收入+支出之和）
    // 逐项拆解（说明面板展示用，不影响计算）
    const collectionItems: { label: string; value: number }[] = [];
    const expenseItems: { label: string; value: number }[] = [];
    const withdrawItems: { label: string; value: number }[] = [];
    const interestItems: { label: string; value: number }[] = [];
    statRows.forEach((r) => {
      const val = sumOf(r);
      // 按「备注→分类」归一后归类（detail-summary 对天猫返回的是备注原样），与明细「分类」列同口径
      const cat = remarkToCategory(r.category);
      // 对方账号可能很长，只保留括号里的邮箱 / 账号主体
      const shortenAccount = (code?: string) => {
        if (!code) return '';
        const m = code.match(/\(([^)]+)\)/);
        return m ? m[1] : code;
      };
      const account = shortenAccount(r.accountCode);
      const label = account ? `${r.category || '-'}（${account}）` : r.category || '-';
      if (cat === '收款') {
        collection += val;
        collectionItems.push({ label, value: val });
      } else if (cat === '提现') {
        withdraw += val;
        withdrawItems.push({ label, value: val });
      } else if (cat === '结息') {
        interest += val;
        interestItems.push({ label, value: val });
      } else {
        expense += val;
        expenseItems.push({ label, value: val });
      }
    });

    // 数据库取数规则优先；未配置时回退上方默认逻辑
    const candidates = buildTmallFormulaCandidates(statRows);
    const collectionEval = evaluateFormulaCandidates(
      formulaRules.currentCollection,
      candidates,
    );
    const expenseEval = evaluateFormulaCandidates(formulaRules.currentExpense, candidates);
    if (collectionEval.matched) {
      collection = collectionEval.total;
      collectionItems.length = 0;
      collectionEval.items.forEach((it) => collectionItems.push({ label: it.label, value: it.value }));
    }
    if (expenseEval.matched) {
      expense = expenseEval.total;
      expenseItems.length = 0;
      expenseEval.items.forEach((it) => expenseItems.push({ label: it.label, value: it.value }));
    }

    const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
    const lastMonthBalance = safeNum(beginningBalance);
    const endBalance = safeNum(endingBalance);
    const currentCollection = collection;
    const currentExpense = expense;
    const calculatedBalance =
      lastMonthBalance + currentCollection + currentExpense + withdraw + interest;
    const checkDiff = calculatedBalance - endBalance;

    return {
      billMonth: currentYearMonth,
      accountName: currentShopName,
      platform: '天猫',
      endBalance,
      lastMonthBalance,
      currentCollection,
      currentExpense,
      withdraw,
      interest,
      calculatedBalance,
      checkDiff,
      collectionItems,
      expenseItems,
      withdrawItems,
      interestItems,
    };
  }, [statRows, currentYearMonth, currentShopName, beginningBalance, endingBalance, formulaRules]);

  // 明细行是否参与当前高亮的汇总项：
  //   本期收款 = 分类=收款；本期费用 = 其余分类（排除提现 / 结息）
  //   即使金额为 0 也参与高亮
  const rowInContribution = (row: FinanceZfbCostStatDetailItemVo) => {
    if (!activeContribution) return false;
    const cat = remarkToCategory(row.category);
    if (activeContribution === 'currentCollection') return cat === '收款';
    return cat !== '收款' && cat !== '提现' && cat !== '结息';
  };

  const formulaCellOf = (record: FinanceZfbCostStatDetailItemVo, yCoord: string) => {
    const meta = resolveTmallRowMeta(record);
    return {
      xCoord: [meta.feeType, meta.category, record.category || '', record.accountCode || ''].join('/'),
      yCoord,
      businessDesc: record.category || '',
    };
  };

  const defaultContributionCellOf = (
    record: FinanceZfbCostStatDetailItemVo,
    yCoord: string,
    kind: 'currentCollection' | 'currentExpense' | null,
  ) => {
    if (!kind || (yCoord !== '收入金额（元）' && yCoord !== '支出金额（元）')) return false;
    const cat = remarkToCategory(record.category);
    if (kind === 'currentCollection') return cat === '收款';
    return cat !== '收款' && cat !== '提现' && cat !== '结息';
  };

  const formulaCellPropsOf = (record: FinanceZfbCostStatDetailItemVo, yCoord: string) => {
    const cell = formulaCellOf(record, yCoord);
    const isDefault = defaultContributionCellOf(record, yCoord, formulaEditing.editingKind);
    let highlighted = false;
    if (formulaEditing.editingKind) {
      highlighted = isDefault || formulaEditing.isCellSelectedInEditing(cell);
    } else if (activeContribution) {
      const rules =
        activeContribution === 'currentCollection'
          ? formulaRules.currentCollection
          : formulaRules.currentExpense;
      highlighted =
        rules && rules.length > 0
          ? rules.some((r) => formulaRuleMatchesCell(r, cell))
          : rowInContribution(record);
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

  useEffect(() => {
    fetchChannelData();
    fetchShops();
  }, []);

  useEffect(() => {
    if (onYearMonthChange && searchYearMonth) {
      onYearMonthChange(searchYearMonth.format('YYYY-MM'));
    }
  }, [searchYearMonth]);

  const itemColumns = [
    { title: '店铺ID', dataIndex: 'shopId', key: 'shopId', width: 100, fixed: 'left' as const },
    {
      title: '店铺名称',
      dataIndex: 'wdtName',
      key: 'wdtName',
      width: 200,
      fixed: 'left' as const,
      render: (text: string) => displayShopName(text),
    },
    { title: '渠道', dataIndex: 'channel', key: 'channel', width: 100 },
    { title: '年月', dataIndex: 'yearMonth', key: 'yearMonth', width: 100 },
    {
      title: '操作',
      key: 'action',
      width: 120,
      fixed: 'right' as const,
      render: (_: any, record: FinanceChannelExtendCostItemVo) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            style={{ fontSize: 12, padding: 0 }}
            onClick={() => {
              if (onCustomStatClick) {
                const handled = onCustomStatClick({
                  wdtName: record.wdtName,
                  yearMonth: record.yearMonth,
                  shopId: record.shopId,
                  channel: record.channel,
                });
                if (handled) return;
              }
              openStatModal(record);
            }}
          >
            费用统计
          </Button>
        </Space>
      ),
    },
  ];

  const handleSearch = () => {
    if (!searchYearMonth) {
      message.error('请选择年月');
      return;
    }
    setChannelPagination((prev) => ({ ...prev, current: 1 }));
    fetchChannelData({ pageNum: 1 });
  };

  const handleReset = () => {
    setSearchAccountType('');
    setSearchShopId(undefined);
    setSearchYearMonth(dayjs().subtract(1, 'month'));
    fetchShops();
    setChannelPagination((prev) => ({ ...prev, current: 1 }));
  };

  const detailColumns = [
    {
      title: '费用分类',
      key: 'feeType',
      width: 90,
      fixed: 'left' as const,
      // 按固定映射由「分类」归一为 推广费用/平台费用/其他；映射之外的分类兜底为「空」并追加到末尾；
      // 相同费用分类的行通过 rowSpan 合并（明细行已按费用分类排序，保证合并区域连续）
      render: (_: unknown, record: FinanceZfbCostStatDetailItemVo, index: number) => {
        const feeType = resolveTmallRowMeta(record).feeType;
        const isFirst = statFeeTypeSpan.firstIndex[feeType] === index;
        return {
          children: <span style={{ fontSize: 12, fontWeight: 'bold' }}>{feeType}</span>,
          props: { rowSpan: isFirst ? statFeeTypeSpan.count[feeType] : 0 },
        };
      },
    },
    {
      // 分类 = 由「备注」按固定映射归一（多数两者同名，仅「收款」下各明细以备注细分）；
      // 相同「分类」的连续行通过 rowSpan 合并（用法与费用分类列一致）
      title: '分类',
      key: 'category',
      width: 180,
      render: (_: unknown, record: FinanceZfbCostStatDetailItemVo, index: number) => {
        const cat = resolveTmallRowMeta(record).category;
        return {
          children: <span style={{ fontSize: 12 }}>{cat}</span>,
          props: { rowSpan: statCategoryRowSpan[index] || 0 },
        };
      },
    },
    { title: '备注', dataIndex: 'category', key: 'remark', width: 240 },
    { title: '对方账号', dataIndex: 'accountCode', key: 'accountCode', width: 200 },
    {
      title: '收入金额（元）',
      dataIndex: 'totalIncome',
      key: 'totalIncome',
      width: 130,
      fixed: 'right' as const,
      align: 'right' as const,
      onCell: (record: FinanceZfbCostStatDetailItemVo) => formulaCellPropsOf(record, '收入金额（元）'),
      render: (value: number) => (
        <span style={{ fontSize: 12 }}>{value?.toFixed(2) ?? '0.00'}</span>
      ),
    },
    {
      title: '支出金额（元）',
      dataIndex: 'totalExpense',
      key: 'totalExpense',
      width: 130,
      fixed: 'right' as const,
      align: 'right' as const,
      onCell: (record: FinanceZfbCostStatDetailItemVo) => formulaCellPropsOf(record, '支出金额（元）'),
      render: (value: number) => (
        <span style={{ fontSize: 12 }}>{value?.toFixed(2) ?? '0.00'}</span>
      ),
    },
  ];

  return (
    <>
      <div style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: '#666' }}>店铺</span>
            <Select
              style={{ width: 220 }}
              value={searchShopId}
              onChange={(value) => setSearchShopId(value)}
              allowClear
              loading={shopsLoading}
              placeholder="请选择店铺"
              options={shopList.map((shop) => ({
                label: displayShopName(shop.wdtName || shop.shopName),
                value: shop.id,
              }))}
              showSearch
              optionFilterProp="label"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: '#666' }}>
              年月 <span style={{ color: 'red' }}>*</span>
            </span>
            <DatePicker.MonthPicker
              style={{ width: 160 }}
              value={searchYearMonth}
              onChange={(date) => setSearchYearMonth(date)}
              format="YYYY-MM"
              placeholder="请选择年月"
              allowClear={false}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: '#666' }}>账务类型</span>
            <Input
              placeholder="模糊匹配"
              prefix={<SearchOutlined />}
              style={{ width: 180 }}
              value={searchAccountType}
              onChange={(e) => setSearchAccountType(e.target.value)}
              allowClear
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: 'transparent' }}>操作</span>
            <Space>
              <Button type="primary" onClick={handleSearch} icon={<SearchOutlined />}>
                搜索
              </Button>
              <Button onClick={handleReset}>重置</Button>
              {extraActions}
            </Space>
          </div>
        </div>
      </div>

      <Table
        columns={itemColumns}
        dataSource={channelDataSource}
        rowKey={(record) => `${record.shopId}-${record.yearMonth}`}
        loading={channelLoading}
        size="small"
        scroll={{ x: 1000 }}
        pagination={{
          ...channelPagination,
          showSizeChanger: true,
          showQuickJumper: true,
          pageSizeOptions: [10, 20, 50, 100],
          showTotal: (total) => `共 ${total} 条记录`,
          onChange: (page, pageSize) => {
            setChannelPagination((prev) => ({
              ...prev,
              current: page,
              pageSize: pageSize || 10,
            }));
            fetchChannelData({ pageNum: page, pageSize });
          },
        }}
      />

      <Modal
        rootClassName="stat-stat-modal"
        title={
          <ModalTitleWithLogic
            title={statModalTitle}
            logicOpen={logicVisible}
            onOpenLogic={() => setLogicVisible((prev) => !prev)}
          />
        }
        open={statModalVisible}
        onCancel={() => {
          setStatModalVisible(false);
          setLogicVisible(false);
          setActiveContribution(null);
        }}
        footer={null}
        width={logicVisible ? 1720 : 1200}
        destroyOnClose
        maskClosable={false}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <style>{`
          .stat-table-compact tr td {
            padding: 4px 8px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            height: 28px !important;
            white-space: nowrap !important;
          }
          .stat-table-compact tr th {
            padding: 6px 8px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            white-space: nowrap !important;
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
                { label: '平台', value: null, source: <>固定「天猫」</> },
                {
                  label: '账户名称',
                  value: null,
                  source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                },
                {
                  label: '期末余额',
                  value: statSummary.endBalance,
                  source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                },
                {
                  label: '上月余额',
                  value: statSummary.lastMonthBalance,
                  source: <>同上，取「各渠道月账单」的期初余额</>,
                },
                {
                  label: '本期收款',
                  value: statSummary.currentCollection,
                  source: <>「账单明细汇总」中「分类」=收款 的各行，行金额 = 收入金额 + 支出金额</>,
                },
                {
                  label: '本期费用',
                  value: statSummary.currentExpense,
                  source: (
                    <>
                      见下方拆解：「账单明细汇总」中「分类」不是收款/提现/结息 的各行，行金额 =
                      收入金额 + 支出金额
                    </>
                  ),
                },
                {
                  label: '提现',
                  value: statSummary.withdraw,
                  source: <>「账单明细汇总」中「分类」=提现 的各行金额之和</>,
                },
                {
                  label: '结息',
                  value: statSummary.interest,
                  source: <>「账单明细汇总」中「分类」=结息 的各行金额之和</>,
                },
                {
                  label: '计算余额',
                  value: statSummary.calculatedBalance,
                  bold: true,
                  source: <>上月余额 + 本期收款 + 本期费用 + 提现 + 结息（见下方式子）</>,
                },
                {
                  label: '校验',
                  value: statSummary.checkDiff,
                  check: true,
                  source: <>计算余额 − 期末余额</>,
                },
              ]}
              detail={
                <LogicBreakdown
                  title="余额对账的「本期收款 / 本期费用 / 提现」由这些明细相加"
                  groups={[
                    {
                      title: '一、本期收款明细',
                      items: statSummary.collectionItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                    {
                      title: '二、本期费用：明细表「分类」不是收款/提现/结息 的各行',
                      items: statSummary.expenseItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statSummary.currentExpense,
                      subtotalLabel: '= 余额对账「本期费用」',
                    },
                    {
                      title: '三、提现明细',
                      items: statSummary.withdrawItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statSummary.withdraw,
                      subtotalLabel: '= 余额对账「提现」',
                    },
                  ]}
                  result={[]}
                />
              }
            />
          }
          note={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>
                <strong>一、明细表怎么取数（看「分类」+「收入金额」+「支出金额」）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    · 每行金额 = 该行「收入金额」+「支出金额」（支出为负，直接相加，不要取绝对值）。
                  </div>
                  <div>
                    · 按「分类」列分组：分类=收款 → 本期收款；分类=提现 → 提现；分类=结息 →
                    结息；其余分类 → 本期费用。
                  </div>
                  <div>
                    · 注意：分类=收款 的行里也可能有负数支出（如百亿补贴定向营销费用），要一起加。
                  </div>
                </div>
              </li>
              <li>
                <strong>二、核对公式</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    收款 + 费用 + 提现 + 结息 = 明细表底部「总计」行的 收入金额 + 支出金额。
                  </div>
                  <div>
                    计算余额 = 上月余额 + 收款 + 费用 + 提现 + 结息；校验 = 计算余额 − 期末余额。
                  </div>
                  <div>
                    余额缺失按 0 参与计算（页面显示 0.00）；|校验| &lt; 0.001 显示绿色 0.00。
                  </div>
                </div>
              </li>
              <li>
                <strong>附：费用分类映射（只影响明细表分组，不影响校验）</strong>
                <LogicMappingTable
                  title="费用分类 / 备注映射表"
                  columns={['费用分类', '明细表「分类」', '备注']}
                  rows={TMALL_FEE_TYPE_GROUPS.flatMap((group) =>
                    group.categories.map((cat) => [
                      group.feeType,
                      TMALL_REMARK_CATEGORY_MAP[cat] ?? cat,
                      cat,
                    ]),
                  )}
                />
                <LogicMappingTable
                  title="备注 → 分类映射表"
                  columns={['备注', '明细表「分类」']}
                  rows={Object.entries(TMALL_REMARK_CATEGORY_MAP).map(([remark, cat]) => [
                    remark,
                    cat,
                  ])}
                />
              </li>
            </ul>
          }
        >
          {/* 天猫余额对账（顶部汇总表，逻辑与抖音一致） */}
          <div className="stat-section-title">天猫余额对账</div>
          <Table
            className="stat-table-compact"
            columns={[
              {
                title: '账单月份',
                dataIndex: 'billMonth',
                key: 'billMonth',
                width: 80,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>
                ),
              },
              {
                title: '平台',
                dataIndex: 'platform',
                key: 'platform',
                width: 60,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>
                ),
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
                width: 100,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '上月余额',
                dataIndex: 'lastMonthBalance',
                key: 'lastMonthBalance',
                width: 90,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '本期收款',
                dataIndex: 'currentCollection',
                key: 'currentCollection',
                width: 90,
                align: 'right' as const,
                render: (value: number) => (
                  <ContributionAmount
                    value={value}
                    kind="currentCollection"
                    activeKind={activeContribution}
                    onToggle={toggleContribution}
                  />
                ),
              },
              {
                title: '本期费用',
                dataIndex: 'currentExpense',
                key: 'currentExpense',
                width: 90,
                align: 'right' as const,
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
                width: 60,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '结息',
                dataIndex: 'interest',
                key: 'interest',
                width: 60,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '计算余额',
                dataIndex: 'calculatedBalance',
                key: 'calculatedBalance',
                width: 100,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '校验',
                dataIndex: 'checkDiff',
                key: 'checkDiff',
                width: 80,
                fixed: 'right' as const,
                align: 'left' as const,
                render: (value: number) => {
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
                },
              },
            ]}
            dataSource={statModalVisible ? [statSummary] : []}
            rowKey="billMonth"
            loading={statLoading}
            size="small"
            style={{ fontSize: 12, marginBottom: 16 }}
            pagination={false}
            scroll={{ x: 'max-content' }}
          />

          <ContributionDetailPanel
            kind={activeContribution}
            groups={
              activeContribution === 'currentCollection'
                ? [
                    {
                      title: '账单明细汇总：分类=收款 的各行（收入金额 + 支出金额）',
                      items: statSummary.collectionItems,
                      subtotal: statSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                  ]
                : activeContribution === 'currentExpense'
                  ? [
                      {
                        title: '账单明细汇总：分类不是收款/提现/结息 的各行（收入金额 + 支出金额）',
                        items: statSummary.expenseItems,
                        subtotal: statSummary.currentExpense,
                        subtotalLabel: '= 余额对账「本期费用」',
                      },
                    ]
                  : []
            }
            total={
              activeContribution === 'currentCollection'
                ? statSummary.currentCollection
                : activeContribution === 'currentExpense'
                  ? statSummary.currentExpense
                  : null
            }
            onClose={() => setActiveContribution(null)}
          />

          <div className="stat-section-title" style={{ justifyContent: 'space-between' }}>
            <span>账单明细汇总</span>
            <FormulaEditToolbar
              editingKind={formulaEditing.editingKind}
              saving={formulaEditing.saving}
              disabled={statLoading || !statDetailRows.length}
              onBegin={formulaEditing.beginEdit}
              onCancel={formulaEditing.cancelEdit}
              onSave={formulaEditing.save}
            />
          </div>
          <Table
            className="stat-table-compact"
            columns={detailColumns}
            dataSource={statModalVisible ? statDetailRows : []}
            rowKey={(record, index) => `${record.category}-${record.accountCode}-${index}`}
            loading={statLoading}
            size="small"
            style={{ fontSize: 12 }}
            scroll={{ x: 'max-content' }}
            pagination={false}
            summary={
              statRows.length > 0
                ? () => (
                    <Table.Summary.Row>
                      <Table.Summary.Cell index={0} />
                      <Table.Summary.Cell index={1} align="left">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {remarkToCategory(statTotal?.category) || '总计'}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={2} />
                      <Table.Summary.Cell index={3} align="left">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {statTotal?.accountCode || ''}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={4} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {statIncomeTotal.toFixed(2)}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={5} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {statExpenseTotal.toFixed(2)}
                        </span>
                      </Table.Summary.Cell>
                    </Table.Summary.Row>
                  )
                : undefined
            }
          />
        </LogicInfoSplitLayout>
      </Modal>
    </>
  );
};

export default TmallExtendCostBase;
