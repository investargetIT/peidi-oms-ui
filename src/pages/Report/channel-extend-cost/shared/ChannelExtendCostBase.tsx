import React, { useEffect, useMemo, useState } from 'react';
import { Tooltip, Button, Input, Select, Table, Space, Modal, message, DatePicker } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ChannelExtendCostApi, {
  type PageRequest,
  type FinanceChannelExtendCostItemVo,
  type FinanceCostCategoryStatVo,
  type FinanceFeeFormulaCell,
  type ShopVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import { fetchBillBalances } from './billBalanceFetcher';
import { summaryGroups } from '../common/businessCodes';
import { buildStatResult } from '../common/statBuilder';
import {
  applyFormulaCellToggle,
  buildFormulaXCoord,
  dedupeFormulaCellRules,
  isFormulaEditableY,
  isRecordCellSelected,
  loadChannelFormulaRules,
  FORMULA_Y_CALCULATE,
  FORMULA_Y_TOTAL_EXPENSE,
  FORMULA_Y_TOTAL_INCOME,
} from '../common/formulaCells';
import PromotionFeeBlock from './PromotionFeeBlock';
import {
  ContributionAmount,
  ContributionDetailPanel,
  CONTRIBUTION_CELL_CLASS,
  CONTRIBUTION_KIND_LABEL,
  type ContributionKind,
} from './ContributionHighlight';
import {
  LogicInfoSplitLayout,
  ModalTitleWithLogic,
  LogicBreakdown,
  LogicBalanceSource,
} from './LogicInfoModal';
import PromotionFeeLogicNote from './PromotionFeeLogicNote';

export interface ChannelExtendCostBaseProps {
  /**
   * 渠道名称（拼多多/天猫/抖音/京东...）
   * 会作为 channel 参数透传给后端 /oms/finance/channel-extend-cost/group/page
   */
  channel: string;
  /**
   * 操作区右侧追加的额外按钮（如拼多多的「导出当前选中月份的所有店铺统计费用」）。
   * 不传则不渲染。
   */
  extraActions?: React.ReactNode;
  /**
   * 搜索栏的「年月」变化时回调，格式 yyyy-MM。
   * 用于让外层组件（如 PddExtendCostPanel）拿到当前选中的月份，
   * 配合「批量导出」按钮使用。
   */
  onYearMonthChange?: (yearMonth: string) => void;
  /**
   * 自定义「费用统计」点击行为。
   * 子渠道（如京东）如果要走自己的统计接口，可以传这个回调。
   * 返回 true 表示已处理，Base 不再弹默认的「站内外推广费统计」弹窗；
   * 返回 false / undefined 则继续走 Base 默认逻辑。
   */
  onCustomStatClick?: (params: {
    wdtName: string | undefined;
    yearMonth: string | undefined;
    shopId: number | undefined;
    channel: string | undefined;
  }) => boolean | void;
}

/**
 * 渠道推广费用 - 通用 Base 组件
 *
 * 4 个渠道（拼多多 / 天猫 / 抖音 / 京东）当前共用这一份实现。
 * 后续如果发现某个渠道有独立的差异（比如 feeCategories 不同、汇总逻辑不同等），
 * 可以在该渠道目录下 fork 一份自己的 panel 实现，不影响其他渠道。
 */
const ChannelExtendCostBase: React.FC<ChannelExtendCostBaseProps> = ({
  channel,
  extraActions,
  onYearMonthChange,
  onCustomStatClick,
}) => {
  // ============ 状态 ============
  const [channelLoading, setChannelLoading] = useState(false);
  const [channelDataSource, setChannelDataSource] = useState<FinanceChannelExtendCostItemVo[]>([]);
  const [channelPagination, setChannelPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [shopList, setShopList] = useState<ShopVo[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);

  // 费用分类统计弹窗状态
  const [statModalVisible, setStatModalVisible] = useState(false);
  const [logicVisible, setLogicVisible] = useState(false);
  const [statModalTitle, setStatModalTitle] = useState('');
  const [statLoading, setStatLoading] = useState(false);
  const [statDataSource, setStatDataSource] = useState<FinanceCostCategoryStatVo[]>([]);
  const [beginningBalance, setBeginningBalance] = useState<number | null>(null);
  const [endingBalance, setEndingBalance] = useState<number | null>(null);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentYearMonth, setCurrentYearMonth] = useState<string>('');
  const [currentChannel, setCurrentChannel] = useState<string>('');
  // 当前点击高亮的汇总项（本期收款 / 本期费用）
  const [activeContribution, setActiveContribution] = useState<ContributionKind | null>(null);
  const toggleContribution = (kind: ContributionKind) =>
    setActiveContribution((prev) => (prev === kind ? null : kind));
  // 后端维护的「本期费用 / 本期收款」取数单元格（数据库驱动）
  const [formulaCells, setFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [collectionFormulaCells, setCollectionFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  // 编辑本期费用 / 本期收款：点击明细表金额格选择/取消，保存后写入后端
  const [editingFormulaType, setEditingFormulaType] = useState<ContributionKind | null>(null);
  const [editingFormulaCells, setEditingFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [savingFormula, setSavingFormula] = useState(false);

  // 搜索条件 - 渠道由父级 Tab 决定（channel prop），不再作为搜索项
  const [searchAccountType, setSearchAccountType] = useState<string>('');
  const [searchShopId, setSearchShopId] = useState<number | undefined>(undefined);
  const [searchYearMonth, setSearchYearMonth] = useState<Dayjs | null>(
    dayjs().subtract(1, 'month'),
  );

  // ============ 数据获取 ============
  // 获取店铺列表（按当前渠道过滤）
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

  // 渠道推广费用分页查询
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

  // 打开费用分类统计弹窗
  // 余额获取：统一取「各渠道月账单」的期初（beginningBalance）/ 期末（endingBalance）；
  // getCostCategoryStat 只用于本期收款 / 本期费用 / 提现等明细汇总。
  const openStatModal = async (record: FinanceChannelExtendCostItemVo) => {
    const wdtName = record.wdtName;
    const yearMonth = record.yearMonth;
    const shopId = record.shopId;
    const ch = record.channel;
    const title = `${displayShopName(wdtName) || ''} ${yearMonth} 站内外推广费统计`;
    setStatModalTitle(title);
    setStatDataSource([]);
    setBeginningBalance(null);
    setEndingBalance(null);
    setCurrentShopName(displayShopName(wdtName) || '');
    setCurrentYearMonth(yearMonth || '');
    setCurrentChannel(ch || '');
    setActiveContribution(null);
    setFormulaCells([]);
    setCollectionFormulaCells([]);
    setEditingFormulaType(null);
    setEditingFormulaCells([]);
    setStatModalVisible(true);
    setStatLoading(true);
    try {
      const [statRes, formulaRules] = await Promise.all([
        ChannelExtendCostApi.getCostCategoryStat({
          shopId: shopId!,
          yearMonth: yearMonth!,
          channel,
        }),
        loadChannelFormulaRules(channel),
      ]);

      if (statRes.code !== 200) {
        message.error('获取统计数据失败');
        return;
      }
      setFormulaCells(formulaRules.currentExpense || []);
      setCollectionFormulaCells(formulaRules.currentCollection || []);

      // 过滤掉旧接口内联的余额项（PDD_BALANCE / PDD_LAST_BALANCE），余额改由月账单接口提供
      const detailData = (statRes.data || []).filter(
        (it) => it.businessCode !== 'PDD_BALANCE' && it.businessCode !== 'PDD_LAST_BALANCE',
      );

      // —— 余额对账：取「各渠道月账单」的期初（上月余额）/ 期末余额 ——
      const balances = await fetchBillBalances({
        yearMonth,
        channel,
        shopId,
        financeBillConfigId: record.financeBillConfigId,
      });
      setBeginningBalance(balances.beginningBalance);
      setEndingBalance(balances.endingBalance);
      setStatDataSource(detailData);
    } catch (error) {
      console.error('获取统计数据失败:', error);
      message.error('获取统计数据失败');
    } finally {
      setStatLoading(false);
    }
  };

  // 把后端 3 个接口的原始数据组装成「汇总 + 排序后明细」，
  // 弹窗和「批量导出 Excel」共用此结果，保证两边展示完全一致。
  const statResult = useMemo(
    () =>
      buildStatResult({
        statData: statDataSource,
        beginningBalance,
        endingBalance,
        yearMonth: currentYearMonth,
        channel: currentChannel,
        shopName: currentShopName,
        formulaCells,
        collectionFormulaCells,
      }),
    [
      statDataSource,
      beginningBalance,
      endingBalance,
      currentYearMonth,
      currentChannel,
      currentShopName,
      formulaCells,
      collectionFormulaCells,
    ],
  );

  // ============ 本期收款 / 本期费用取数逻辑编辑 ============
  const beginEdit = (kind: ContributionKind) => {
    const source = kind === 'currentCollection' ? collectionFormulaCells : formulaCells;
    let rules: any[] = source.map((it) => ({ ...it }));
    const groupIndex = kind === 'currentCollection' ? 0 : 1;
    const hasDefaultRule = rules.some(
      (r) => r.businessCode && summaryGroups[groupIndex].codes.includes(r.businessCode),
    );
    if (!hasDefaultRule) {
      rules = [
        ...rules,
        ...summaryGroups[groupIndex].codes.map((code) => ({
          channel,
          formulaType: kind,
          xCoord: `其他/其他/业务编码${code}`,
          yCoord: FORMULA_Y_CALCULATE,
          businessCode: code,
        })),
      ];
    }
    setEditingFormulaCells(dedupeFormulaCellRules(rules));
    setEditingFormulaType(kind);
  };

  const cancelEdit = () => {
    setEditingFormulaType(null);
    setEditingFormulaCells([]);
  };

  const defaultCellOf = (record: any, yCoord: string, kind: ContributionKind | null) => {
    if (!kind || yCoord !== FORMULA_Y_CALCULATE) return false;
    const groupIndex = kind === 'currentCollection' ? 0 : 1;
    return summaryGroups[groupIndex].codes.includes(record?.businessCode);
  };

  const toggleFormulaCell = (record: any, yCoord: string) => {
    if (!editingFormulaType || !isFormulaEditableY(yCoord)) return;
    const xCoord = buildFormulaXCoord(record);
    if (!xCoord) return;
    const editingKind = editingFormulaType;
    setEditingFormulaCells((prev) =>
      applyFormulaCellToggle({
        rules: prev,
        channel,
        formulaType: editingKind,
        cell: {
          xCoord,
          yCoord,
          businessCode: record.businessCode,
          businessDesc: record.businessDesc,
        },
      }),
    );
  };

  const saveFormulaCells = async () => {
    if (!editingFormulaType) return;
    const editingKind = editingFormulaType;
    setSavingFormula(true);
    try {
      const res = await ChannelExtendCostApi.saveFeeFormulaCells({
        channel,
        formulaType: editingKind,
        items: dedupeFormulaCellRules(editingFormulaCells).map((it) => ({
          xCoord: it.xCoord,
          yCoord: it.yCoord,
          businessCode: it.businessCode || undefined,
          businessDesc: it.businessDesc || undefined,
        })),
      });
      if (res && res.code === 200) {
        const saved = Array.isArray(res.data) ? res.data : [];
        if (editingKind === 'currentCollection') {
          setCollectionFormulaCells(saved);
        } else {
          setFormulaCells(saved);
        }
        setEditingFormulaType(null);
        setEditingFormulaCells([]);
        message.success(`${CONTRIBUTION_KIND_LABEL[editingKind]}计算逻辑已保存`);
      } else {
        message.error(res?.msg || '保存失败');
      }
    } catch (e) {
      console.error(`保存${CONTRIBUTION_KIND_LABEL[editingKind]}计算逻辑失败:`, e);
      message.error('保存失败，请稍后重试');
    } finally {
      setSavingFormula(false);
    }
  };

  const cellHighlightedOf = (record: any, yCoord: string) => {
    if (editingFormulaType) {
      return isRecordCellSelected(record, yCoord, editingFormulaCells);
    }
    if (activeContribution === 'currentExpense') {
      if (formulaCells.length > 0) {
        const hasDefaultRule = formulaCells.some(
          (r) => r.businessCode && summaryGroups[1].codes.includes(r.businessCode),
        );
        return (
          isRecordCellSelected(record, yCoord, formulaCells) ||
          (!hasDefaultRule && defaultCellOf(record, yCoord, 'currentExpense'))
        );
      }
      return defaultCellOf(record, yCoord, 'currentExpense');
    }
    if (activeContribution === 'currentCollection') {
      if (collectionFormulaCells.length > 0) {
        const hasDefaultRule = collectionFormulaCells.some(
          (r) => r.businessCode && summaryGroups[0].codes.includes(r.businessCode),
        );
        return (
          isRecordCellSelected(record, yCoord, collectionFormulaCells) ||
          (!hasDefaultRule && defaultCellOf(record, yCoord, 'currentCollection'))
        );
      }
      return defaultCellOf(record, yCoord, 'currentCollection');
    }
    return false;
  };

  const amountCellPropsOf = (record: any, yCoord: string) => {
    const highlighted = cellHighlightedOf(record, yCoord);
    const editingLabel = editingFormulaType ? CONTRIBUTION_KIND_LABEL[editingFormulaType] : '';
    const editable = !!editingFormulaType && isFormulaEditableY(yCoord);
    const classes = [highlighted ? CONTRIBUTION_CELL_CLASS : '', editable ? 'stat-formula-edit-cell' : '']
      .filter(Boolean)
      .join(' ');
    return {
      className: classes || undefined,
      onClick: editable ? () => toggleFormulaCell(record, yCoord) : undefined,
      title: editable
        ? `点击选择/取消该金额格（计入${editingLabel}）`
        : undefined,
    };
  };

  // 初始化加载（每个 tab 切换时都会重新挂载，因此 mount 时拉一次即可）
  useEffect(() => {
    fetchChannelData();
    fetchShops();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 通知外层当前选中的年月（用于批量导出按钮显示当前月份）
  useEffect(() => {
    if (onYearMonthChange && searchYearMonth) {
      onYearMonthChange(searchYearMonth.format('YYYY-MM'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchYearMonth]);

  // ============ 表格列定义 ============
  // 主表 - 扁平结构：每个 (店铺, 年月) 一行
  // 后端 /oms/finance/channel-extend-cost/group/page 新版返回扁平结构，
  // 不再需要店铺内嵌 monthGroups 展开，年月直接作为一列。
  // 主表不展示余额，余额由费用统计弹窗走老的 /query 接口单独取。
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

  // ============ 搜索 ============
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

  // ============ 渲染 ============
  return (
    <>
      {/* 搜索栏 */}
      <div style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {/* 店铺 */}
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

          {/* 年月 */}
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

          {/* 账务类型 */}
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

          {/* 操作按钮 */}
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

      {/* 表格 - 扁平结构，每个 (店铺, 年月) 一行 */}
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

      {/* 费用分类统计弹窗 */}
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
          setFormulaCells([]);
          setCollectionFormulaCells([]);
          setEditingFormulaType(null);
          setEditingFormulaCells([]);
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
            line-height: 1.3 !important;
            height: 28px !important;
            white-space: nowrap !important;
          }
          .stat-table-small tr th {
            padding: 6px 8px !important;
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
                { label: '平台', value: null, source: <>固定「拼多多」</> },
                {
                  label: '账户名称',
                  value: null,
                  source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                },
                {
                  label: '期末余额',
                  value: statResult.summary.endBalance,
                  source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                },
                {
                  label: '上月余额',
                  value: statResult.summary.lastMonthBalance,
                  source: <>同上，取「各渠道月账单」的期初余额</>,
                },
                {
                  label: '本期收款',
                  value: statResult.summary.currentCollection,
                  source: <>明细表浅绿色行（收款类业务编码）的「计算结果」相加</>,
                },
                {
                  label: '本期费用',
                  value: statResult.summary.currentExpense,
                  source: (
                    <>见下方拆解：明细表浅橙色行（扣款类业务编码）的「计算结果」相加 + 自定义维护的取数单元格</>
                  ),
                },
                {
                  label: '提现',
                  value: statResult.summary.withdraw,
                  source: <>明细表浅蓝色行（提现类业务编码）的「计算结果」相加</>,
                },
                { label: '结息', value: statResult.summary.interest, source: <>固定 0</> },
                {
                  label: '计算余额',
                  value: statResult.summary.calculatedBalance,
                  bold: true,
                  source: <>上月余额 + 本期收款 + 本期费用 + 提现 + 结息（见下方式子）</>,
                },
                {
                  label: '校验',
                  value: statResult.summary.checkDiff,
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
                      items: (statResult.summary.breakdown?.collection || []).map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statResult.summary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                    {
                      title: '二、本期费用：明细表浅橙色行的「计算结果」+ 自定义取数单元格',
                      items: (statResult.summary.breakdown?.expense || []).map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statResult.summary.currentExpense,
                      subtotalLabel: '= 余额对账「本期费用」',
                    },
                    {
                      title: '三、提现明细',
                      items: (statResult.summary.breakdown?.withdraw || []).map((it) => ({
                        label: it.label,
                        value: it.value,
                      })),
                      subtotal: statResult.summary.withdraw,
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
                <strong>一、明细表怎么取数（看行底色 + 「计算结果」列）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>· 浅绿色行 = 收款：本期收款 = 所有浅绿行「计算结果」相加。</div>
                  <div>
                    · 浅橙色行 = 扣款：本期费用 =
                    所有浅橙行「计算结果」相加（通常是负数，保留负号，不要取绝对值）。
                  </div>
                  <div>
                    · 明细表右上角「编辑本期费用 / 编辑本期收款」：点击金额格（计算结果 / 收入金额 / 支出金额）选择或取消，
                    点「保存」后写入后端；自定义金额格会额外计入本期费用。
                  </div>
                  <div>· 浅蓝色行 = 提现：提现 = 所有浅蓝行「计算结果」相加。</div>
                  <div>· 白色/无色行（含「上月期末余额」「期末余额」历史余额行）不参与对账。</div>
                  <div style={{ color: '#cf1322' }}>
                    不要用「收入金额合计 /
                    支出金额合计」列：它们按管报名称合并，口径与对账不同；对账只看「计算结果」。
                  </div>
                </div>
              </li>
              <li>
                <strong>二、核对公式</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>收款 + 费用 + 提现 = 三色行「计算结果」合计。</div>
                  <div>计算余额 = 上月余额 + 收款 + 费用 + 提现；校验 = 计算余额 − 期末余额。</div>
                  <div>
                    余额缺失按 0 参与计算（页面显示 0.00）；|校验| &lt; 0.001 显示绿色 0.00。
                  </div>
                </div>
              </li>
              <PromotionFeeLogicNote promotionName="推广费" />
            </ul>
          }
        >
          {/* 汇总表格 */}
          <div className="stat-section-title">余额对账</div>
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
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '上月余额',
                dataIndex: 'lastMonthBalance',
                key: 'lastMonthBalance',
                width: 80,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '本期收款',
                dataIndex: 'currentCollection',
                key: 'currentCollection',
                width: 80,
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
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '结息',
                dataIndex: 'interest',
                key: 'interest',
                width: 60,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '计算余额',
                dataIndex: 'calculatedBalance',
                key: 'calculatedBalance',
                width: 100,
                render: (value: number) => (
                  <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                ),
              },
              {
                title: '校验',
                dataIndex: 'checkDiff',
                key: 'checkDiff',
                width: 80,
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
            dataSource={statModalVisible ? [statResult.summary] : []}
            rowKey="billMonth"
            size="small"
            className="stat-table-small"
            style={{ fontSize: 12, marginBottom: 16 }}
            pagination={false}
            scroll={{ x: 1100 }}
          />

          <ContributionDetailPanel
            kind={activeContribution}
            groups={
              activeContribution === 'currentCollection'
                ? [
                    {
                      title: '明细表浅绿色行的「计算结果」',
                      items: statResult.summary.breakdown?.collection || [],
                      subtotal: statResult.summary.currentCollection,
                      subtotalLabel: '= 余额对账「本期收款」',
                    },
                  ]
                : activeContribution === 'currentExpense'
                  ? [
                      {
                        title: '明细表浅橙色行的「计算结果」+ 自定义取数单元格',
                        items: statResult.summary.breakdown?.expense || [],
                        subtotal: statResult.summary.currentExpense,
                        subtotalLabel: '= 余额对账「本期费用」',
                      },
                    ]
                  : []
            }
            hint={
              activeContribution === 'currentExpense'
                ? '可在「业务编码明细」右上角点击「编辑本期费用 / 编辑本期收款」，再点击金额格选择或取消，最后点保存。'
                : undefined
            }
            total={
              activeContribution === 'currentCollection'
                ? statResult.summary.currentCollection
                : activeContribution === 'currentExpense'
                  ? statResult.summary.currentExpense
                  : null
            }
            onClose={() => setActiveContribution(null)}
          />

          {/* 各平台推广费（后端 infoName 不为 null 的行；无数据时整块不渲染） */}
          <PromotionFeeBlock
            groups={statResult.promotionGroups}
            yearMonth={currentYearMonth}
            platform={currentChannel || channel}
            className="stat-table-small"
            loading={statLoading}
          />

          <div className="stat-section-title">
            <span style={{ marginRight: 'auto' }}>业务编码明细</span>
            {editingFormulaType ? (
              <Space size={8} style={{ fontWeight: 'normal' }}>
                <span style={{ fontSize: 12, color: '#c41d7f' }}>
                  当前编辑：{CONTRIBUTION_KIND_LABEL[editingFormulaType]}；点击金额格选择/取消，选好后点保存（滑过不高亮）
                </span>
                <Button
                  type="primary"
                  size="small"
                  loading={savingFormula}
                  onClick={saveFormulaCells}
                >
                  保存
                </Button>
                <Button size="small" onClick={cancelEdit} disabled={savingFormula}>
                  取消
                </Button>
              </Space>
            ) : (
              <Space size={8} style={{ fontWeight: 'normal' }}>
                <Button
                  size="small"
                  disabled={statLoading || !statDataSource.length}
                  onClick={() => beginEdit('currentExpense')}
                >
                  编辑本期费用
                </Button>
                <Button
                  size="small"
                  disabled={statLoading || !statDataSource.length}
                  onClick={() => beginEdit('currentCollection')}
                >
                  编辑本期收款
                </Button>
              </Space>
            )}
          </div>

          {/* 业务编码明细表格 */}
          {(() => {
            const { detail, detailGroupMeta } = statResult;
            const { majorCount, majorFirstIndex, categoryCount, categoryFirstIndex } =
              detailGroupMeta;
            return (
              <Table
                columns={[
                  {
                    title: '分类',
                    dataIndex: 'feeMajorCategory',
                    key: 'feeMajorCategory',
                    width: 90,
                    render: (_: unknown, record: any, index: number) => {
                      const major = record.feeMajorCategory;
                      const isFirst = majorFirstIndex[major] === index;
                      return {
                        children: <span style={{ fontSize: 12, fontWeight: 'bold' }}>{major}</span>,
                        props: { rowSpan: isFirst ? majorCount[major] : 0 },
                      };
                    },
                  },
                  {
                    title: '管报名称',
                    dataIndex: 'feeCategory',
                    key: 'feeCategory',
                    width: 100,
                    render: (_: unknown, record: any, index: number) => {
                      const cat = record.feeCategory;
                      const isFirst = categoryFirstIndex[cat] === index;
                      return {
                        children: <span style={{ fontSize: 12, fontWeight: 'bold' }}>{cat}</span>,
                        props: { rowSpan: isFirst ? categoryCount[cat] : 0 },
                      };
                    },
                  },
                  {
                    title: '收入金额合计',
                    dataIndex: 'incomeSum',
                    key: 'incomeSum',
                    width: 110,
                    render: (_: unknown, record: any, index: number) => {
                      const cat = record.feeCategory;
                      const isFirst = categoryFirstIndex[cat] === index;
                      return {
                        children: (
                          <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                            {record.incomeSum?.toFixed(2) || '-'}
                          </span>
                        ),
                        props: { rowSpan: isFirst ? categoryCount[cat] : 0 },
                      };
                    },
                  },
                  {
                    title: '支出金额合计',
                    dataIndex: 'expenseSum',
                    key: 'expenseSum',
                    width: 110,
                    render: (_: unknown, record: any, index: number) => {
                      const cat = record.feeCategory;
                      const isFirst = categoryFirstIndex[cat] === index;
                      return {
                        children: (
                          <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                            {record.expenseSum?.toFixed(2) || '-'}
                          </span>
                        ),
                        props: { rowSpan: isFirst ? categoryCount[cat] : 0 },
                      };
                    },
                  },
                  {
                    title: '业务编码',
                    dataIndex: 'businessCode',
                    key: 'businessCode',
                    width: 100,
                    render: (text: string) => <span style={{ fontSize: 12 }}>{text}</span>,
                  },
                  {
                    title: '业务描述',
                    dataIndex: 'businessDesc',
                    key: 'businessDesc',
                    render: (text: string) => <span style={{ fontSize: 12 }}>{text}</span>,
                  },
                  {
                    title: '收入金额',
                    dataIndex: 'totalIncome',
                    key: 'totalIncome',
                    width: 100,
                    onCell: (record: any) =>
                      amountCellPropsOf(record, FORMULA_Y_TOTAL_INCOME),
                    render: (value: number) => (
                      <span style={{ fontSize: 12 }}>
                        {typeof value === 'number' ? value.toFixed(2) : '-'}
                      </span>
                    ),
                  },
                  {
                    title: '支出金额',
                    dataIndex: 'totalExpense',
                    key: 'totalExpense',
                    width: 100,
                    onCell: (record: any) =>
                      amountCellPropsOf(record, FORMULA_Y_TOTAL_EXPENSE),
                    render: (value: number) => (
                      <span style={{ fontSize: 12 }}>
                        {typeof value === 'number' ? value.toFixed(2) : '-'}
                      </span>
                    ),
                  },
                  {
                    title: '计算结果',
                    dataIndex: 'calculate',
                    key: 'calculate',
                    width: 120,
                    onCell: (record: any) =>
                      amountCellPropsOf(record, FORMULA_Y_CALCULATE),
                    render: (value: number) => (
                      <span style={{ fontSize: 12 }}>
                        {typeof value === 'number' ? value.toFixed(2) : '-'}
                      </span>
                    ),
                  },
                ]}
                dataSource={detail}
                rowKey={(record, index) => `${record.businessCode}-${index}`}
                loading={statLoading}
                size="small"
                className="stat-table-small"
                style={{ fontSize: 12 }}
                pagination={false}
                scroll={{ x: 920 }}
                onRow={(record) => {
                  let backgroundColor = 'transparent';
                  if (summaryGroups[0].codes.includes(record.businessCode)) {
                    backgroundColor = '#f6ffed';
                  } else if (summaryGroups[1].codes.includes(record.businessCode)) {
                    backgroundColor = '#fff7e6';
                  } else if (summaryGroups[2].codes.includes(record.businessCode)) {
                    backgroundColor = '#e6f7ff';
                  }
                  return { style: { backgroundColor } };
                }}
              />
            );
          })()}
        </LogicInfoSplitLayout>
      </Modal>
    </>
  );
};

export default ChannelExtendCostBase;
