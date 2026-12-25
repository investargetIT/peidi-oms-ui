import React, { useEffect, useMemo, useState } from 'react';
import { Tooltip, Button, Input, Select, Table, Space, Modal, message, DatePicker } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ChannelExtendCostApi, {
  type PageRequest,
  type FinanceChannelExtendCostItemVo,
  type FinanceXhsCostStatItemVo,
  type ShopVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import { resolveCustomFeeClassification } from '../common/customFeeMapping';
import {
  evaluateFormulaCandidates,
  formulaRuleMatchesCell,
  loadChannelFormulaRules,
  type ChannelFormulaRules,
} from '../common/formulaCells';
import { useFormulaCellEditing } from '../common/useFormulaCellEditing';
import FormulaEditToolbar from '../shared/FormulaEditToolbar';
import { buildXhsFormulaCandidates, buildXhsRows } from './batchStatBuilder';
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
  LogicBalanceSource,
} from '../shared/LogicInfoModal';

export interface XhsExtendCostBaseProps {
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

// 小红书费用统计项的分类归属：固定两种——「平台费用」「其他」
// 规则：计佣基数 / 提现 → 其他；其余（赔付薯券 / 买手佣金 / 运费宝 / 平台佣金等）→ 平台费用
const XHS_CATEGORY_ORDER = ['平台费用', '其他'];
const getXhsCategory = (name: string | undefined) =>
  name === '计佣基数' || name === '提现' ? '其他' : '平台费用';

const XhsExtendCostBase: React.FC<XhsExtendCostBaseProps> = ({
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
  const [xhsStatData, setXhsStatData] = useState<FinanceXhsCostStatItemVo[]>([]);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentYearMonth, setCurrentYearMonth] = useState<string>('');
  // 余额对账（与抖音 / 共享 Base 一致）：
  //   endingBalance = 本月期末余额；beginningBalance = 上月余额（本月期初）
  // 余额：取各渠道月账单的 beginningBalance / endingBalance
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

  const openStatModal = async (record: FinanceChannelExtendCostItemVo) => {
    const wdtName = record.wdtName;
    const yearMonth = record.yearMonth;
    const shopId = record.shopId;
    const title = `${displayShopName(wdtName) || ''} ${yearMonth} 小红书费用统计`;
    setStatModalTitle(title);
    setXhsStatData([]);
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
      if (shopId === undefined || shopId === null) {
        message.error('该店铺没有 ID，无法查询');
        return;
      }
      if (!yearMonth) {
        message.error('缺少月份信息');
        return;
      }

      // —— 明细：新接口 /xhs-cost-stat + 数据库取数规则 ——
      const [statRes, rules] = await Promise.all([
        ChannelExtendCostApi.getXhsCostStat({ shopId, yearMonth }),
        loadChannelFormulaRules(channel),
      ]);
      if (statRes.code !== 200) {
        message.error(typeof statRes.data === 'string' ? statRes.data : '获取统计数据失败');
        return;
      }
      setFormulaRules(rules || {});
      setXhsStatData(statRes.data || []);

      // —— 余额对账：取「各渠道月账单」的期初（上月余额）/ 期末余额 ——
      const balances = await fetchBillBalances({
        yearMonth,
        channel,
        shopId,
        financeBillConfigId: record.financeBillConfigId,
      });
      setBeginningBalance(balances.beginningBalance);
      setEndingBalance(balances.endingBalance);
    } catch (error) {
      console.error('获取小红书费用统计数据失败:', error);
      message.error('获取小红书费用统计数据失败');
    } finally {
      setStatLoading(false);
    }
  };

