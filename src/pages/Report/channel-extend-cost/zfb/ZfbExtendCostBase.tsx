import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, Table, Space, Modal, message, DatePicker } from 'antd';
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
  LogicMappingTable,
  LogicBalanceSource,
} from '../shared/LogicInfoModal';
import PromotionFeeLogicNote from '../shared/PromotionFeeLogicNote';
import { ZFB_FEE_TYPE_GROUPS, resolveZfbRowMeta, buildZfbFormulaCandidates } from './batchStatBuilder';
import {
  evaluateFormulaCandidates,
  formulaRuleMatchesCell,
  loadChannelFormulaRules,
  type ChannelFormulaRules,
} from '../common/formulaCells';
import { useFormulaCellEditing } from '../common/useFormulaCellEditing';
import FormulaEditToolbar from '../shared/FormulaEditToolbar';

// 「费用分类」映射（分类 → 推广费用 / 平台费用 / 其他）已抽到 batchStatBuilder
// （ZFB_FEE_TYPE_GROUPS / ZFB_FEE_TYPE_MAP），弹窗与「批量导出」共用同一份，
// 避免口径在两端各自维护而漂移。

export interface ZfbExtendCostBaseProps {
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
 * 支付宝 - 渠道推广费用 独立面板（由 shared/ChannelExtendCostBase 拷贝而来，已与 Base 解耦）
 *
 * 支付宝「费用统计」走专属接口：
 *   POST /oms/finance/channel-extend-cost/bill/zfb/detail-summary（账单明细汇总查询）
 * 请求参数 { financeBillConfigId, billDate: yyyy-MM }（financeBillConfigId 取当前行记录的账单配置ID）。
 */
const ZfbExtendCostBase: React.FC<ZfbExtendCostBaseProps> = ({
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
  const [zfbStatData, setZfbStatData] = useState<FinanceZfbCostStatVo | null>(null);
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

  // 各平台推广费（GET /cost-category-stat 中 infoName 不为 null 的行）
  const { promotionGroups, promotionLoading, loadPromotionFee, resetPromotionFee } =
    usePromotionFee();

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

  // 打开支付宝费用统计弹窗
  //   1) 支付宝费用明细/汇总：专属接口 POST /bill/zfb/detail-summary
  //   2) 支付宝余额对账：取「各渠道月账单」的 beginningBalance / endingBalance
  const openStatModal = async (record: FinanceChannelExtendCostItemVo) => {
    const wdtName = record.wdtName;
    const yearMonth = record.yearMonth;
    const shopId = record.shopId;
    const financeBillConfigId = record.financeBillConfigId;
    const title = `${displayShopName(wdtName) || ''} ${yearMonth} 支付宝费用统计`;
    setStatModalTitle(title);
    setZfbStatData(null);
    setBeginningBalance(null);
    setEndingBalance(null);
    setCurrentShopName(displayShopName(wdtName) || '');
    setCurrentYearMonth(yearMonth || '');
    setActiveContribution(null);
    setFormulaRules({});
    formulaEditing.cancelEdit();
    setStatModalVisible(true);
    setStatLoading(true);
    resetPromotionFee();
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
      setZfbStatData(res.data);

      // —— 余额对账：取「各渠道月账单」的期初（上月余额）/ 期末余额 ——
      const balances = await fetchBillBalances({
        yearMonth,
        channel,
        shopId,
        financeBillConfigId,
      });
      setBeginningBalance(balances.beginningBalance);
      setEndingBalance(balances.endingBalance);

      // —— 推广费：/cost-category-stat 的 infoName 行（失败不影响主表） ——
      void loadPromotionFee({ shopId, yearMonth, channel });
    } catch (error) {
      console.error('获取支付宝统计数据失败:', error);
      message.error('获取支付宝统计数据失败');
    } finally {
      setStatLoading(false);
    }
  };

  const zfbRows = useMemo(() => zfbStatData?.rows || [], [zfbStatData]);
  const zfbTotal = zfbStatData?.total;
  const zfbIncomeTotal = useMemo(
    () => zfbTotal?.totalIncome ?? zfbRows.reduce((sum, r) => sum + (r.totalIncome || 0), 0),
    [zfbRows, zfbTotal],
  );
  const zfbExpenseTotal = useMemo(
    () => zfbTotal?.totalExpense ?? zfbRows.reduce((sum, r) => sum + (r.totalExpense || 0), 0),
    [zfbRows, zfbTotal],
  );
  // 明细行按「费用分类」分组排序（推广费用 → 平台费用 → 其他 → 未映射），组内保持接口原相对顺序。
  // rowSpan 合并要求相同费用分类的行连续，因此展示前先排序（仅影响明细表展示顺序，余额对账汇总不受影响）。
  const zfbDetailRows = useMemo(() => {
    const groupOrder: Record<string, number> = { 推广费用: 0, 平台费用: 1, 其他: 2, 空: 3 };
    // 兜底：映射之外的分类归为「空」，追加到末尾展示；其他/空时命中自定义业务映射
    const feeTypeOf = (row: FinanceZfbCostStatDetailItemVo) => resolveZfbRowMeta(row).feeType;
    return zfbRows
      .map((row, index) => ({ row, index }))
      .sort(
        (a, b) =>
          (groupOrder[feeTypeOf(a.row)] ?? 3) - (groupOrder[feeTypeOf(b.row)] ?? 3) ||
          a.index - b.index,
      )
      .map((it) => it.row);
  }, [zfbRows]);

  // 费用分类合并(rowSpan)元信息：各费用分类在排序后明细行中的首行索引与行数
  const zfbFeeTypeSpan = useMemo(() => {
    const count: Record<string, number> = {};
    const firstIndex: Record<string, number> = {};
    zfbDetailRows.forEach((row, index) => {
      const feeType = resolveZfbRowMeta(row).feeType;
      if (firstIndex[feeType] === undefined) firstIndex[feeType] = index;
      count[feeType] = (count[feeType] || 0) + 1;
    });
    return { count, firstIndex };
  }, [zfbDetailRows]);

  // 支付宝余额对账（顶部汇总表）：本期收款 / 提现 / 结息 / 本期费用
  //   按「账单明细汇总 rows 的分类」归类：
  //     本期收款 = "收款" 分类的收入金额 + 支出金额
  //     提现     = "提现" 分类的收入金额 + 支出金额
  //     结息     = "结息" 分类的收入金额 + 支出金额
  //     本期费用 = 移除 收款 / 提现 / 结息 后，其余分类的收入金额 + 支出金额 之和
  //   期末余额 / 上月余额 = 各渠道月账单的 endingBalance / beginningBalance
  //   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
  //   校验     = 计算余额 - 期末余额
  const zfbSummary = useMemo(() => {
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
    zfbRows.forEach((r) => {
      const val = sumOf(r);
      // 对方账号可能很长（如「支付宝（杭州）数字服务技术有限公司(xxx@xxx.com)」），
      // 只保留括号里的邮箱 / 账号主体，便于在窄面板里辨认
      const shortenAccount = (code?: string) => {
        if (!code) return '';
        const m = code.match(/\(([^)]+)\)/);
        return m ? m[1] : code;
      };
      const account = shortenAccount(r.accountCode);
      const label = account ? `${r.category || '-'}（${account}）` : r.category || '-';
      if (r.category === '收款') {
        collection += val;
        collectionItems.push({ label, value: val });
      } else if (r.category === '提现') {
        withdraw += val;
        withdrawItems.push({ label, value: val });
      } else if (r.category === '结息') {
        interest += val;
        interestItems.push({ label, value: val });
      } else {
        expense += val;
        expenseItems.push({ label, value: val });
      }
    });

    // 数据库取数规则优先；未配置时回退上方默认逻辑
    const candidates = buildZfbFormulaCandidates(zfbRows);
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
      platform: '支付宝',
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
  }, [zfbRows, currentYearMonth, currentShopName, beginningBalance, endingBalance, formulaRules]);

