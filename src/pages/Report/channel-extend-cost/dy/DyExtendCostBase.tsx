import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select, Table, Space, Modal, message, DatePicker, Tooltip } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ChannelExtendCostApi, {
  type PageRequest,
  type FinanceChannelExtendCostItemVo,
  type FinanceDyCostStatVo,
  type FinanceFeeFormulaCell,
  type ShopVo,
} from '@/services/channelExtendCostApi';
import { displayShopName } from '../common/shopNameMap';
import { fetchBillBalances } from '../shared/billBalanceFetcher';
import PromotionFeeBlock from '../shared/PromotionFeeBlock';
import {
  ContributionAmount,
  ContributionDetailPanel,
  CONTRIBUTION_CELL_CLASS,
  CONTRIBUTION_KIND_LABEL,
  type ContributionKind,
} from '../shared/ContributionHighlight';
import { usePromotionFee } from '../shared/usePromotionFee';
import {
  LogicInfoPanel,
  ModalTitleWithLogic,
  LogicBreakdown,
  LogicBalanceSource,
  LogicMappingTable,
} from '../shared/LogicInfoModal';
import PromotionFeeLogicNote from '../shared/PromotionFeeLogicNote';
import {
  dedupeFormulaCellRules,
  evaluateFormulaCandidates,
  formulaCoordKey,
  formulaRuleMatchesCell,
  loadChannelFormulaRules,
} from '../common/formulaCells';
import { buildDyFormulaCandidates } from './batchStatBuilder';
import {
  dyBizDescOf,
  dyColumnMetaOf,
  sortDyRowsByCategory,
  dyIncomeOf,
  dyOutgoOf,
  DY_BIZ_DESC_MAPPING_ROWS,
} from './dyFeeMapping';

/**
 * 可省略的业务描述单元格：
 * 文字超出单元格宽度时显示省略号；始终用 Tooltip 包裹，鼠标悬停展示完整内容。
 * （不做溢出测量，避免因表格布局/时机导致 Tooltip 不触发，保证稳定生效。）
 */