  // 小红书余额对账 / 汇总：
  //   本期收款 = 收入列之和（type 为「收入」的各项之和，value 为正）
  //   本期费用 = 支出列之和（type 为「支出」的各项之和，保留负号）
  //   提现     = 接口返回的「提现」项原值（保留正负号）；
  //              提现不并入本期收款 / 本期费用，避免与提现列重复计算
  //   期末/上月余额 = 各渠道月账单的 endingBalance / beginningBalance
  //   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
  //   校验     = 计算余额 - 期末余额
  const xhsSummary = useMemo(() => {
    let incomeAll = 0; // 明细表收入列之和（含提现，供合计行使用）
    let expenseAll = 0; // 明细表支出列之和（含提现，保留负号）
    let withdraw = 0; // 提现：取「提现」项原值（保留正负号）
    // 逐项拆解（说明面板展示用，不影响计算）
    const incomeItems: { label: string; value: number }[] = [];
    const expenseItems: { label: string; value: number }[] = [];
    xhsStatData.forEach((it) => {
      const v = typeof it.value === 'number' ? it.value : 0;
      if (it.name === '提现') {
        withdraw = v;
      }
      if (it.type === '收入') {
        incomeAll += v;
        if (it.name !== '提现') {
          incomeItems.push({ label: `${it.name || '-'}（收入列）`, value: v });
        }
      } else {
        expenseAll += v;
        if (it.name !== '提现') {
          expenseItems.push({ label: `${it.name || '-'}（支出列）`, value: v });
        }
      }
    });
    // 余额对账的本期收款 / 本期费用不含提现（提现单独一列），避免重复计算
    const withdrawInIncome = xhsStatData.find((it) => it.name === '提现' && it.type === '收入');
    const withdrawInExpense = xhsStatData.find((it) => it.name === '提现' && it.type !== '收入');
    const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
    const lastMonthBalance = safeNum(beginningBalance);
    const endBalance = safeNum(endingBalance);
    let currentCollection = incomeAll - (withdrawInIncome ? withdraw : 0);
    let currentExpense = expenseAll - (withdrawInExpense ? withdraw : 0);
    // 数据库取数规则优先；未配置时回退上方默认逻辑
    const formulaCandidates = buildXhsFormulaCandidates(buildXhsRows(xhsStatData));
    const collectionEval = evaluateFormulaCandidates(
      formulaRules.currentCollection,
      formulaCandidates,
    );
    const expenseEval = evaluateFormulaCandidates(formulaRules.currentExpense, formulaCandidates);
    if (collectionEval.matched) {
      currentCollection = collectionEval.total;
      incomeItems.length = 0;
      collectionEval.items.forEach((it) => incomeItems.push({ label: it.label, value: it.value }));
    }
    if (expenseEval.matched) {
      currentExpense = expenseEval.total;
      expenseItems.length = 0;
      expenseEval.items.forEach((it) => expenseItems.push({ label: it.label, value: it.value }));
    }
    const interest = 0; // 结息固定 0
    const calculatedBalance =
      lastMonthBalance + currentCollection + currentExpense + withdraw + interest;
    const checkDiff = calculatedBalance - endBalance;

    return {
      billMonth: currentYearMonth,
      accountName: currentShopName,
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
      incomeItems,
      expenseItems,
    };
  }, [xhsStatData, beginningBalance, endingBalance, currentYearMonth, currentShopName, formulaRules]);

  const xhsFormulaCellOf = (record: any, yCoord: '收入' | '支出') => ({
    xCoord: [record.category, record.name, record.businessDesc || ''].join('/'),
    yCoord,
    businessDesc: record.businessDesc,
  });

  const xhsDefaultCellOf = (
    record: any,
    yCoord: '收入' | '支出',
    kind: 'currentCollection' | 'currentExpense' | null,
  ) => {
    if (!kind || record.businessDesc === '提现') return false;
    return (kind === 'currentCollection' && yCoord === '收入') ||
      (kind === 'currentExpense' && yCoord === '支出');
  };