  // 明细行是否参与当前高亮的汇总项：
  //   本期收款 = 分类=收款；本期费用 = 其余分类（排除提现 / 结息）
  //   即使金额为 0 也参与高亮
  const rowInContribution = (row: FinanceZfbCostStatDetailItemVo) => {
    if (!activeContribution) return false;
    if (activeContribution === 'currentCollection') return row.category === '收款';
    return row.category !== '收款' && row.category !== '提现' && row.category !== '结息';
  };

  const formulaCellOf = (record: FinanceZfbCostStatDetailItemVo, yCoord: string) => {
    const meta = resolveZfbRowMeta(record);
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
    const cat = record.category;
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
        const feeType = resolveZfbRowMeta(record).feeType;
        const isFirst = zfbFeeTypeSpan.firstIndex[feeType] === index;
        return {
          children: <span style={{ fontSize: 12, fontWeight: 'bold' }}>{feeType}</span>,
          props: { rowSpan: isFirst ? zfbFeeTypeSpan.count[feeType] : 0 },
        };
      },
    },
    {
      title: '分类',
      dataIndex: 'category',
      key: 'category',
      width: 180,
      render: (_: unknown, record: FinanceZfbCostStatDetailItemVo) =>
        resolveZfbRowMeta(record).category,
    },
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
                { label: '平台', value: null, source: <>固定「支付宝」</> },
                {
                  label: '账户名称',
                  value: null,
                  source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                },
                {
                  label: '期末余额',
                  value: zfbSummary.endBalance,
                  source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                },
                {
                  label: '上月余额',
                  value: zfbSummary.lastMonthBalance,
                  source: <>同上，取「各渠道月账单」的期初余额</>,
                },
                {
                  label: '本期收款',
                  value: zfbSummary.currentCollection,
                  source: <>「账单明细汇总」中「分类」=收款 的各行，行金额 = 收入金额 + 支出金额</>,
                },
                {
                  label: '本期费用',
                  value: zfbSummary.currentExpense,
                  source: (
                    <>
                      见下方拆解：「账单明细汇总」中「分类」不是收款/提现/结息 的各行，行金额 =
                      收入金额 + 支出金额
                    </>
                  ),
                },
                {
                  label: '提现',
                  value: zfbSummary.withdraw,
                  source: <>「账单明细汇总」中「分类」=提现 的各行金额之和</>,
                },
                {
                  label: '结息',
                  value: zfbSummary.interest,
                  source: <>「账单明细汇总」中「分类」=结息 的各行金额之和</>,
                },
                {
                  label: '计算余额',
                  value: zfbSummary.calculatedBalance,
                  bold: true,
                  source: <>上月余额 + 本期收款 + 本期费用 + 提现 + 结息（见下方式子）</>,
                },
                {
                  label: '校验',
                  value: zfbSummary.checkDiff,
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
                      items: zfbSummary.collectionItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: zfbSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                    {
                      title: '二、本期费用：明细表「分类」不是收款/提现/结息 的各行',
                      items: zfbSummary.expenseItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: zfbSummary.currentExpense,
                      subtotalLabel: '= 余额对账「本期费用」',
                    },
                    {
                      title: '三、提现明细',
                      items: zfbSummary.withdrawItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: zfbSummary.withdraw,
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
                  <div>· 注意：分类=收款 的行里也可能有负数支出，要一起加。</div>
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
              <PromotionFeeLogicNote
                promotionName="按账户名称展示"
                extra="推广费块单独看，不参与上方余额对账。"
              />
              <li>
                <strong>附：费用分类映射（只影响明细表分组，不影响校验）</strong>
                <LogicMappingTable
                  title="分类 → 费用分类映射表"
                  columns={['费用分类', '明细表「分类」']}
                  rows={ZFB_FEE_TYPE_GROUPS.flatMap((group) =>
                    group.categories.map((cat) => [group.feeType, cat]),
                  )}
                />
              </li>
            </ul>
          }
        >
          {/* 支付宝余额对账（顶部汇总表，逻辑与抖音一致） */}
          <div className="stat-section-title">支付宝余额对账</div>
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
                width: 150,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>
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
            dataSource={statModalVisible ? [zfbSummary] : []}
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
                      items: zfbSummary.collectionItems,
                      subtotal: zfbSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                  ]
                : activeContribution === 'currentExpense'
                  ? [
                      {
                        title: '账单明细汇总：分类不是收款/提现/结息 的各行（收入金额 + 支出金额）',
                        items: zfbSummary.expenseItems,
                        subtotal: zfbSummary.currentExpense,
                        subtotalLabel: '= 余额对账「本期费用」',
                      },
                    ]
                  : []
            }
            total={
              activeContribution === 'currentCollection'
                ? zfbSummary.currentCollection
                : activeContribution === 'currentExpense'
                  ? zfbSummary.currentExpense
                  : null
            }
            onClose={() => setActiveContribution(null)}
          />

          {/* 各平台推广费（infoName 不为 null 的行；无数据时整块不渲染） */}
          <PromotionFeeBlock
            groups={promotionGroups}
            yearMonth={currentYearMonth}
            platform="天猫"
            showAccountName
            shopName={currentShopName}
            className="stat-table-compact"
            loading={promotionLoading}
          />

          <div className="stat-section-title" style={{ justifyContent: 'space-between' }}>
            <span>账单明细汇总</span>
            <FormulaEditToolbar
              editingKind={formulaEditing.editingKind}
              saving={formulaEditing.saving}
              disabled={statLoading || !zfbDetailRows.length}
              onBegin={formulaEditing.beginEdit}
              onCancel={formulaEditing.cancelEdit}
              onSave={formulaEditing.save}
            />
          </div>
          <Table
            className="stat-table-compact"
            columns={detailColumns}
            dataSource={statModalVisible ? zfbDetailRows : []}
            rowKey={(record, index) => `${record.category}-${record.accountCode}-${index}`}
            loading={statLoading}
            size="small"
            style={{ fontSize: 12 }}
            scroll={{ x: 'max-content' }}
            pagination={false}
            summary={
              zfbRows.length > 0
                ? () => (
                    <Table.Summary.Row>
                      <Table.Summary.Cell index={0} />
                      <Table.Summary.Cell index={1} align="left">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {zfbTotal?.category || '总计'}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={2} align="left">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {zfbTotal?.accountCode || ''}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={3} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {zfbIncomeTotal.toFixed(2)}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={4} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {zfbExpenseTotal.toFixed(2)}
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

export default ZfbExtendCostBase;