const EllipsisTooltipCell: React.FC<{ title?: string }> = ({ title }) => {
  const content = title || '-';
  return (
    <Tooltip title={title || '-'} mouseEnterDelay={0.2}>
      <span
        style={{
          fontSize: 12,
          fontWeight: 'bold',
          display: 'block',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {content}
      </span>
    </Tooltip>
  );
};

/** 本期费用五个费用列 */
const DY_EXPENSE_FEE_COLUMNS = ['平台服务费', '佣金', '服务商佣金', '招商服务费', '站外推广费'];

/** 订单净收入：仅「小额打款」按行金额回填，其余取 details 里的「订单净收入」 */
const dyOrderNetIncomeOf = (cat: FinanceDyCostStatVo) => {
  if (cat.name === '小额打款') {
    return typeof cat.value === 'number' ? cat.value : 0;
  }
  const detail = (cat.details || []).find((d) => d.name === '订单净收入');
  return detail && typeof detail.value === 'number' ? detail.value : 0;
};

/** 该行是否属于 平台费用 / 推广费用 分类（即使金额为 0 也计入，用于高亮和取数明细） */
const dyIsExpenseCategory = (cat: FinanceDyCostStatVo) => {
  const name = cat.name || '';
  if (!name) return false;
  const category = dyBizDescOf(name).category;
  return category === '平台费用' || category === '推广费用';
};

/** 该行是否有「订单净收入」取数（小额打款按行金额回填，其余看 details；即使值为 0 也算） */
const dyHasOrderNetIncome = (cat: FinanceDyCostStatVo) =>
  cat.name === '小额打款' || (cat.details || []).some((d) => d.name === '订单净收入');

/** 分类为 平台费用 / 推广费用 的行，计入本期费用的金额 = 支出金额（出账）+ 收入金额（入账） */
const dyCategoryExpenseOf = (cat: FinanceDyCostStatVo) => {
  if (!dyIsExpenseCategory(cat)) return 0;
  const v = typeof cat.value === 'number' ? cat.value : 0;
  return dyIncomeOf(v) + dyOutgoOf(v);
};

/** 抖音「合计」行的 x 坐标 */
const DY_SUMMARY_X_COORD = '合计';
/** 抖音明细表右侧两个固定金额列的 y 坐标（与列标题一致） */
const DY_Y_INCOME = '收入金额（入账）';
const DY_Y_EXPENSE = '支出金额（出账）';

/** 抖音明细行 x 坐标：分类/管报名称/业务描述（分类别） */
const dyRowXCoordOf = (cat: FinanceDyCostStatVo) => {
  const name = cat.name || '';
  const meta = dyBizDescOf(name);
  return `${meta.category}/${meta.mgmtName}/${name}`;
};

/** 该明细行是否存在此列（用于自定义单元格匹配） */
const dyRowHasColumn = (cat: FinanceDyCostStatVo, yCoord: string) => {
  if (yCoord === DY_Y_INCOME || yCoord === DY_Y_EXPENSE || yCoord === '订单净收入') {
    return true;
  }
  return (cat.details || []).some((d) => d.name === yCoord);
};

/** 明细行里已由默认公式计入本期费用的单元格 */
const dyIsRowDefaultExpenseCell = (cat: FinanceDyCostStatVo, yCoord: string) =>
  dyIsExpenseCategory(cat) && (yCoord === DY_Y_INCOME || yCoord === DY_Y_EXPENSE);

/** 合计行里已由默认公式计入本期费用的单元格（五个费用列） */
const dyIsSummaryDefaultExpenseCell = (yCoord: string) =>
  DY_EXPENSE_FEE_COLUMNS.includes(yCoord);

const dyRuleSelectedOf = (
  rules: FinanceFeeFormulaCell[] | undefined,
  xCoord: string,
  yCoord: string,
  businessDesc?: string,
) =>
  (rules || []).some((rule) =>
    formulaRuleMatchesCell(rule, { xCoord, yCoord, businessDesc }),
  );

export interface DyExtendCostBaseProps {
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
 * 抖音 - 渠道推广费用 独立面板（由 shared/ChannelExtendCostBase 拷贝而来）
 *
 * 抖音已 fork 独立实现，与通用 Base 解耦。「费用统计」改为走抖音专属接口
 *   GET /oms/finance/channel-extend-cost/dy-cost-stat
 * 请求参数 { shopId, yearMonth }，返回结构为：
 *   data = [{ name: 业务描述（分类别）, value: 动账金额, details: [{name, value}, ...] }, ...]
 * 业务描述（分类别）= data 第一层 name；后续各列 = data[x].details.name（明细费用项）。
 * 明细表列完全按接口 details 动态生成，不再依赖固定列 / 公共的 getCostCategoryStat / 业务编码分类。
 * 后续抖音专属逻辑（统计接口、汇总口径、弹窗展示等）直接在本目录修改，
 * 不影响拼多多 / 天猫 / 支付宝等共用 Base 的渠道。
 */
const DyExtendCostBase: React.FC<DyExtendCostBaseProps> = ({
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

  // 抖音费用统计弹窗状态
  const [statModalVisible, setStatModalVisible] = useState(false);
  const [logicVisible, setLogicVisible] = useState(false);
  /** 说明并排布局根节点：展开说明时要锁死 Modal body 外层滚动，避免出现第二个滚动条 */
  const dyLayoutRef = useRef<HTMLDivElement>(null);
  const [statModalTitle, setStatModalTitle] = useState('');
  const [statLoading, setStatLoading] = useState(false);
  // 抖音费用明细（按业务分类）：新接口 /dy-cost-stat 返回
  //   业务描述（分类别）= data 第一层 name；后续各列 = data[x].details.name
  const [dyStatData, setDyStatData] = useState<FinanceDyCostStatVo[]>([]);
  const [currentShopName, setCurrentShopName] = useState<string>('');
  const [currentYearMonth, setCurrentYearMonth] = useState<string>('');
  // 余额（与共享 Base 的「站内外推广费统计」汇总表一致）：
  //   endingBalance = 本月期末余额；beginningBalance = 上月余额（本月期初）
  const [beginningBalance, setBeginningBalance] = useState<number | null>(null);
  const [endingBalance, setEndingBalance] = useState<number | null>(null);
  // 当前点击高亮的汇总项（本期收款 / 本期费用）
  const [activeContribution, setActiveContribution] = useState<ContributionKind | null>(null);
  const toggleContribution = (kind: ContributionKind) =>
    setActiveContribution((prev) => (prev === kind ? null : kind));
  // 数据库维护的「本期费用 / 本期收款」取数规则（抖音 y 坐标可为任意动态列名）
  const [formulaCells, setFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [collectionFormulaCells, setCollectionFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [editingFormulaType, setEditingFormulaType] = useState<ContributionKind | null>(null);
  const [editingFormulaCells, setEditingFormulaCells] = useState<FinanceFeeFormulaCell[]>([]);
  const [savingFormula, setSavingFormula] = useState(false);

  // 各平台推广费（GET /cost-category-stat 中 infoName 不为 null 的行）
  const { promotionGroups, promotionLoading, loadPromotionFee, resetPromotionFee } =
    usePromotionFee();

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

  // 打开抖音费用统计弹窗
  //   1) 抖音费用明细（按业务分类）：新接口 GET /dy-cost-stat，返回 { shopId, yearMonth }
  //   2) 抖音余额对账：本期收款 / 本期费用 / 提现按弹窗口径从 dy-cost-stat 汇总；
  //      期末 / 上月余额 = 各渠道月账单 endingBalance / beginningBalance
  const openStatModal = async (record: FinanceChannelExtendCostItemVo) => {
    const wdtName = record.wdtName;
    const yearMonth = record.yearMonth;
    const shopId = record.shopId;
    const title = `${displayShopName(wdtName) || ''} ${yearMonth} 抖音费用统计`;
    setStatModalTitle(title);
    setDyStatData([]);
    setBeginningBalance(null);
    setEndingBalance(null);
    setCurrentShopName(displayShopName(wdtName) || '');
    setCurrentYearMonth(yearMonth || '');
    setActiveContribution(null);
    setFormulaCells([]);
    setCollectionFormulaCells([]);
    setEditingFormulaType(null);
    setEditingFormulaCells([]);
    setStatModalVisible(true);
    setStatLoading(true);
    resetPromotionFee();
    try {
      if (shopId === undefined || shopId === null) {
        message.error('该店铺没有 ID，无法查询');
        return;
      }
      if (!yearMonth) {
        message.error('缺少月份信息');
        return;
      }

      // —— 明细表：新接口 /dy-cost-stat + 前端维护的本期费用取数单元格 ——
      const [statRes, formulaRules] = await Promise.all([
        ChannelExtendCostApi.getDyCostStat({ shopId, yearMonth }),
        loadChannelFormulaRules(channel),
      ]);
      if (statRes.code !== 200) {
        message.error(typeof statRes.data === 'string' ? statRes.data : '获取统计数据失败');
        return;
      }
      setDyStatData(statRes.data || []);
      setFormulaCells(formulaRules.currentExpense || []);
      setCollectionFormulaCells(formulaRules.currentCollection || []);

      // —— 余额对账：取「各渠道月账单」的期初（上月余额）/ 期末余额 ——
      const balances = await fetchBillBalances({
        yearMonth,
        channel,
        shopId,
        financeBillConfigId: record.financeBillConfigId,
      });
      setBeginningBalance(balances.beginningBalance);
      setEndingBalance(balances.endingBalance);

      // —— 推广费：/cost-category-stat 的 infoName 行（失败不影响主表） ——
      void loadPromotionFee({ shopId, yearMonth, channel });
    } catch (error) {
      console.error('获取抖音费用统计数据失败:', error);
      message.error('获取抖音费用统计数据失败');
    } finally {
      setStatLoading(false);
    }
  };

  // 动态明细列名：取所有分类 details 里 name 的去重并集（保持出现顺序）
  // 业务描述（分类别）= data 第一层 name；后续各列 = data[x].details.name
  const dyDetailColumnNames = useMemo(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    // 明细表最右侧已有「收入金额（入账）」「支出金额（出账）」固定两列，
    // 后端返回的明细项「动账金额」「收入金额」「支出金额」与之重复/冗余，这里过滤掉不再单独展示。
    const collect = (detailName: string | undefined) => {
      if (!detailName) return;
      if (detailName === '动账金额' || detailName === '收入金额' || detailName === '支出金额')
        return;
      if (!seen.has(detailName)) {
        seen.add(detailName);
        names.push(detailName);
      }
    };
    collect('订单净收入');
    dyStatData.forEach((cat) => {
      (cat.details || []).forEach((d) => {
        collect(d.name);
      });
    });
    return names;
  }, [dyStatData]);

  // ============ 本期收款 / 本期费用取数逻辑编辑（y 坐标支持任意动态列名） ============
  const beginEdit = (kind: ContributionKind) => {
    const source = kind === 'currentCollection' ? collectionFormulaCells : formulaCells;
    setEditingFormulaCells(dedupeFormulaCellRules(source.map((it) => ({ ...it }))));
    setEditingFormulaType(kind);
  };

  const cancelEdit = () => {
    setEditingFormulaType(null);
    setEditingFormulaCells([]);
  };

  const toggleDyFormulaCell = (
    xCoord: string,
    yCoord: string,
    businessDesc: string | undefined,
    isDefaultCell: boolean,
    kind: ContributionKind,
  ) => {
    if (isDefaultCell || !xCoord || !yCoord) return;
    const key = formulaCoordKey(xCoord, yCoord);
    setEditingFormulaCells((prev) => {
      if (prev.some((it) => formulaCoordKey(it.xCoord, it.yCoord) === key)) {
        return prev.filter((it) => formulaCoordKey(it.xCoord, it.yCoord) !== key);
      }
      return [
        ...prev,
        {
          channel,
          formulaType: kind,
          xCoord,
          yCoord,
          businessDesc,
        },
      ];
    });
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

  /** 明细行 / 合计行中某个金额格的样式与点击交互 */
  const dyCellPropsOf = (args: {
    xCoord: string;
    yCoord: string;
    defaultExpense?: boolean;
    collectionHighlight?: boolean;
    businessDesc?: string;
    exists?: boolean;
  }) => {
    const { xCoord, yCoord, defaultExpense, collectionHighlight, businessDesc, exists = true } = args;
    if (!exists) return {};
    const isDefaultCollectionCell =
      xCoord !== DY_SUMMARY_X_COORD && yCoord === '订单净收入';
    const isEditingDefaultCell =
      editingFormulaType === 'currentExpense'
        ? !!defaultExpense
        : editingFormulaType === 'currentCollection'
          ? isDefaultCollectionCell
          : false;
    const selected = editingFormulaType
      ? dyRuleSelectedOf(editingFormulaCells, xCoord, yCoord, businessDesc)
      : activeContribution === 'currentCollection'
        ? dyRuleSelectedOf(collectionFormulaCells, xCoord, yCoord, businessDesc)
        : activeContribution === 'currentExpense'
          ? dyRuleSelectedOf(formulaCells, xCoord, yCoord, businessDesc)
          : false;

    let highlighted = false;
    if (editingFormulaType) {
      highlighted = isEditingDefaultCell || selected;
    } else if (activeContribution === 'currentExpense') {
      highlighted = !!defaultExpense || selected;
    } else if (activeContribution === 'currentCollection') {
      highlighted = collectionFormulaCells.length > 0 ? selected : !!collectionHighlight;
    }

    const editable = !!editingFormulaType && !isEditingDefaultCell;
    const className =
      [highlighted ? CONTRIBUTION_CELL_CLASS : '', editable ? 'stat-formula-edit-cell' : '']
        .filter(Boolean)
        .join(' ') || undefined;
    const editingLabel = editingFormulaType ? CONTRIBUTION_KIND_LABEL[editingFormulaType] : '';
    return {
      className,
      onClick: editable
        ? () =>
            toggleDyFormulaCell(
              xCoord,
              yCoord,
              businessDesc,
              false,
              editingFormulaType as ContributionKind,
            )
        : undefined,
      title: editingFormulaType
        ? isEditingDefaultCell
          ? `已按默认规则计入${editingLabel}`
          : `点击选择/取消该金额格（计入${editingLabel}）`
        : undefined,
    };
  };

  // 明细列配置：与「合计」行共用同一份列名，保证列顺序一致（完全按接口 details 动态生成）
  // 「收入金额（入账）」「支出金额（出账）」固定在最右侧两列：
  //   收入金额 = 该分类动账金额（value）>0 的部分；支出金额 = <0 的部分（保留负号）
  const dyFeeColumns = useMemo(() => {
    const cols: any[] = dyDetailColumnNames.map((detailName) => ({
      title: detailName,
      dataIndex: detailName,
      key: detailName,
      width: 120,
      align: 'right' as const,
      onCell: (record: FinanceDyCostStatVo) =>
        dyCellPropsOf({
          xCoord: dyRowXCoordOf(record),
          yCoord: detailName,
          defaultExpense: dyIsRowDefaultExpenseCell(record, detailName),
          collectionHighlight:
            detailName === '订单净收入' && dyHasOrderNetIncome(record),
          businessDesc: record.name,
          exists: dyRowHasColumn(record, detailName),
        }),
      render: (_: any, record: FinanceDyCostStatVo) => {
        if (detailName === '订单净收入') {
          return <span style={{ fontSize: 12 }}>{dyOrderNetIncomeOf(record).toFixed(2)}</span>;
        }
        const detail = (record.details || []).find((d) => d.name === detailName);
        return (
          <span style={{ fontSize: 12 }}>
            {detail && typeof detail.value === 'number' ? detail.value.toFixed(2) : '0.00'}
          </span>
        );
      },
    }));
    // 右端两列：收入金额 / 支出金额（固定在表格最右侧，横向滚动时保持可见）
    cols.push(
      {
        title: DY_Y_INCOME,
        dataIndex: '收入金额',
        key: '收入金额',
        width: 100,
        fixed: 'right' as const,
        align: 'right' as const,
        onCell: (record: FinanceDyCostStatVo) =>
          dyCellPropsOf({
            xCoord: dyRowXCoordOf(record),
            yCoord: DY_Y_INCOME,
            defaultExpense: dyIsRowDefaultExpenseCell(record, DY_Y_INCOME),
            businessDesc: record.name,
          }),
        render: (_: any, record: FinanceDyCostStatVo) => (
          <span style={{ fontSize: 12 }}>{dyIncomeOf(record.value).toFixed(2)}</span>
        ),
      },
      {
        title: DY_Y_EXPENSE,
        dataIndex: '支出金额',
        key: '支出金额',
        width: 100,
        fixed: 'right' as const,
        align: 'right' as const,
        onCell: (record: FinanceDyCostStatVo) =>
          dyCellPropsOf({
            xCoord: dyRowXCoordOf(record),
            yCoord: DY_Y_EXPENSE,
            defaultExpense: dyIsRowDefaultExpenseCell(record, DY_Y_EXPENSE),
            businessDesc: record.name,
          }),
        render: (_: any, record: FinanceDyCostStatVo) => (
          <span style={{ fontSize: 12 }}>{dyOutgoOf(record.value).toFixed(2)}</span>
        ),
      },
    );
    return cols;
  }, [
    dyDetailColumnNames,
    activeContribution,
    formulaCells,
    collectionFormulaCells,
    editingFormulaType,
    editingFormulaCells,
  ]);

  // 动态明细列按「费用分类」分组，形成 2 层表头：费用分类 → 列名。
  // 「管报名称」不再单独占一层表头：当前映射下它与列名相同（或与费用分类相同，如 订单净收入），
  // 无额外信息；dyFeeMapping 仍保留 mgmtName 字段，将来若出现不同值可恢复该层。
  // 相邻同费用分类的列合并为一个组头；映射之外的新列不显示组头（留空）。
  const dyFeeColumnGroups = useMemo(() => {
    const groups: { feeType: string; cols: any[] }[] = [];
    dyFeeColumns.forEach((col: any) => {
      const meta = dyColumnMetaOf(col.title as string);
      const last = groups[groups.length - 1];
      if (last && last.feeType === meta.feeType) {
        last.cols.push(col);
      } else {
        groups.push({ feeType: meta.feeType, cols: [col] });
      }
    });
    return groups.map((g) => ({
      title: g.feeType,
      key: `fee-type-${g.feeType}-${g.cols[0].key}`,
      align: 'center' as const,
      children: g.cols,
    }));
  }, [dyFeeColumns]);

  // 明细行按「分类」分组排序（推广费用 → 平台费用 → 其他，组内保持接口原序），
  // 使相同 分类/管报名称 的行相邻，仅影响展示顺序，不影响合计 / 余额对账等求和口径
  const dyDetailRows = useMemo(() => sortDyRowsByCategory(dyStatData), [dyStatData]);

  // 「分类 / 管报名称」rowSpan 元信息：排序后按相邻同值分段，
  // 段首行 rowSpan = 段长、其余行 rowSpan = 0（隐藏）。
  // 管报名称的分段额外要求分类相同，避免合并单元格跨分类。
  const dyRowSpans = useMemo(() => {
    const buildSpans = (getVal: (r: FinanceDyCostStatVo) => string) => {
      const spans: number[] = dyDetailRows.map(() => 0);
      let start = 0;
      while (start < dyDetailRows.length) {
        let end = start + 1;
        while (
          end < dyDetailRows.length &&
          getVal(dyDetailRows[end]) === getVal(dyDetailRows[start])
        )
          end++;
        spans[start] = end - start;
        start = end;
      }
      return spans;
    };
    return {
      category: buildSpans((r) => dyBizDescOf(r.name).category),
      mgmtName: buildSpans((r) => {
        const meta = dyBizDescOf(r.name);
        return `${meta.category}|${meta.mgmtName}`;
      }),
    };
  }, [dyDetailRows]);

  // 抖音费用统计各明细列纵向合计（每列 = 所有分类该列金额之和），
  // 作为表格的合计行展示，便于核对"汇总各费用项"。
  const dyStatSummaryRow = useMemo(() => {
    const acc: Record<string, number> = {};
    let incomeSum = 0;
    let expenseSum = 0;
    dyStatData.forEach((cat) => {
      (cat.details || []).forEach((d) => {
        // 「动账金额」「收入金额」「支出金额」「订单净收入」单独处理，不计入这里的明细列合计
        if (
          d.name === '动账金额' ||
          d.name === '收入金额' ||
          d.name === '支出金额' ||
          d.name === '订单净收入'
        ) {
          return;
        }
        if (d.name && typeof d.value === 'number') {
          acc[d.name] = (acc[d.name] || 0) + d.value;
        }
      });
      // 订单净收入：仅小额打款按行金额回填，其余取 details 原值
      acc['订单净收入'] = (acc['订单净收入'] || 0) + dyOrderNetIncomeOf(cat);
      const v = typeof cat.value === 'number' ? cat.value : 0;
      incomeSum += dyIncomeOf(v);
      expenseSum += dyOutgoOf(v);
    });
    // 右端两列合计
    acc['收入金额'] = incomeSum;
    acc['支出金额'] = expenseSum;
    return acc;
  }, [dyStatData]);

  // 汇总费用表（只取 平台费用 / 推广费用 两类）：
  // 行两类来源，行的数据取金额、列的数据取当列总计：
  //   1) 首层分类（业务描述（分类别））映射后属于 平台费用 / 推广费用：
  //      金额 = 该分类首层 value（净额）＝ 支出金额（出账，为负）＋ 收入金额（入账，为正）
  //   2) 动态明细费用列中费用分类（列维度映射）为 平台费用 / 推广费用：
  //      金额 = 该列的纵向合计（当列总计，即合计行对应列的值）
  // 排序：平台费用 → 推广费用（组间固定顺序）；组内先首层分类行、后费用列行，保持出现顺序。
  const dyExpenseSummaryRows = useMemo(() => {
    const rows: {
      key: string;
      category: string;
      mgmtName: string;
      desc: string;
      amount: number;
    }[] = [];
    // 1) 首层分类行：金额 = 该分类首层 value（净额）＝ 支出金额（出账，为负）＋ 收入金额（入账，为正）
    dyStatData.forEach((cat) => {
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
    dyDetailColumnNames.forEach((col) => {
      const meta = dyColumnMetaOf(col);
      if (meta.feeType !== '平台费用' && meta.feeType !== '推广费用') return;
      rows.push({
        key: `col-${col}`,
        category: meta.feeType,
        mgmtName: meta.mgmtName,
        desc: col,
        amount: typeof dyStatSummaryRow[col] === 'number' ? dyStatSummaryRow[col] : 0,
      });
    });
    // 组间排序：平台费用 → 推广费用（sort 为稳定排序，组内顺序不变）
    const categoryOrder: Record<string, number> = { 平台费用: 0, 推广费用: 1 };
    return rows.sort((a, b) => (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9));
  }, [dyStatData, dyDetailColumnNames, dyStatSummaryRow]);

  // 汇总费用表「分类 / 管报名称」rowSpan 元信息（相邻同值分段，段首 rowSpan = 段长，其余 0）
  const dyExpenseRowSpans = useMemo(() => {
    const buildSpans = (getVal: (r: (typeof dyExpenseSummaryRows)[number]) => string) => {
      const spans: number[] = dyExpenseSummaryRows.map(() => 0);
      let start = 0;
      while (start < dyExpenseSummaryRows.length) {
        let end = start + 1;
        while (
          end < dyExpenseSummaryRows.length &&
          getVal(dyExpenseSummaryRows[end]) === getVal(dyExpenseSummaryRows[start])
        )
          end++;
        spans[start] = end - start;
        start = end;
      }
      return spans;
    };
    return {
      category: buildSpans((r) => r.category),
      mgmtName: buildSpans((r) => `${r.category}|${r.mgmtName}`),
    };
  }, [dyExpenseSummaryRows]);

  // 抖音余额对账（最上面的汇总表）：
  //   本期收款 = 明细表【合计】行的「订单净收入」列（仅小额打款按行金额回填）
  //   本期费用 = 明细表【合计】行的五个费用列
  //             + 分类为 平台费用 / 推广费用 的各行：支出金额（出账）+ 收入金额（入账）
  //             + 前端维护的自定义取数单元格（x/y 坐标命中任意金额格）
  //   期末余额 / 上月余额 = 各渠道月账单的 endingBalance / beginningBalance
  //   提现 = 业务描述（分类别）为「提现」那一行的支出金额（出账）；结息 = 默认 0
  //   计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息
  //   校验     = 计算余额 - 期末余额
  const dySummary = useMemo(() => {
    const formulaCandidates = buildDyFormulaCandidates({
      data: dyStatData,
      summaryRow: dyStatSummaryRow,
      columnNames: dyDetailColumnNames,
    });

    // 本期收款：数据库规则；未配置时回退：明细各行「订单净收入」（小额打款按行金额回填）
    let incomeDefaultTotal = 0;
    const incomeDefaultItems: { label: string; value: number }[] = [];
    dyStatData.forEach((cat) => {
      const v = dyOrderNetIncomeOf(cat);
      incomeDefaultTotal += v;
      if (dyHasOrderNetIncome(cat)) {
        incomeDefaultItems.push({
          label:
            cat.name === '小额打款'
              ? `${cat.name}（取行金额回填）`
              : `${cat.name || '-'}（订单净收入）`,
          value: v,
        });
      }
    });
    const collectionEval = evaluateFormulaCandidates(collectionFormulaCells, formulaCandidates);
    const incomeTotal = collectionEval.matched ? collectionEval.total : incomeDefaultTotal;
    const incomeItems = collectionEval.matched
      ? collectionEval.items.map((it) => ({ label: it.label, value: it.value }))
      : incomeDefaultItems;

    // 本期费用：数据库规则；未配置时回退：合计行五费用列 + 平台/推广费用分类行收支
    let expenseTotal = 0;
    let feeColumnTotal = 0;
    let categoryExpenseTotal = 0;
    let customExpenseTotal = 0;
    let feeItems: { label: string; value: number }[] = [];
    let categoryItems: { label: string; value: number }[] = [];
    let customItems: { label: string; value: number }[] = [];

    const expenseEval = evaluateFormulaCandidates(formulaCells, formulaCandidates);
    if (expenseEval.matched) {
      const matched = expenseEval.items;
      feeItems = matched
        .filter((it) => it.group === 'summary')
        .map((it) => ({ label: it.label, value: it.value }));
      categoryItems = matched
        .filter((it) => it.group === 'category')
        .map((it) => ({ label: it.label, value: it.value }));
      customItems = matched
        .filter((it) => it.group !== 'summary' && it.group !== 'category')
        .map((it) => ({ label: it.label, value: it.value }));
      feeColumnTotal = feeItems.reduce((s, it) => s + it.value, 0);
      categoryExpenseTotal = categoryItems.reduce((s, it) => s + it.value, 0);
      customExpenseTotal = customItems.reduce((s, it) => s + it.value, 0);
      expenseTotal = expenseEval.total;
    } else {
      DY_EXPENSE_FEE_COLUMNS.forEach((key) => {
        const v = typeof dyStatSummaryRow[key] === 'number' ? dyStatSummaryRow[key] : 0;
        feeColumnTotal += v;
        feeItems.push({ label: key, value: v });
      });
      expenseTotal += feeColumnTotal;
      dyStatData.forEach((cat) => {
        const name = cat.name || '';
        if (!dyIsExpenseCategory(cat)) return;
        const v = dyCategoryExpenseOf(cat);
        categoryExpenseTotal += v;
        categoryItems.push({
          label: `${name}（支出金额（出账）+收入金额（入账））`,
          value: v,
        });
      });
      expenseTotal += categoryExpenseTotal;
    }

    const safeNum = (n: number | null | undefined) => (typeof n === 'number' ? n : 0);
    const lastMonthBalance = safeNum(beginningBalance);
    const endBalance = safeNum(endingBalance);
    const currentCollection = incomeTotal;
    const currentExpense = expenseTotal;
    const withdrawCat = dyStatData.find((c) => c.name === '提现');
    const withdrawValue = typeof withdrawCat?.value === 'number' ? withdrawCat.value : 0;
    const withdraw = withdrawCat ? (withdrawValue < 0 ? withdrawValue : 0) : 0;
    const interest = 0;
    const calculatedBalance =
      lastMonthBalance + currentCollection + currentExpense + withdraw + interest;
    const checkDiff = calculatedBalance - endBalance;

    return {
      billMonth: currentYearMonth,
      accountName: currentShopName,
      platform: '抖音',
      endBalance,
      lastMonthBalance,
      currentCollection,
      currentExpense,
      withdraw,
      interest,
      calculatedBalance,
      checkDiff,
      feeColumnTotal,
      categoryExpenseTotal,
      customExpenseTotal,
      incomeItems,
      feeItems,
      categoryItems,
      customItems,
    };
  }, [
    dyStatData,
    currentYearMonth,
    currentShopName,
    beginningBalance,
    endingBalance,
    dyStatSummaryRow,
    dyDetailColumnNames,
    formulaCells,
    collectionFormulaCells,
  ]);

  // 展开说明时锁死 Modal body 的滚动：body 自带 max-height:74vh + overflow-y:auto，
  // 内层高度与之取整不一致时会多出一层外层滚动条。抖音是独立布局，单独处理一次。
  useEffect(() => {
    const body = dyLayoutRef.current?.closest('.ant-modal-body') as HTMLElement | null;
    if (!body || !logicVisible) return undefined;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prevOverflow;
    };
  }, [logicVisible]);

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

      {/* 抖音费用统计弹窗：动账方向汇总 + 按动账场景分类汇总各费用项 */}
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
          .stat-table-small tr.dy-stat-summary-row > td {
            background: #fafafa !important;
          }
          /* 抖音费用明细表：加深边框（默认 #f0f0f0 太浅，合并单元格多时看不清行列） */
          .dy-detail-table .ant-table-cell {
            border-color: #bfbfbf !important;
          }
        `}</style>

        <div
          ref={dyLayoutRef}
          style={{
            display: 'flex',
            alignItems: 'stretch',
            gap: 16,
            // 与共享布局一致：对齐 Modal body 的 74vh 并留安全余量，避免外层再出现滚动条
            ...(logicVisible ? { height: 'calc(74vh - 28px)', minHeight: 360 } : null),
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflow: logicVisible ? 'auto' : 'visible',
              paddingRight: logicVisible ? 4 : 0,
            }}
          >
            {/* 抖音余额对账（最上面的汇总表，列与共享 Base 的站内外推广费统计一致） */}
            <div className="stat-section-title">抖音余额对账</div>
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
                  width: 50,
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
                  width: 110,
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
                  width: 110,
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
                  width: 110,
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
                  width: 80,
                  align: 'right' as const,
                  render: (value: number) => (
                    <span style={{ fontSize: 12, fontWeight: 'bold' }}>{value?.toFixed(2)}</span>
                  ),
                },
                {
                  title: '结息',
                  dataIndex: 'interest',
                  key: 'interest',
                  width: 70,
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
              dataSource={statModalVisible ? [dySummary] : []}
              rowKey="billMonth"
              loading={statLoading}
              size="small"
              className="stat-table-small"
              style={{ fontSize: 12, marginBottom: 16 }}
              pagination={false}
              scroll={{ x: 1030 }}
            />

            <ContributionDetailPanel
              kind={activeContribution}
              groups={
                activeContribution === 'currentCollection'
                  ? [
                      {
                        title: '抖音费用明细：各行「订单净收入」列（仅小额打款按行金额回填）',
                        items: dySummary.incomeItems,
                        subtotal: dySummary.currentCollection,
                        subtotalLabel: '= 余额对账「本期收款」',
                      },
                    ]
                  : activeContribution === 'currentExpense'
                    ? [
                        {
                          title: '一、明细表【合计】行的五个费用列',
                          items: dySummary.feeItems,
                          subtotal: dySummary.feeColumnTotal,
                          subtotalLabel: '五费用列合计',
                        },
                        {
                          title:
                            '二、分类为 平台费用 / 推广费用 的各行（支出金额（出账）+收入金额（入账））',
                          items: dySummary.categoryItems,
                          subtotal: dySummary.categoryExpenseTotal,
                          subtotalLabel: '平台 / 推广费用分类行合计',
                        },
                        {
                          title: '三、自定义取数单元格（前端维护，y 坐标可为任意列名）',
                          items: dySummary.customItems,
                          subtotal: dySummary.customExpenseTotal,
                          subtotalLabel: '自定义单元格合计',
                        },
                      ]
                    : []
              }
              hint={
                activeContribution === 'currentExpense'
                  ? '可在「抖音费用明细」右上角点击「编辑本期费用 / 编辑本期收款」，再点击金额格（合计行或明细行任意列）选择或取消，最后点保存。'
                  : undefined
              }
              total={
                activeContribution === 'currentCollection'
                  ? dySummary.currentCollection
                  : activeContribution === 'currentExpense'
                    ? dySummary.currentExpense
                    : null
              }
              onClose={() => setActiveContribution(null)}
            />

            {/* 各平台推广费（infoName 不为 null 的行；无数据时整块不渲染） */}
            <PromotionFeeBlock
              groups={promotionGroups}
              yearMonth={currentYearMonth}
              platform={channel}
              className="stat-table-small"
              loading={promotionLoading}
            />

            {/* 汇总费用：只取 平台费用 / 推广费用；首层分类行取首层 value 净额（含收入金额）；费用列行取当列总计 */}
            <div className="stat-section-title">
              汇总费用
              <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
                （仅含 平台费用 / 推广费用；首层分类行取「首层 value 净额（含收入金额（入账））」，
                费用列行取「当列总计」； 合计 = 本表各行金额之和）
              </span>
            </div>
            <Table
              columns={[
                {
                  title: '分类',
                  dataIndex: 'category',
                  key: 'category',
                  width: 90,
                  render: (_: any, record: any, index: number) => ({
                    children: (
                      <span style={{ fontSize: 12, fontWeight: 'bold' }}>{record.category}</span>
                    ),
                    props: { rowSpan: dyExpenseRowSpans.category[index] },
                  }),
                },
                {
                  title: '管报名称',
                  dataIndex: 'mgmtName',
                  key: 'mgmtName',
                  width: 110,
                  render: (_: any, record: any, index: number) => ({
                    children: <span style={{ fontSize: 12 }}>{record.mgmtName}</span>,
                    props: { rowSpan: dyExpenseRowSpans.mgmtName[index] },
                  }),
                },
                {
                  title: '业务描述（分类别）',
                  dataIndex: 'desc',
                  key: 'desc',
                  width: 180,
                  render: (text: string) => <EllipsisTooltipCell title={text} />,
                },
                {
                  title: '支出金额',
                  dataIndex: 'amount',
                  key: 'amount',
                  align: 'left' as const,
                  render: (value: number) => (
                    <span style={{ fontSize: 12 }}>
                      {typeof value === 'number' ? value.toFixed(2) : '0.00'}
                    </span>
                  ),
                },
              ]}
              dataSource={statModalVisible ? dyExpenseSummaryRows : []}
              rowKey="key"
              loading={statLoading}
              size="small"
              bordered
              className="stat-table-small dy-detail-table"
              style={{ fontSize: 12, marginBottom: 16 }}
              pagination={false}
              summary={
                dyExpenseSummaryRows.length > 0
                  ? () => (
                      <Table.Summary.Row className="dy-stat-summary-row">
                        {/* 合计：跨「分类 + 管报名称 + 业务描述（分类别）」三列；金额 = 本表各行金额之和（含收入金额（入账）） */}
                        <Table.Summary.Cell index={0} align="left" colSpan={3}>
                          <span style={{ fontSize: 12, fontWeight: 'bold' }}>合计</span>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={3} align="left">
                          <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                            {dyExpenseSummaryRows
                              .reduce(
                                (acc, r) => acc + (typeof r.amount === 'number' ? r.amount : 0),
                                0,
                              )
                              .toFixed(2)}
                          </span>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                    )
                  : undefined
              }
            />

            {/* 明细表：业务描述（分类别）= data 第一层 name；后续各列 = details 里各费用项 */}
            <div className="stat-section-title" style={{ justifyContent: 'space-between' }}>
              <span>
                抖音费用明细（按业务分类）
                {dyStatData.length > 0 && (
                  <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
                    （共 {dyStatData.length} 项，最下面一行【合计】为每列总和）
                  </span>
                )}
              </span>
              {editingFormulaType ? (
                <Space size={8} style={{ fontWeight: 'normal' }}>
                  <span style={{ fontSize: 12, color: '#8c6d1f' }}>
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
                    disabled={statLoading || !dyStatData.length}
                    onClick={() => beginEdit('currentExpense')}
                  >
                    编辑本期费用
                  </Button>
                  <Button
                    size="small"
                    disabled={statLoading || !dyStatData.length}
                    onClick={() => beginEdit('currentCollection')}
                  >
                    编辑本期收款
                  </Button>
                </Space>
              )}
            </div>
            <Table
              columns={[
                // 分类、管报名称：按 dyFeeMapping 的硬编码映射由「业务描述（分类别）」归类，
                // 未映射的业务描述兜底为 其他/其他；明细行已按分类分组排序，
                // 相同 分类/管报名称 的相邻行通过 rowSpan 合并展示
                {
                  title: '分类',
                  dataIndex: 'category',
                  key: 'category',
                  width: 90,
                  fixed: 'left' as const,
                  render: (_: any, record: FinanceDyCostStatVo, index: number) => ({
                    children: (
                      <span style={{ fontSize: 12, fontWeight: 'bold' }}>
                        {dyBizDescOf(record.name).category}
                      </span>
                    ),
                    props: { rowSpan: dyRowSpans.category[index] },
                  }),
                },
                {
                  title: '管报名称',
                  dataIndex: 'mgmtReportName',
                  key: 'mgmtReportName',
                  width: 110,
                  fixed: 'left' as const,
                  render: (_: any, record: FinanceDyCostStatVo, index: number) => ({
                    children: (
                      <span style={{ fontSize: 12 }}>{dyBizDescOf(record.name).mgmtName}</span>
                    ),
                    props: { rowSpan: dyRowSpans.mgmtName[index] },
                  }),
                },
                {
                  title: '业务描述（分类别）',
                  dataIndex: 'name',
                  key: 'name',
                  width: 180,
                  fixed: 'left' as const,
                  render: (text: string) => <EllipsisTooltipCell title={text} />,
                },
                ...dyFeeColumnGroups,
              ]}
              dataSource={statModalVisible ? dyDetailRows : []}
              rowKey={(record, index) => `${record.name}-${index}`}
              loading={statLoading}
              size="small"
              bordered
              className="stat-table-small dy-detail-table"
              style={{ fontSize: 12, marginBottom: 16 }}
              pagination={false}
              scroll={{ x: 420 + dyDetailColumnNames.length * 120 + 200 }}
              summary={
                dyStatData.length > 0
                  ? () => (
                      <Table.Summary.Row className="dy-stat-summary-row">
                        {/*
                      注意：Table.Summary.Cell 的 index 必须传「真实列下标」，
                      rc-table 会按列定义自动给合计行单元格应用 fixed-left/right 的 sticky 偏移。
                      首格 colSpan={3} 占了 分类/管报名称/业务描述（分类别） 3 列，
                      因此后续单元格 index 要从 3 开始，最后两列才能正确命中 fixed-right。
                    */}
                        {/* 合计：跨「分类 + 管报名称 + 业务描述（分类别）」三列 */}
                        <Table.Summary.Cell index={0} align="left" colSpan={3}>
                          <span style={{ fontSize: 12, fontWeight: 'bold' }}>合计</span>
                        </Table.Summary.Cell>
                        {dyDetailColumnNames.map((detailName, idx) => {
                          const cellProps = dyCellPropsOf({
                            xCoord: DY_SUMMARY_X_COORD,
                            yCoord: detailName,
                            defaultExpense: dyIsSummaryDefaultExpenseCell(detailName),
                          });
                          return (
                            <Table.Summary.Cell
                              key={detailName}
                              index={idx + 3}
                              align="right"
                              className={cellProps.className}
                            >
                              <span
                                style={{ fontSize: 12, fontWeight: 'bold', display: 'block' }}
                                onClick={cellProps.onClick}
                                title={cellProps.title}
                              >
                                {dyStatSummaryRow[detailName] !== undefined
                                  ? dyStatSummaryRow[detailName].toFixed(2)
                                  : '0.00'}
                              </span>
                            </Table.Summary.Cell>
                          );
                        })}
                        {(() => {
                          const cellProps = dyCellPropsOf({
                            xCoord: DY_SUMMARY_X_COORD,
                            yCoord: DY_Y_INCOME,
                          });
                          return (
                            <Table.Summary.Cell
                              key="收入金额"
                              index={dyDetailColumnNames.length + 3}
                              align="right"
                              className={cellProps.className}
                            >
                              <span
                                style={{ fontSize: 12, fontWeight: 'bold', display: 'block' }}
                                onClick={cellProps.onClick}
                                title={cellProps.title}
                              >
                                {dyStatSummaryRow['收入金额']?.toFixed(2) ?? '0.00'}
                              </span>
                            </Table.Summary.Cell>
                          );
                        })()}
                        {(() => {
                          const cellProps = dyCellPropsOf({
                            xCoord: DY_SUMMARY_X_COORD,
                            yCoord: DY_Y_EXPENSE,
                          });
                          return (
                            <Table.Summary.Cell
                              key="支出金额"
                              index={dyDetailColumnNames.length + 4}
                              align="right"
                              className={cellProps.className}
                            >
                              <span
                                style={{ fontSize: 12, fontWeight: 'bold', display: 'block' }}
                                onClick={cellProps.onClick}
                                title={cellProps.title}
                              >
                                {dyStatSummaryRow['支出金额']?.toFixed(2) ?? '0.00'}
                              </span>
                            </Table.Summary.Cell>
                          );
                        })()}
                      </Table.Summary.Row>
                    )
                  : undefined
              }
            />
          </div>

          {/* 计算逻辑说明：右侧并排面板，不遮挡数据，可边看数据边看说明 */}
          <LogicInfoPanel
            open={logicVisible}
            summary={
              <LogicBalanceSource
                rows={[
                  {
                    label: '账单月份',
                    value: null,
                    source: <>{currentYearMonth || '-'}（弹窗标题里的月份）</>,
                  },
                  {
                    label: '平台',
                    value: null,
                    source: <>固定「抖音」</>,
                  },
                  {
                    label: '账户名称',
                    value: null,
                    source: <>{currentShopName || '-'}（你点开的店铺行）</>,
                  },
                  {
                    label: '期末余额',
                    value: dySummary.endBalance,
                    source: <>不在本弹窗计算：取「各渠道月账单」该店该月的期末余额</>,
                  },
                  {
                    label: '上月余额',
                    value: dySummary.lastMonthBalance,
                    source: <>同上，取「各渠道月账单」的期初余额</>,
                  },
                  {
                    label: '本期收款',
                    value: dySummary.currentCollection,
                    source: <>明细表【合计】行「订单净收入」列（仅小额打款按行金额回填）</>,
                  },
                  {
                    label: '本期费用',
                    value: dySummary.currentExpense,
                    source: (
                      <>
                        见下方「本期费用拆解」：合计行五费用列 + 平台费用/推广费用分类行的
                        支出金额（出账）+收入金额（入账）+ 自定义取数单元格
                      </>
                    ),
                  },
                  {
                    label: '提现',
                    value: dySummary.withdraw,
                    source: <>「抖音费用明细」的「提现」行，取「支出金额（出账）」（负数）</>,
                  },
                  {
                    label: '结息',
                    value: dySummary.interest,
                    source: <>固定 0（本期业务无结息）</>,
                  },
                  {
                    label: '计算余额',
                    value: dySummary.calculatedBalance,
                    bold: true,
                    source: (
                      <>上月余额 + 本期收款 + 本期费用 + 提现 + 结息（逐项相加，见下方式子）</>
                    ),
                  },
                  {
                    label: '校验',
                    value: dySummary.checkDiff,
                    check: true,
                    source: <>计算余额 − 期末余额</>,
                  },
                ]}
                detail={
                  <LogicBreakdown
                    title="本期费用拆解（余额对账的「本期费用」由以下金额相加）"
                    groups={[
                      {
                        title: '一、明细表【合计】行的五个费用列',
                        items: dySummary.feeItems.map((it) => ({
                          label: it.label,
                          value: it.value,
                        })),
                        subtotal: dySummary.feeColumnTotal,
                        subtotalLabel: '五费用列合计',
                      },
                      {
                        title:
                          '二、分类为 平台费用 / 推广费用 的各行：支出金额（出账）+收入金额（入账）',
                        items: dySummary.categoryItems.map((it) => ({
                          label: it.label,
                          value: it.value,
                        })),
                        subtotal: dySummary.categoryExpenseTotal,
                        subtotalLabel: '平台 / 推广费用分类行合计',
                      },
                      {
                        title: '三、自定义取数单元格（前端维护，y 坐标可为任意列名）',
                        items: dySummary.customItems.map((it) => ({
                          label: it.label,
                          value: it.value,
                        })),
                        subtotal: dySummary.customExpenseTotal,
                        subtotalLabel: '自定义单元格合计',
                      },
                      {
                        title: '四、合计',
                        items: [
                          { label: '① 五费用列合计', value: dySummary.feeColumnTotal },
                          {
                            label: '② 平台 / 推广费用分类行合计',
                            value: dySummary.categoryExpenseTotal,
                          },
                          {
                            label: '③ 自定义取数单元格合计',
                            value: dySummary.customExpenseTotal,
                          },
                        ],
                        subtotal: dySummary.currentExpense,
                        subtotalLabel: '= 余额对账的「本期费用」',
                      },
                    ]}
                    result={[]}
                  />
                }
              />
            }
          >
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>
                <strong>一、明细表怎么取数</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    · <strong>本期收款</strong> = 明细表最下面【合计】行的「订单净收入」列
                    （仅「小额打款」按行金额回填到该列）。
                  </div>
                  <div>
                    · <strong>本期费用</strong> = 【合计】行的 平台服务费 + 佣金 + 服务商佣金 +
                    招商服务费 + 站外推广费，再加分类为 平台费用 / 推广费用
                    的各行「支出金额（出账）+ 收入金额（入账）」，再加自定义取数单元格。
                  </div>
                  <div>
                    · 点「抖音费用明细」右上角「编辑本期费用 / 编辑本期收款」后，可点击合计行或明细行任意金额格
                    选择/取消，点「保存」写入后端；y 坐标支持任意动态列名（不必是收入/支出/计算结果）。
                  </div>
                  <div>
                    · 金额本身带正负号，直接相加；<strong>提现</strong> =
                    明细表「提现」行的「支出金额（出账）」（负数）；<strong>结息</strong>固定 0。
                  </div>
                </div>
              </li>
              <li>
                <strong>二、核对公式</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>
                    计算余额 = 上月余额 + 本期收款 + 本期费用 + 提现 + 结息；校验 = 计算余额 −
                    期末余额；|校验| &lt; 0.001 显示绿色 0.00。
                  </div>
                  <div>
                    上面「逐项拆解」里每一项都能在明细表对应行 /
                    【合计】行找到同一个数，逐项加完即复现。
                  </div>
                </div>
              </li>
              <li>
                <strong>附：业务描述 → 分类 / 管报名称映射（影响明细表分组、「汇总费用」/ 导出）</strong>
                <div style={{ marginLeft: 16, lineHeight: 1.8 }}>
                  <div>· 分类、管报名称由前端 dyFeeMapping 硬编码映射，不取接口返回字段。</div>
                  <div>
                    · 未配置映射的业务描述统一兜底为 <strong>其他 / 其他</strong>
                    （如「小额打款」「提现」）。
                  </div>
                  <div>
                    · 「汇总费用」表与批量导出汇总只包含 <strong>平台费用 / 推广费用</strong>{' '}
                    两类，归入「其他」的行不会出现在这两处（明细表中仍会展示）。
                  </div>
                  <div>
                    · 分类为 平台费用 / 推广费用的行，其「支出金额（出账）+收入金额（入账）」
                    会计入本期费用。
                  </div>
                </div>
                <LogicMappingTable
                  title="业务描述映射表"
                  columns={['分类', '管报名称', '业务描述（分类别）']}
                  rows={DY_BIZ_DESC_MAPPING_ROWS.map((it) => [
                    it.category,
                    it.mgmtName,
                    it.bizDesc,
                  ])}
                />
              </li>
              <PromotionFeeLogicNote promotionName="巨量千川服务费" />
            </ul>
          </LogicInfoPanel>
        </div>
      </Modal>
    </>
  );
};

export default DyExtendCostBase;