  const xhsCellPropsOf = (record: any, yCoord: '收入' | '支出') => {
    const cell = xhsFormulaCellOf(record, yCoord);
    const isDefault = xhsDefaultCellOf(record, yCoord, formulaEditing.editingKind);
    let highlighted = false;
    if (formulaEditing.editingKind) {
      highlighted = isDefault || formulaEditing.isCellSelectedInEditing(cell);
    } else if (activeContribution) {
      const rules =
        activeContribution === 'currentCollection'
          ? formulaRules.currentCollection
          : formulaRules.currentExpense;
      const targetY = activeContribution === 'currentCollection' ? '收入' : '支出';
      if (yCoord === targetY) {
        highlighted =
          rules && rules.length > 0
            ? rules.some((r) => formulaRuleMatchesCell(r, cell))
            : record.businessDesc !== '提现';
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

  // 明细表行：把接口返回项映射为「分类 / 管报名称 / 收入 / 支出」。
  //   type 为「收入」→ 放进收入列；type 为「支出」→ 放进支出列（保留负号）。
  //   按分类聚合，分类顺序固定为 平台费用 / 其他（计佣基数 / 提现 → 其他）。
  const xhsStatRows = useMemo(() => {
    const byCat: Record<string, any[]> = {};
    xhsStatData.forEach((it) => {
      const rawCat = getXhsCategory(it.name);
      const v = typeof it.value === 'number' ? it.value : 0;
      // 展示名：计佣基数 →「其他（净收入）」，其余沿用接口返回 name
      const rawName = it.name === '计佣基数' ? '其他（净收入）' : it.name || '-';
      const custom = resolveCustomFeeClassification('小红书', rawCat, rawName, it.name);
      const cat = custom ? custom.firstLevel : rawCat;
      const displayName = custom ? custom.secondLevel : rawName;
      const row = {
        category: cat,
        name: displayName,
        businessDesc: it.name || '',
        income: it.type === '收入' ? v : 0,
        expense: it.type === '支出' ? v : 0,
      };
      (byCat[cat] = byCat[cat] || []).push(row);
    });
    const rows: any[] = [];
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
    return { rows, catCount, catFirstIndex };
  }, [xhsStatData]);

  useEffect(() => {
    fetchChannelData();
    fetchShops();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (onYearMonthChange && searchYearMonth) {
      onYearMonthChange(searchYearMonth.format('YYYY-MM'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          .stat-table-small tr td {
            padding: 4px 8px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            height: 28px !important;
            white-space: nowrap !important;
          }
          .stat-table-small tr th {
            padding: 6px 8px !important;
            font-size: 12px !important;
            line-height: 1.3 !important;
            white-space: nowrap !important;
          }
          .stat-table-small tr.xhs-stat-summary-row > td {
            background: #fafafa !important;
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
                { label: '平台', value: null, source: <>固定「小红书」</> },
                {
                  label: '账户名称',
                  value: null,
                  source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                },
                {
                  label: '期末余额',
                  value: xhsSummary.endBalance,
                  source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                },
                {
                  label: '上月余额',
                  value: xhsSummary.lastMonthBalance,
                  source: <>同上，取「各渠道月账单」的期初余额</>,
                },
                {
                  label: '本期收款',
                  value: xhsSummary.currentCollection,
                  source: <>「小红书费用统计」收入列各行之和（已剔除提现行）</>,
                },
                {
                  label: '本期费用',
                  value: xhsSummary.currentExpense,
                  source: <>见下方拆解：「小红书费用统计」支出列各行之和（已剔除提现行）</>,
                },
                {
                  label: '提现',
                  value: xhsSummary.withdraw,
                  source: <>明细表「提现」行金额，单独一列，不重复计入收款/费用</>,
                },
                { label: '结息', value: xhsSummary.interest, source: <>固定 0</> },
                {
                  label: '计算余额',
                  value: xhsSummary.calculatedBalance,
                  bold: true,
                  source: <>上月余额 + 本期收款 + 本期费用 + 提现 + 结息（见下方式子）</>,
                },
                {
                  label: '校验',
                  value: xhsSummary.checkDiff,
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
                      items: xhsSummary.incomeItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: xhsSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                    {
                      title: '二、本期费用：明细表支出列各行',
                      items: xhsSummary.expenseItems.map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: xhsSummary.currentExpense,
                      subtotalLabel: '= 余额对账「本期费用」',
                    },
                    {
                      title: '三、提现明细',
                      items: [
                        {
                          label: '提现（明细表「提现」行）',
                          value: xhsSummary.withdraw,
                        },
                      ],
                      subtotal: xhsSummary.withdraw,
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
                <strong>一、明细表怎么取数（看底部合计行）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    · 没有「提现」行时：本期收款 = 底部「合计」行的收入列；本期费用 =
                    支出列（保留负号，不要取绝对值）。
                  </div>
                  <div>
                    · 有「提现」行时：提现 =
                    该行金额（在收入列就加收入列，在支出列就加支出列）；再把它从收入列 /
                    支出列里扣掉，避免重复。
                  </div>
                  <div>· 结息固定 0。</div>
                </div>
              </li>
              <li>
                <strong>二、核对公式</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>收款 + 费用 + 提现 = 底部「合计」行的收入列 + 支出列。</div>
                  <div>计算余额 = 上月余额 + 收款 + 费用 + 提现；校验 = 计算余额 − 期末余额。</div>
                  <div>
                    余额缺失按 0 参与计算（页面显示 0.00）；|校验| &lt; 0.001 显示绿色 0.00。
                  </div>
                </div>
              </li>
            </ul>
          }
        >
          {/* 小红书余额对账（与抖音 / 共享 Base 的站内外推广费统计列一致） */}
          <div className="stat-section-title">小红书余额对账</div>
          <Table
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
                width: 80,
                align: 'right' as const,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '本期收款',
                dataIndex: 'currentCollection',
                key: 'currentCollection',
                width: 80,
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
                width: 80,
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
            dataSource={statModalVisible ? [xhsSummary] : []}
            rowKey="billMonth"
            size="small"
            className="stat-table-small"
            style={{ fontSize: 12, marginBottom: 16 }}
            pagination={false}
            scroll={{ x: 950 }}
          />

          <ContributionDetailPanel
            kind={activeContribution}
            groups={
              activeContribution === 'currentCollection'
                ? [
                    {
                      title: '小红书费用统计：收入列各行（已剔除提现行）',
                      items: xhsSummary.incomeItems,
                      subtotal: xhsSummary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                  ]
                : activeContribution === 'currentExpense'
                  ? [
                      {
                        title: '小红书费用统计：支出列各行（已剔除提现行）',
                        items: xhsSummary.expenseItems,
                        subtotal: xhsSummary.currentExpense,
                        subtotalLabel: '= 余额对账「本期费用」',
                      },
                    ]
                  : []
            }
            total={
              activeContribution === 'currentCollection'
                ? xhsSummary.currentCollection
                : activeContribution === 'currentExpense'
                  ? xhsSummary.currentExpense
                  : null
            }
            onClose={() => setActiveContribution(null)}
          />

          <div className="stat-section-title" style={{ justifyContent: 'space-between' }}>
            <span>
              小红书费用统计
              {xhsStatData.length > 0 && (
                <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
                  （共 {xhsStatData.length} 项，最下面一行【合计】为收入 / 支出总和）
                </span>
              )}
            </span>
            <FormulaEditToolbar
              editingKind={formulaEditing.editingKind}
              saving={formulaEditing.saving}
              disabled={statLoading || !xhsStatRows.rows.length}
              onBegin={formulaEditing.beginEdit}
              onCancel={formulaEditing.cancelEdit}
              onSave={formulaEditing.save}
            />
          </div>
          <Table
            columns={[
              // 分类：合并单元格（平台费用 / 其他）
              {
                title: '分类',
                dataIndex: 'category',
                key: 'category',
                width: 110,
                fixed: 'left' as const,
                render: (_: any, record: any, index: number) => {
                  const isFirst = xhsStatRows.catFirstIndex[record.category] === index;
                  return {
                    children: (
                      <span style={{ fontSize: 12, fontWeight: 'bold' }}>{record.category}</span>
                    ),
                    props: {
                      rowSpan: isFirst ? xhsStatRows.catCount[record.category] : 0,
                    },
                  };
                },
              },
              {
                title: '管报名称',
                dataIndex: 'name',
                key: 'name',
                fixed: 'left' as const,
                width: 160,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{text}</span>
                ),
              },
              {
                title: '收入',
                dataIndex: 'income',
                key: 'income',
                width: 120,
                align: 'right' as const,
                onCell: (record: any) => xhsCellPropsOf(record, '收入'),
                render: (value: number) => {
                  const v = typeof value === 'number' ? value : 0;
                  return (
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 'bold',
                        color: v > 0 ? '#389e0d' : 'inherit',
                      }}
                    >
                      {v === 0 ? '0.00' : v.toFixed(2)}
                    </span>
                  );
                },
              },
              {
                title: '支出',
                dataIndex: 'expense',
                key: 'expense',
                width: 120,
                align: 'right' as const,
                onCell: (record: any) => xhsCellPropsOf(record, '支出'),
                render: (value: number) => {
                  const v = typeof value === 'number' ? value : 0;
                  return (
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 'bold',
                        color: v < 0 ? '#cf1322' : 'inherit',
                      }}
                    >
                      {v === 0 ? '0.00' : v.toFixed(2)}
                    </span>
                  );
                },
              },
            ]}
            dataSource={statModalVisible ? xhsStatRows.rows : []}
            rowKey={(record, index) => `${record.name}-${index}`}
            loading={statLoading}
            size="small"
            className="stat-table-small"
            pagination={false}
            scroll={{ x: 510 }}
            summary={
              xhsStatRows.rows.length > 0
                ? () => (
                    <Table.Summary.Row className="xhs-stat-summary-row">
                      <Table.Summary.Cell index={0} colSpan={2}>
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>合计</span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={2} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {xhsSummary.income.toFixed(2)}
                        </span>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={3} align="right">
                        <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                          {xhsSummary.expense.toFixed(2)}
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

export default XhsExtendCostBase;
