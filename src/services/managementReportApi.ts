import { createRequest, ResponseData } from './axiosRequest';
import { getOmsBaseUrl } from './apiTarget';
import { EXPORT_TIMEOUT, HEAVY_TASK_TIMEOUT } from './timeouts';

// ==================== 本地/生产/本地2 环境切换 ====================
// 统一 OMS 服务 request 实例：本文件所有接口（管报 / 各渠道月账单 / 各渠道上传账单等）
// 都挂在同一个 OMS 服务上，共用这一个实例，路由在各方法里写完整（含 /management-report、/finance 前缀）。
// 地址不再写死：由 apiTarget.ts 统一管理，支持运行时切换（见该文件顶部说明）。
// 开发环境默认连本机后端 http://localhost:8085/oms（生产构建固定走生产）；
// 本地联调控制台执行：window.__api.set('local' | 'local1' | 'local2' | 'prod')
// 基础超时保持 60 秒（普通查询不能拖得太久）；
// 导出 / 下载 / 导出前全量取数类方法单独放宽（见各方法内 timeout）。
const omsRequest = createRequest(() => getOmsBaseUrl(), {
  timeout: 1000 * 60,
});

// 各渠道月账单接口：同样跟随 apiTarget 切换
const billRequest = createRequest(() => getOmsBaseUrl(), {
  timeout: 1000 * 60,
});
// ==================== 切换代码结束 ====================

/* ==================== 管报数据查询 ==================== */

/**
 * 管报数据查询请求
 */
export interface ManagementReportQueryReq {
  /**
   * 数据快照日期，格式：yyyy-MM-dd（用于 finance_unit_cost.created_at 过滤）
   */
  dataDate?: string;
  /**
   * 销售结束日期，格式：yyyy-MM-dd（线下/沃尔玛使用，对应 os.created <，开区间）
   */
  endDate?: string;
  /**
   * 销售结束月份，格式：yyyy-MM-dd HH:mm:ss（线上使用，对应 sales.end_month）
   */
  endMonth?: string;
  /**
   * 销售开始日期，格式：yyyy-MM-dd（线下/沃尔玛使用，对应 os.created >=）
   */
  startDate?: string;
  /**
   * 销售开始月份，格式：yyyy-MM-dd HH:mm:ss（线上使用，对应 sales.start_month）
   */
  startMonth?: string;
  /**
   * 数据类型：1-线上 2-线下 3-沃尔玛 4-京东自营 5-天猫超市 6-天猫闪购
   * 7-招行内购 8-宁波银行 9-天猫国际 10-亚马逊 11-沃尔玛山姆 12-线下(U9 应收单)
   * 13-京东1号店（返回 jdList + feeList，与 type=4 同结构）
   * 14-私域项目组（U9 应收单单独上传，核算组织固定智创，返回 offlineU9List，字段同 type=12）
   * 注：type=6 必须整月查询（startDate 为当月 1 号、endDate 为当月最后一天）；
   * type=9/10 返回 jdList + feeList（费用存 finance_report_other_fee type=9/10），type=7/8 返回 zhaohangList / ningboList；
   * type=11 返回 walmartDetailList（明细表）+ walmartProfitList（利润表）；
   * type=12 返回 offlineU9List（智创 + 瑞驰合并，按立账日期过滤），与 type=2 线下是两套数据源
   */
  type?: number;
  [property: string]: any;
}

/**
 * 月度汇总及利润表数据准备情况
 */
export interface ManagementReportPrepareStatusVo {
  yearMonth: string;
  feeReport: {
    ready: boolean;
    count: number;
    detailCount?: number;
    otherFeeCount?: number;
    shops?: string[];
  };
  shopBill: {
    ready: boolean;
    count: number;
    incomeCount: number;
    refundCount: number;
    shops?: string[];
  };
  financeCost: {
    ready: boolean;
    count: number;
  };
  manualData: Array<{
    dataType: string;
    ready: boolean;
    count: number;
  }>;
  reportTypes: Array<{
    type: number;
    name: string;
    ready: boolean;
    count: number;
    error?: boolean;
  }>;
}

/**
 * 管报费用计算报表请求
 */
export interface ManagementReportCalcReportReq {
  /** 年月，格式 yyyy-MM */
  yearMonth: string;
}

/**
 * 管报费用计算报表行（A~AC 列）
 */
export interface ManagementReportCalcRowVo {
  /** A 期间（yyyy-MM） */
  period?: string;
  /** B 团队 */
  teamName?: string;
  /** C 店铺 */
  shopName?: string;
  /** D 销售收款 */
  salesIncome?: number | null;
  /** E 含税收入 */
  taxIncludedIncome?: number | null;
  /** F 未税收入 */
  untaxedIncome?: number | null;
  /** G 内部转移成本 */
  internalTransferCost?: number | null;
  /** H 外部采购成本 */
  externalPurchaseCost?: number | null;
  /** I 毛利 */
  grossProfit?: number | null;
  /** J 毛利率 */
  grossProfitRate?: number | null;
  /** K 营业税金及附加 */
  businessTaxAndSurcharge?: number | null;
  /** L 物流成本 */
  logisticsCost?: number | null;
  /** M 仓储损耗包材 */
  warehouseLossPackagingCost?: number | null;
  /** N 平台费用 */
  platformFee?: number | null;
  /** O 渠道站内营销费用 */
  channelOnsiteMarketingFee?: number | null;
  /** P 渠道站外营销费用 */
  channelOffsiteMarketingFee?: number | null;
  /** Q 渠道人工 */
  channelLaborCost?: number | null;
  /** R 渠道其他费用 */
  channelOtherFee?: number | null;
  /** S 费用总计 */
  totalFee?: number | null;
  /** T 费用占比 */
  feeRatio?: number | null;
  /** U 渠道净利 */
  channelNetProfit?: number | null;
  /** V 净利率 */
  netProfitRate?: number | null;
  /** W 考核成本调整 */
  assessmentCostAdjustment?: number | null;
  /** X 考核渠道营销费用调整 */
  assessmentChannelMarketingAdjustment?: number | null;
  /** Y 考核其他调整 */
  assessmentOtherAdjustment?: number | null;
  /** Z 考核净利 */
  assessmentNetProfit?: number | null;
  /** AA 考核净利率 */
  assessmentNetProfitRate?: number | null;
  /** AB 净毛利额 */
  netGrossProfit?: number | null;
  /** AC 净毛利率 */
  netGrossProfitRate?: number | null;
  [property: string]: any;
}

/**
 * 生成月度汇总及利润表返回结果：版本号 + 本次生成的行
 */
export interface ManagementReportCalcReportResultVo {
  /** 本次生成的版本号（格式：yyyy-MM-序号，如 2026-11-1） */
  version?: string;
  /** 管报计算行 */
  rows: ManagementReportCalcRowVo[];
}

/**
 * 月度汇总及利润表已生成版本信息
 */
export interface ManagementReportResultVersionVo {
  /** 版本号（格式：yyyy-MM-序号，如 2026-11-1） */
  version: string;
  /** 生成时间（yyyy-MM-dd HH:mm:ss） */
  createdAt?: string;
  /** 该版本行数 */
  rowCount?: number;
}

/**
 * 销售出库明细成本核算返回对象（type=2 线下）
 */
export interface SalesOutDetailsCostVo {
  amountWithoutTax?: number;
  brandName?: string;
  created?: string;
  financeTotalCost?: number;
  financeUnitCost?: number;
  internalTransferTotalPrice?: number;
  internalTransferUnitPrice?: number;
  merchantCode?: string;
  orderCustomer?: string;
  own?: string;
  productName?: string;
  quantity?: number;
  shopName?: string;
  specNo?: string;
  taxRate?: string;
  totalWithTax?: number;
  u9?: string;
  unitPrice?: number;
  /**
   * 商家编码（U9「商家编码」列，即条码）；后端已返回该字段，但旧数据可能全为 null
   */
  merchantSku?: string | null;
  /**
   * 业务员（仅线下有值，业务员渠道表未匹配到为 null）
   */
  salesman?: string | null;
  /**
   * 渠道：销售一组 / 销售二组 / 销售三组（仅线下有值）
   */
  channel?: string | null;
  [property: string]: any;
}

/**
 * 货物销售汇总成本核算返回对象（type=1 线上）
 */
export interface FinanceGoodsSalesSummaryAllCostVo {
  amountWithoutTax?: number;
  brandName?: string;
  costMatchSource?: string;
  financeTotalCost?: number;
  financeUnitCost?: number;
  internalTransferTotalPrice?: number;
  internalTransferUnitPrice?: number;
  merchantCode?: string;
  orderCustomer?: string;
  own?: string;
  productName?: string;
  quantity?: number;
  refundAmount?: number;
  taxRate?: number;
  totalWithTax?: number;
  u9?: string;
  unitPrice?: number;
  [property: string]: any;
}

/**
 * 沃尔玛/山姆返利核算返回对象（type=3）
 */
export interface WalmartRebateQueryVo {
  amountWithoutTax?: number;
  brandName?: string;
  created?: string;
  financeTotalCost?: number;
  financeUnitCost?: number;
  internalTransferTotalPrice?: number;
  internalTransferUnitPrice?: number;
  merchantCode?: string;
  orderCustomer?: string;
  own?: string;
  productName?: string;
  quantity?: number;
  rebateAmountWithoutTax?: number;
  rebateAmountWithTax?: number;
  rebateRate?: string;
  shopBrand?: string;
  shopName?: string;
  specNo?: string;
  taxRate?: string;
  totalWithTax?: number;
  u9?: string;
  unitPrice?: number;
  [property: string]: any;
}

/**
 * 京东自营销售+成本返回对象（type=4）
 * type=9 天猫国际 / type=10 亚马逊 / type=12 线下(U9) 字段与之一致，另外 type=12 会返回 org
 */
export interface JdSalesCostVo {
  amountWithoutTax?: number;
  brandName?: string | null;
  created?: string;
  /**
   * 临期（无数据来源时为 null）
   */
  nearExpiry?: string | null;
  financeTotalCost?: number | null;
  financeUnitCost?: number | null;
  internalTransferTotalPrice?: number | null;
  internalTransferUnitPrice?: number | null;
  merchantCode?: string;
  orderCustomer?: string;
  own?: string | null;
  productName?: string;
  quantity?: number;
  shopName?: string;
  specNo?: string | null;
  taxRate?: string;
  totalWithTax?: number;
  u9?: string;
  unitPrice?: number;
  /**
   * 核算组织：智创 / 瑞驰（type=12 线下返回；老数据为 null，视为智创）
   */
  org?: string | null;
  /**
   * 商家编码（U9「商家编码」列，即条码）—— 京东自营 / 天猫国际 / 亚马逊 / 线下(U9) 都会返回
   */
  merchantSku?: string | null;
  /**
   * 业务员 —— 仅线下(U9) 有值（业务员渠道表匹配不到为 null），其余渠道恒为 null
   */
  salesman?: string | null;
  /**
   * 渠道：销售一组 / 销售二组 / 销售三组 —— 仅线下(U9) 有值，其余渠道恒为 null
   */
  channel?: string | null;
  [property: string]: any;
}

/**
 * 天猫超市销售+成本返回对象（type=5）
 * 与京东自营共用同一套 16 个字段，另附天猫特有字段：backendGoodsCode / ticketDeduction / invoiceAmount / bizDate
 */
export interface TmcsSalesCostVo {
  amountWithoutTax?: number | null;
  brandName?: string | null;
  financeTotalCost?: number | null;
  financeUnitCost?: number | null;
  internalTransferTotalPrice?: number | null;
  internalTransferUnitPrice?: number | null;
  merchantCode?: string;
  orderCustomer?: string;
  own?: string | null;
  nearExpiry?: string | null;
  productName?: string | null;
  quantity?: number;
  taxRate?: string | null;
  totalWithTax?: number;
  u9?: string | null;
  unitPrice?: number;
  /**
   * 后端商品编码（天猫特有）
   */
  backendGoodsCode?: string;
  /**
   * 票扣（天猫特有）
   */
  ticketDeduction?: number;
  /**
   * 开票金额 = 含税金额 + 票扣（天猫特有）
   */
  invoiceAmount?: number;
  /**
   * 账单月份 yyyy-MM-dd（天猫特有）
   */
  bizDate?: string;
  [property: string]: any;
}

/**
 * 天猫闪购货品×仓库收入汇总返回对象（type=6）
 * 一行 = 一个货品在该月的汇总（嘉兴闪购仓 + 东莞闪购仓已合并，不返回仓库字段）
 * 注意：本类型的 taxRate 是**数字**（0.09 表示 9%），与 type=4/5 的字符串税率不同
 */
export interface TmallFlashSaleVo {
  /**
   * 订货客户，固定「天猫闪购」
   */
  orderCustomer?: string;
  merchantCode?: string;
  /**
   * 料号
   */
  u9?: string | null;
  productName?: string | null;
  brandName?: string | null;
  /**
   * 自有/外采（匹配到成本表才有，否则为 null）
   */
  own?: string | null;
  /**
   * 数量 = 实际销售量 + 系统发货但平台退款量
   */
  quantity?: number;
  /**
   * 单价 = 实际销售额 ÷ 实际销售量（实际销售量为 0 时为 null）
   */
  unitPrice?: number | null;
  /**
   * 恒为 0（保留字段，平台退款量/额已并入 quantity、totalWithTax）
   */
  refundAmount?: number;
  /**
   * 价税合计 = 实际销售额 + 系统发货但平台退款金额 + 邮费
   */
  totalWithTax?: number;
  /**
   * 税率（数字，0.09 表示 9%）；匹配不到为 null
   */
  taxRate?: number | null;
  /**
   * 不含税金额 = 价税合计 ÷ (1 + 税率)；税率为 null 时等于价税合计
   */
  amountWithoutTax?: number;
  /**
   * 财务单位成本（成本快照日 = startDate）
   */
  financeUnitCost?: number | null;
  /**
   * 财务总成本 = 财务单位成本 × quantity（含退款量）
   */
  financeTotalCost?: number | null;
  internalTransferUnitPrice?: number | null;
  /**
   * 内部转移总价 = 内部转移单价 × quantity（含退款量）
   */
  internalTransferTotalPrice?: number | null;
  /**
   * 成本匹配来源：精确-智创（已匹配）/ 未匹配
   */
  costMatchSource?: string;
  [property: string]: any;
}

/**
 * 其他费用子分类返回对象（全部管报数据类型 1~14）
 */
export interface JdFeeVo {
  /**
   * 未税金额
   */
  amount?: number;
  /**
   * 费用类别：快递费 / 推广费用 / 平台费用 / 公共费用分摊
   */
  category?: string;
  /**
   * 子分类名称（如 京准通 / 促销服务费 / TC运费）
   */
  name?: string;
  /**
   * 税率（如 "0.06"）
   */
  taxRate?: string;
  /**
   * 价税合计
   */
  total?: number;
  [property: string]: any;
}

/**
 * 上传 U9 应收单请求（按核算组织上传）
 *
 * 后端按「组织」接收后自动拆分渠道（京东自营 / 天猫国际 / 亚马逊 / 线下各入各的表），
 * 前端不再传 type，只传 org。
 */
export interface U9ReceivableUploadReq {
  /**
   * 核算组织：智创 / 瑞驰（默认智创）
   * 注意：必须走 query 参数（URL 编码），不能放 multipart 表单字段，否则中文会按 GBK 编码变乱码报 400
   */
  org?: U9ReceivableOrg;
  /**
   * 归属月份 yyyy-MM，建议必传。
   * 传了之后文件里任何一行的立账日期不在该月都会返回 400（一行都不删不插）
   */
  month?: string;
  /**
   * 目标渠道（可选，走 query）：仅特殊渠道传，如「私域项目组」。
   * 传了之后整份文件所有有效行强制归入该渠道，不走自动拆分；不传则保持原自动拆分逻辑。
   */
  channel?: U9ReceivableForceChannel | string;
  /**
   * U9 应收单（ARBillHead 导出）文件（xlsx / xls）
   */
  file: File;
}

/**
 * U9 应收单的核算组织（中文，按 UTF-8 走 query）
 * 管报 type=12 会把智创 + 瑞驰的线下数据合并返回
 */
export const U9_RECEIVABLE_ORGS = ['智创', '瑞驰'] as const;
export type U9ReceivableOrg = (typeof U9_RECEIVABLE_ORGS)[number];

/**
 * 可用 channel 参数强制指定的特殊渠道（不走自动拆分）
 * 私域项目组：核算组织固定智创，整份文件强制归入该渠道
 */
export const U9_RECEIVABLE_FORCE_CHANNELS = ['私域项目组'] as const;
export type U9ReceivableForceChannel = (typeof U9_RECEIVABLE_FORCE_CHANNELS)[number];

/**
 * 上传 U9 应收单返回：各渠道入库行数统计
 * 只包含本次文件里实际出现的渠道，如 { "京东自营": 127, "亚马逊": 35, "线下": 2705 }
 */
export type U9ReceivableUploadResult = Record<string, number>;

/**
 * 上传业务员渠道表请求（线下专用，和应收单分开上传）
 */
export interface SalesmanChannelUploadReq {
  /**
   * 业务员渠道表（.xlsx / .xls）：表头 日期 / 客户名称 / 业务员 / 渠道
   */
  file: File;
  /**
   * 归属月份 yyyy-MM，**一般不传**。
   * 不传：后端按文件里的「日期」列自动归月，处理文件内出现的所有月份（推荐，一次传整月表即可）。
   * 传了：只处理该月份的记录，文件里其它月份的记录会被忽略。
   */
  month?: string;
}

/**
 * 上传业务员渠道表返回：按月统计
 *
 * ⚠️ 覆盖粒度是「月份」：某个月份出现在文件里时，该月旧记录会按「日期 + 客户名称」全量对齐，
 * 文件里没有的客户在该月会被删除（deleted 即此数量），所以必须上传整月完整数据。
 */
export interface SalesmanChannelMonthStat {
  /** 月份 yyyy-MM */
  month?: string;
  /** 该月文件行数 */
  rows?: number;
  inserted?: number;
  updated?: number;
  /** 该月被删除的行数（文件里没有再出现的「日期+客户名称」） */
  deleted?: number;
}

export interface SalesmanChannelUploadResult {
  /** 文件总行数 */
  rows?: number;
  inserted?: number;
  updated?: number;
  deleted?: number;
  /** 原始行数 */
  sourceRows?: number;
  /** 按月统计 */
  months?: SalesmanChannelMonthStat[];
}

/**
 * 京东自营费用保存明细项
 */
export interface JdFeeSaveItem {
  /**
   * 费用类别：快递费 / 推广费用 / 平台费用 / 公共费用分摊
   */
  category: string;
  /**
   * 子分类名称
   */
  name?: string;
  /**
   * 未税金额
   */
  amount?: number | null;
  /**
   * 税率（字符串，如 "0.09"）
   */
  taxRate?: string | null;
  /**
   * 价税合计
   */
  total?: number | null;
}

/**
 * 其他费用保存 / 查询请求
 */
export interface JdFeeSaveReq {
  /**
   * 数据类型：全部管报数据类型 1~14（前端隐藏 2 线下(出库)、3 沃尔玛）
   */
  type: number;
  /**
   * 归属年月 yyyy-MM（费用每月一笔）
   */
  yearMonth: string;
  /**
   * 费用明细（按 type + yearMonth 整份覆盖）
   */
  items: JdFeeSaveItem[];
}

export interface JdFeeQueryReq {
  /**
   * 数据类型：全部管报数据类型 1~14（前端隐藏 2 线下(出库)、3 沃尔玛）
   */
  type: number;
  /**
   * 归属年月 yyyy-MM
   */
  yearMonth: string;
}

/**
 * 追加 / 更新一条其他费用（按 type + yearMonth + category + name upsert，不影响其它费用）
 */
export interface JdFeeAddReq {
  /**
   * 数据类型：全部管报数据类型 1~14（前端隐藏 2 线下(出库)、3 沃尔玛）
   */
  type: number;
  /**
   * 归属年月 yyyy-MM（费用每月一笔）
   */
  yearMonth: string;
  /**
   * 费用类别：快递费 / 推广费用 / 平台费用 / 公共费用分摊
   */
  category: string;
  name: string;
  /**
   * 未税金额
   */
  amount?: number | null;
  /**
   * 税率（字符串，如 "0.09"）
   */
  taxRate?: string | null;
  /**
   * 价税合计
   */
  total?: number | null;
}

/* ==================== 沃尔玛山姆（type=11） ==================== */

/**
 * 管报明细表：沃尔玛山姆明细（出货单 + 退回单，逐行；退货不合并负数）
 * type=11 返回 walmartDetailList
 */
export interface WalmartDetailVo {
  /** 订货客户 = 渠道（山姆 / 沃尔玛） */
  orderCustomer?: string;
  /** 渠道：山姆 / 沃尔玛 */
  channel?: string;
  /** 单据类型：出货单 / 退回单 */
  docType?: string;
  /** 单据编号 */
  docNo?: string;
  /** 货号 */
  merchantCode?: string;
  /** 商品编号 */
  merchantSku?: string | null;
  /** 料号 */
  u9?: string;
  /** 品名 */
  productName?: string;
  /** 品牌 */
  brandName?: string | null;
  /** 自有/外采（固定「自有」） */
  own?: string;
  /** 数量（出货单=出库数量；退回单=可开票数量） */
  quantity?: number;
  /** 单价（最终价） */
  unitPrice?: number;
  /** 价税合计 */
  totalWithTax?: number;
  /** 税率（数字，0.09 表示 9%；按料号取，匹配不到为 null） */
  taxRate?: number | null;
  /** 不含税金额 = 价税合计 / (1 + 税率) */
  amountWithoutTax?: number;
  /** 含税收入（明细表展示） */
  revenueWithTax?: number;
  /** 不含税收入（明细表展示） */
  revenueWithoutTax?: number;
  /** 成本 = 该月成本单价 × 实际出货量；该料号当月无成本单价时为 null */
  costAmount?: number | null;
  /** 单据日期 yyyy-MM-dd */
  created?: string;
  [property: string]: any;
}

/**
 * 管报利润表：沃尔玛山姆利润（固定「山姆 / 沃尔玛 / 合计」三行）
 * type=11 返回 walmartProfitList
 */
export interface WalmartProfitVo {
  /** 渠道：山姆 / 沃尔玛 / 合计 */
  channel?: string;
  /** 月份 yyyy-MM */
  month?: string;
  /** 订单金额 */
  orderAmount?: number;
  /** 销售收入 */
  salesRevenue?: number;
  /** 未税收入 */
  noTaxRevenue?: number;
  /** 返利（含预计年返） */
  rebate?: number;
  /** 商品成本（含包材） */
  goodsCost?: number;
  /** 物流 */
  logistics?: number;
  /** 毛利 */
  grossProfit?: number;
  /** 毛利率（小数，0.059 表示 5.90%） */
  grossMargin?: number;
  /** 营业税金及附加 */
  taxSurcharge?: number;
  /** 仓储 */
  storage?: number;
  /** 人工（装 PDQ 人工） */
  labor?: number;
  /** 货损 */
  loss?: number;
  /** 净利润 */
  netProfit?: number;
  /** 净利率（小数，0.033342 表示 3.3342%） */
  netMargin?: number;
  [property: string]: any;
}

/**
 * 沃尔玛山姆月度成本单价 / 物流费行（同一张表，kind 区分）
 */
export interface WalmartCostVo {
  id?: number;
  /** 年月 yyyy-MM */
  month?: string;
  /** 料号（物流费行为 null） */
  materialNo?: string | null;
  /** 品名 */
  goodsName?: string | null;
  /** 渠道：成本单价行=该料号的渠道；物流费行=该行渠道（山姆/沃尔玛） */
  channel?: string | null;
  /** 类型：成本单价 / 物流费 */
  kind?: string;
  /** 成本单价；物流费行=当月物流费（含税） */
  costPrice?: number | null;
  /** 包材单价（仅展示，不参与计算） */
  packagingPrice?: number | null;
  [property: string]: any;
}

/**
 * 查询沃尔玛山姆月度成本单价 + 物流费
 * POST /oms/finance/walmart-cost/list
 */
export interface WalmartCostListReq {
  /** 年月 yyyy-MM */
  month: string;
  /** 料号 / 品名关键字 */
  keyword?: string;
}

/**
 * 新增 / 更新单条成本单价（channel 同时维护渠道）
 * POST /oms/finance/walmart-cost/save
 */
export interface WalmartCostSaveReq {
  /** 年月 yyyy-MM */
  month: string;
  /** 料号 */
  materialNo?: string | null;
  /** 成本单价（物流费行时为含税物流费） */
  costPrice?: number | null;
  /** 品名 */
  goodsName?: string | null;
  /** 渠道：山姆 / 沃尔玛 */
  channel?: string | null;
  /** 类型：成本单价 / 物流费（不传默认成本单价） */
  kind?: string;
}

/**
 * 批量新增到新月份（只复制 kind=成本单价 行，物流费不复制）
 * POST /oms/finance/walmart-cost/copy
 */
export interface WalmartCostCopyReq {
  /** 被复制的月份 yyyy-MM */
  sourceMonth: string;
  /** 新配置月份 yyyy-MM */
  targetMonth: string;
}

/**
 * 删除成本单价 / 物流费
 * POST /oms/finance/walmart-cost/delete
 */
export interface WalmartCostDeleteReq {
  id?: number;
  month?: string;
  materialNo?: string;
}

/**
 * 录入 / 更新某月某渠道物流费（含税）
 * POST /oms/finance/walmart-cost/logistics-save
 */
export interface WalmartLogisticsSaveReq {
  /** 年月 yyyy-MM */
  month: string;
  /** 渠道：山姆 / 沃尔玛 */
  channel: string;
  /** 当月物流费（含税） */
  amount: number;
}

/**
 * 上传沃尔玛山姆三份原始单（三个文件均可选，同类型同月覆盖）
 * POST /oms/finance/walmart-sam/upload（multipart/form-data）
 */
export interface WalmartSamUploadReq {
  /** 账单月份 yyyy-MM */
  month: string;
  /** 出货单 */
  chuhuoFile?: File;
  /** 退回单（不是每月都有） */
  tuihuiFile?: File;
  /** 销售订单 */
  orderFile?: File;
}

/**
 * 上传天猫超市账单请求
 * POST /oms/finance/tmcs/upload（multipart/form-data）
 */
export interface TmcsUploadReq {
  /**
   * 账单明细（含 sheet「账单明细-寄售」）
   */
  billFile: File;
  /**
   * 货品数据（可选）
   */
  goodsFile?: File;
  /**
   * 数据类型，默认 5
   */
  type?: number;
  /**
   * 账单月份 yyyy-MM
   */
  month: string;
}

/**
 * 管报数据查询返回对象
 */
export interface ManagementReportQueryVo {
  /** 其他费用（finance_report_other_fee）：全部管报数据类型 1~14 都会返回 */
  feeList?: JdFeeVo[];
  /**
   * 京东自营（type=4）/ 天猫国际（type=9）/ 亚马逊（type=10）/ 京东1号店（type=13）共用
   */
  jdList?: JdSalesCostVo[];
  offlineList?: SalesOutDetailsCostVo[];
  onlineList?: FinanceGoodsSalesSummaryAllCostVo[];
  tmcsList?: TmcsSalesCostVo[];
  walmartList?: WalmartRebateQueryVo[];
  /**
   * 天猫闪购（type=6）：只有该列表有值，其余列表为 null；无数据时为 []
   */
  warehouseList?: TmallFlashSaleVo[];
  /**
   * 招行内购（type=7）：字段同 jdList
   */
  zhaohangList?: JdSalesCostVo[];
  /**
   * 宁波银行（type=8）：字段同 jdList
   */
  ningboList?: JdSalesCostVo[];
  /**
   * 沃尔玛山姆（type=11）明细表：出货单 + 退回单明细（逐行）
   */
  walmartDetailList?: WalmartDetailVo[];
  /**
   * 沃尔玛山姆（type=11）利润表：山姆 / 沃尔玛 / 合计 三行利润
   */
  walmartProfitList?: WalmartProfitVo[];
  /**
   * 线下（type=12，U9 应收单）：智创 + 瑞驰合并返回，字段同 jdList，可用每行 org 区分组织；
   * 私域项目组（type=14）也复用该字段返回（org 恒为智创）
   */
  offlineU9List?: JdSalesCostVo[];
  [property: string]: any;
}

/* ==================== 各渠道月账单（分渠道补充） ==================== */

export interface OrderItem {
  asc?: boolean;
  column?: string;
  [property: string]: any;
}

// ----- 支付宝 -----
export interface FinanceZfbBillInfoPageReq {
  alipayMerchantNo?: string;
  billDate?: string;
  companyName?: string;
  financeZfbBillConfigId?: number;
  generateStatus?: number;
  merchantName?: string;
  pageNum?: number;
  pageSize?: number;
  /**
   * 平台，传中文：拼多多 / 抖音 / 天猫 / 小红书 / 支付宝
   */
  platform?: string;
  shopName?: string;
  [property: string]: any;
}

export interface FinanceZfbBillInfoVo {
  alipayMerchantNo?: string;
  beginningBalance?: number;
  billDate?: string;
  companyName?: string;
  createdAt?: string;
  endingBalance?: number;
  /**
   * 财务收入（元）
   */
  financeIncome?: number;
  /**
   * 财务支出（元）
   */
  financeExpense?: number;
  /**
   * 店铺收入（元）
   */
  shopIncome?: number;
  /**
   * 店铺退款（元）
   */
  shopRefund?: number;
  /**
   * 推广金额（元）
   */
  promotionAmount?: number;
  fileUrl?: string;
  /**
   * 账单文件 URL 列表（与 fileNames 一一对应）
   */
  fileUrls?: string[] | null;
  /**
   * 账单文件名称列表（与 fileUrls 一一对应）
   */
  fileNames?: string[] | null;
  fileObjectKey?: string | null;
  financeZfbBillConfigId?: number;
  generateStatus?: number;
  id?: number;
  merchantName?: string;
  shopName?: string;
  shopId?: number | null;
  financeBillConfigId?: number;
  platform?: string;
  updatedAt?: string;
  [property: string]: any;
}

export interface IPageFinanceZfbBillInfoVo {
  asc?: string[];
  ascs?: string[];
  countId?: string;
  current?: number;
  desc?: string[];
  descs?: string[];
  hitCount?: boolean;
  isSearchCount?: boolean;
  maxLimit?: number;
  optimizeCountSql?: boolean;
  orders?: OrderItem[];
  pages?: number;
  records?: FinanceZfbBillInfoVo[];
  searchCount?: boolean;
  size?: number;
  total?: number;
  [property: string]: any;
}

// ----- 拼多多（待补） -----
// ----- 抖音（待补） -----
// ----- 天猫（待补） -----
// ----- 小红书（待补） -----

/**
 * 生成支付宝月账单请求
 *
 * 列表模式：只传 billDate（不生成、不消耗 20 分钟冷却）
 * 触发模式：传 billDate + configIds（按顺序串行生成，成功后间隔 60 秒）
 */
export interface FinanceZfbBillGenerateReq {
  /**
   * 账单日期，格式：yyyy-MM
   */
  billDate: string;
  /**
   * 要生成账单的支付宝账户配置 ID（取自 accounts[].configId）
   * 不传或空数组 = 列表模式，只返回列表不生成
   */
  configIds?: number[];
  [property: string]: any;
}

/**
 * 生成支付宝月账单 - 可选账户
 */
export interface FinanceZfbBillGenerateAccountVo {
  /** 账单配置 ID，触发时放进 configIds */
  configId: number;
  /** 授权商家名称 */
  merchantName?: string;
  /** 支付宝商户号 */
  alipayMerchantNo?: string;
  /** 对应店铺名称 */
  shopName?: string;
  /** 公司名称 */
  companyName?: string;
  /** 账户名 */
  accountName?: string;
  /** 别名（可能为 null） */
  alisa?: string | null;
  /** 是否已配置访问令牌；false 的账号无法生成，前端置灰不可选 */
  tokenConfigured?: boolean;
  /** 该账单月份已存在的账单状态；null 表示尚未生成 */
  generateStatus?: number | null;
  [property: string]: any;
}

/**
 * 生成支付宝月账单 - 返回结构
 */
export interface FinanceZfbBillGenerateVo {
  /** 本次调用是否已成功触发后台生成（列表模式、冷却中、生成中均为 false） */
  triggered: boolean;
  /** 当前是否允许触发；前端按钮可用性以此为准 */
  canTrigger: boolean;
  /** 是否有生成任务正在后台执行 */
  generating: boolean;
  /** 下次可触发时间，格式 yyyy-MM-dd HH:mm:ss；可立即触发时为 null */
  nextTriggerTime: string | null;
  /** 冷却剩余秒数，可直接做倒计时；0 表示可触发 */
  cooldownRemainingSeconds: number;
  /** 本次提交生成的账号数（未触发为 0） */
  submittedCount: number;
  /** 提示文案，可直接 toast 展示 */
  message: string;
  /** 可选账号列表，仅列表模式返回（触发模式为 null） */
  accounts: FinanceZfbBillGenerateAccountVo[] | null;
  [property: string]: any;
}

/**
 * 账单配置列表（不分页）
 * /oms/finance/bill-config/list 返回
 */
export interface FinanceZfbBillConfig {
  accessToken?: string;
  alipayMerchantNo?: string;
  appId?: string;
  companyName?: string;
  createdAt?: string;
  id?: number;
  isDel?: number;
  merchantName?: string;
  platform?: string;
  shopName?: string;
  updatedAt?: string;
  [property: string]: any;
}

/**
 * 上传账单导入结果
 * /oms/finance/tm-bill/upload 等上传类接口返回
 */
export interface FinanceChannelExtendCostImportVo {
  /**
   * 错误信息列表
   */
  errorMessages?: string[];
  /**
   * 失败数
   */
  failCount?: number;
  /**
   * 处理日志
   */
  logs?: string[];
  /**
   * 是否成功
   */
  success?: boolean;
  /**
   * 成功导入数
   */
  successCount?: number;
  /**
   * 总记录数
   */
  totalCount?: number;
  [property: string]: any;
}

/**
 * 微信/微盟流水汇总行
 * /oms/finance/wx-bill/upload、/oms/finance/wm-bill/upload 返回 summary 数组元素
 */
export interface LedgerSummaryRowVo {
  /**
   * 收支类型（收入/支出；总计行为空）
   */
  accountType?: string;
  /**
   * 汇总金额（元）
   */
  amount?: number;
  /**
   * 业务类型（交易/扣除交易手续费/退款/提现；总计行固定为"总计"）
   */
  businessType?: string;
  /**
   * 分类（收款/交易手续费/提现/其他）
   */
  category?: string;
  /**
   * 费用分类（其他/平台费用）
   */
  expenseCategory?: string;
  [property: string]: any;
}

/**
 * 微信/微盟账单导入结果
 * /oms/finance/wx-bill/upload、/oms/finance/wm-bill/upload 返回
 */
export interface FinanceLedgerBillUploadVo {
  /**
   * 渠道编码（wx=微信/星云有客，wm=微盟），对应 finance_channel_extend_cost.channel
   */
  channel?: string;
  /**
   * 错误信息列表
   */
  errorMessages?: string[];
  /**
   * 失败数
   */
  failCount?: number;
  /**
   * 处理日志
   */
  logs?: string[];
  /**
   * 是否成功
   */
  success?: boolean;
  /**
   * 成功导入数
   */
  successCount?: number;
  /**
   * 按(业务类型,收支类型)汇总的表格行（含总计行）
   */
  summary?: LedgerSummaryRowVo[];
  /**
   * 总记录数
   */
  totalCount?: number;
  [property: string]: any;
}

/**
 * 上传微信/微盟账单请求
 * billDate / financeBillConfigId 走 query string，file 走 multipart body
 */
export interface FinanceWxWmBillUploadReq {
  /**
   * 账单日期，格式：yyyy-MM
   */
  billDate: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 流水文件（xlsx/csv，表头第1列"记账时间"）
   */
  file: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 上传天猫账单请求
 */
export interface FinanceTmBillUploadReq {
  /**
   * 渠道（tm）
   */
  channel: string;
  /**
   * 账单日期，格式：yyyy-MM
   */
  date: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 账单文件（Excel/CSV）
   */
  file: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 上传拼多多账单请求
 */
export interface FinancePddBillUploadReq {
  /**
   * 渠道（pdd）
   */
  channel: string;
  /**
   * 账单日期，格式：yyyy-MM
   */
  date: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 账单文件（Excel/CSV）
   */
  file: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 上传抖音账单请求
 */
export interface FinanceDyBillUploadReq {
  /**
   * 渠道（dy）
   */
  channel: string;
  /**
   * 账单日期，格式：yyyy-MM
   */
  date: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 账单文件（Excel/CSV）
   */
  file: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 新增拼多多推广费请求
 * /oms/finance/channel-extend-cost/pdd-promotion
 */
export interface FinancePddPromotionAddReq {
  /**
   * 日期，格式：yyyy-MM-dd
   */
  date: string;
  /**
   * 账单配置ID（finance_bill_config.id）
   */
  financeBillConfigId: number;
  /**
   * 推广金额（元）
   */
  promotionAmount: number;
  [property: string]: any;
}

/**
 * 上传京东账单请求
 * 京东特殊：一次需要上传 2 个文件 —— 财务汇总表（file1）+ 月账单（file2）
 */
export interface FinanceJdBillUploadReq {
  /**
   * 渠道（jd）
   */
  channel: string;
  /**
   * 账单日期，格式：yyyy-MM
   */
  date: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 账单明细文件（Excel/CSV）
   */
  file1: File;
  /**
   * 财务汇总表文件（Excel/CSV）
   */
  file2: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 上传天猫缺货赔付账单请求
 * /oms/finance/tm-stockout-bill/upload
 * billDate / financeBillConfigId 走 query string，file 走 multipart body
 */
export interface FinanceStockoutBillUploadReq {
  /**
   * 账单日期，格式：yyyy-MM
   */
  billDate: string;
  /**
   * 关联账单配置ID（需已生成当月天猫账单）
   */
  financeBillConfigId: number;
  /**
   * 账单文件（zip/csv/excel，zip 会递归解压）
   */
  file: File;
  [property: string]: any;
}

/**
 * 上传小红书账单请求
 * /oms/finance/xhs-bill/upload
 * billDate / financeBillConfigId 走 query string，file1 / file2 走 multipart body
 */
export interface FinanceXhsBillUploadReq {
  /**
   * 账单日期，格式：yyyy-MM
   */
  billDate: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 贷款明细文件（csv/excel，A1为"创建时间"）
   */
  file1: File;
  /**
   * 订单结算明细文件（csv/excel，A1为"订单号"）
   */
  file2: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 上传快手账单请求
 * /oms/finance/ks-bill/upload
 * billDate / financeBillConfigId 走 query string，file / walletFile / storeZipFile 走 multipart body
 * 快手由「单表上传」改为「双表上传」：订单流水导出(file) + 安心钱包账单(walletFile，可选)
 */
export interface FinanceKsBillUploadReq {
  /**
   * 账单日期，格式：yyyy-MM
   */
  billDate: string;
  /**
   * 关联账单配置ID
   */
  financeBillConfigId: number;
  /**
   * 订单流水导出文件，支持 xlsx/xls/csv/txt/zip（表头 A1 为"商家ID"）；
   * 传 zip 时后端会解出内部表格再解析
   */
  file: File;
  /**
   * 安心钱包账单文件，支持 csv/txt/xlsx/xls/zip（表头 A1 为"账务流水号"）；
   * 可选，不传则跳过运费险解析
   */
  walletFile?: File;
  /**
   * 归档用的原始压缩包（如"货款账单.zip"），可选；传入后下载链接即为该 zip
   */
  storeZipFile?: File;
  /**
   * 期初余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  beginningBalance?: number | string | null;
  /**
   * 期末余额（元）。不传/空串则沿用库中已有值，首次新建且不传记 0
   */
  endingBalance?: number | string | null;
  [property: string]: any;
}

/**
 * 各渠道月账单 /zfb-bill/page 的 channel 取值映射：
 * 其余渠道（支付宝/拼多多/抖音/天猫/小红书/京东/快手）与 platform 一致。
 * 微信/微盟本地联调时按后端排期传中文「微信」「微盟」（原 wx/wm），后端调整后可改回。
 */
export const ZFB_BILL_CHANNEL_MAP: Record<string, string> = {
  微信: '微信',
  微盟: '微盟',
};

/**
 * 余额字段（期初 / 期末）入参
 */
export interface BillBalanceFields {
  beginningBalance?: number | string | null;
  endingBalance?: number | string | null;
}

/**
 * 把期初 / 期末余额追加到 multipart 表单。
 * 规则（与后端一致）：传了（非空）就覆盖库中值；没传 / 空串 -> 不追加该字段，
 * 后端沿用库中已有余额（首次新建且未传记 0）。显式传 0 表示把余额改成 0，所以 0 必须传。
 */
function appendBalanceFields(formData: FormData, data: BillBalanceFields) {
  const append = (key: 'beginningBalance' | 'endingBalance', value?: number | string | null) => {
    if (value === undefined || value === null) return;
    const str = String(value).trim();
    if (str === '') return;
    if (typeof value === 'number' && Number.isNaN(value)) return;
    formData.append(key, str);
  };
  append('beginningBalance', data.beginningBalance);
  append('endingBalance', data.endingBalance);
}

/**
 * 报表 API（管报数据 + 各渠道月账单）
 */
export class ManagementReportApi {
  /**
   * 月度汇总及利润表 - 数据准备情况
   * GET /oms/management-report/calc/prepare-status?yearMonth=yyyy-MM
   */
  static async getCalcPrepareStatus(
    yearMonth: string,
  ): Promise<ResponseData<ManagementReportPrepareStatusVo>> {
    return omsRequest.get('/management-report/calc/prepare-status', {
      params: { yearMonth },
      showErrorMessage: false,
    });
  }

  /* ---- 月度汇总及利润表（大管报计算） ---- */
  /**
   * 生成管报费用计算报表（每次生成分配新版本号入库）
   * POST /oms/management-report/calc
   */
  static async calcReport(
    params: ManagementReportCalcReportReq,
  ): Promise<ResponseData<ManagementReportCalcReportResultVo>> {
    return omsRequest.post('/management-report/calc', params, {
      timeout: HEAVY_TASK_TIMEOUT,
    });
  }

  /**
   * 查询某月已生成的管报版本列表（按版本号倒序）
   * GET /oms/management-report/calc/versions?yearMonth=yyyy-MM
   */
  static async getCalcVersions(
    yearMonth: string,
  ): Promise<ResponseData<ManagementReportResultVersionVo[]>> {
    return omsRequest.get('/management-report/calc/versions', {
      params: { yearMonth },
      showErrorMessage: false,
    });
  }

  /**
   * 查询某月指定版本的管报行数据（version 不传时取最新版本）
   * GET /oms/management-report/calc/version?yearMonth=yyyy-MM&version=N
   */
  static async getCalcReportByVersion(
    yearMonth: string,
    version?: string,
  ): Promise<ResponseData<ManagementReportCalcRowVo[]>> {
    return omsRequest.get('/management-report/calc/version', {
      params: { yearMonth, version },
      timeout: HEAVY_TASK_TIMEOUT,
    });
  }

  /* ---- 管报数据查询 ---- */
  static async query(
    params: ManagementReportQueryReq,
  ): Promise<ResponseData<ManagementReportQueryVo>> {
    return omsRequest.post('/management-report/query', params, {
      // 管报是按整月拉全量明细（线上/线下/沃尔玛等 10+个列表），
      // 是页面「下载」的数据源，实测包越大耗时越长，按导出超时放宽。
      timeout: EXPORT_TIMEOUT,
    });
  }

  /**
   * 管报数据查询 - 下载收入明细汇总（整合大管报同源数据）
   * GET /oms/management-report/income-detail/download?yearMonth=yyyy-MM
   */
  static async downloadIncomeDetailSummary(yearMonth: string): Promise<Blob> {
    const resp = await omsRequest.get('/management-report/income-detail/download', {
      params: { yearMonth },
      responseType: 'blob',
      showLoading: false,
      showErrorMessage: false,
      timeout: EXPORT_TIMEOUT,
    });
    return resp as unknown as Blob;
  }

  /* ---- U9 应收单（按核算组织上传：智创 / 瑞驰） ---- */
  /**
   * 上传 U9 应收单原始数据（按组织）
   * POST /oms/finance/u9-receivable/upload?org=智创&month=yyyy-MM（multipart/form-data）
   *
   * - org / month 走 **query**（axios params 会自动 URL 编码），file 走 multipart body。
   *   ⚠️ org 不要放表单字段：中文按 multipart 提交时会被部分客户端按 GBK 编码，后端收到乱码直接 400。
   * - 后端按组织接收后自动拆渠道（京东自营 / 亚马逊 / 天猫国际 / 线下），每个渠道按「组织 + 渠道 + 月份」整月覆盖。
   * - channel=私域项目组 时：org 固定智创，整份文件强制归入私域项目组（不做自动拆分）。
   * - 返回各渠道入库行数统计，如 { "京东自营": 127, "线下": 2705 }（不再是列表）。
   */
  static async uploadU9Receivable(
    data: U9ReceivableUploadReq,
  ): Promise<ResponseData<U9ReceivableUploadResult>> {
    const formData = new FormData();
    formData.append('file', data.file);
    return omsRequest.post('/finance/u9-receivable/upload', formData, {
      params: {
        org: data.org,
        month: data.month,
        channel: data.channel,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      // 解析 + 成本匹配可能较慢（600KB / 5000+ 行），单独放宽超时
      timeout: 1000 * 60 * 30,
      showLoading: false,
    });
  }

  /**
   * 已入库的数据类型列表
   * POST /oms/finance/u9-receivable/types
   */
  static async getU9ReceivableTypes(): Promise<ResponseData<string[]>> {
    return omsRequest.post('/finance/u9-receivable/types');
  }

  /**
   * 上传业务员渠道表（线下专用，与应收单分开上传）
   * POST /oms/finance/u9-receivable/salesman/upload?month=yyyy-MM（multipart/form-data）
   *
   * - 表格固定样式：日期 / 客户名称 / 业务员 / 渠道（表头可在前 10 行内，按列名识别）
   * - 必需列：日期、客户名称；业务员 / 渠道至少有一列
   * - month 走 query（可选）：不传则处理文件里所有月份
   * - 覆盖索引是「日期 + 客户名称」，命中只改业务员与渠道；
   *   同日期同客户出现不同组合会整批 400
   */
  static async uploadSalesmanChannel(
    data: SalesmanChannelUploadReq,
  ): Promise<ResponseData<SalesmanChannelUploadResult>> {
    const formData = new FormData();
    formData.append('file', data.file);
    return omsRequest.post('/finance/u9-receivable/salesman/upload', formData, {
      // month 一般不传：后端按文件里的「日期」列自动归月，一次处理文件内所有月份。
      // 只有需要「只处理某一个月」时才传，传了会忽略文件里其它月份的行。
      params: data.month ? { month: data.month } : undefined,
      headers: { 'Content-Type': 'multipart/form-data' },
      // 大文件解析可能较慢，单独放宽超时
      timeout: 1000 * 60 * 10,
      showLoading: false,
    });
  }

  /**
   * 追加 / 更新一条费用（推荐）
   * POST /oms/finance/jd-fee/add
   * 按 type + yearMonth + category + name upsert，不影响同 type+年月的其它费用
   */
  static async addJdFee(params: JdFeeAddReq): Promise<ResponseData<JdFeeVo>> {
    return omsRequest.post('/finance/jd-fee/add', params);
  }

  /**
   * 保存 / 更新其他费用（type 为全部管报数据类型 1~14）
   * POST /oms/finance/jd-fee/save
   * 按 type + yearMonth 整份覆盖（会先删除该年月全部费用，费用每月一笔）
   */
  static async saveJdFee(params: JdFeeSaveReq): Promise<ResponseData<JdFeeVo[]>> {
    return omsRequest.post('/finance/jd-fee/save', params);
  }

  /**
   * 精确查询其他费用（type 为全部管报数据类型 1~14）
   * POST /oms/finance/jd-fee/query
   */
  static async queryJdFee(params: JdFeeQueryReq): Promise<ResponseData<JdFeeVo[]>> {
    return omsRequest.post('/finance/jd-fee/query', params);
  }

  /* ---- 天猫超市账单 ---- */
  /**
   * 上传天猫超市账单
   * POST /oms/finance/tmcs/upload（multipart/form-data）
   * 同 type + 月份重传会硬删覆盖；上传时自动写入平台费用
   */
  static async uploadTmcs(data: TmcsUploadReq): Promise<ResponseData<TmcsSalesCostVo[]>> {
    const formData = new FormData();
    formData.append('billFile', data.billFile);
    if (data.goodsFile) {
      formData.append('goodsFile', data.goodsFile);
    }
    formData.append('type', String(data.type ?? 5));
    formData.append('month', data.month);
    return omsRequest.post('/finance/tmcs/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 账单约 10MB，解析 + 成本匹配较慢，单独放宽超时
      timeout: 1000 * 60 * 30,
      showLoading: false,
    });
  }

  /**
   * 查询天猫超市账单数据
   * POST /oms/finance/tmcs/query
   */
  static async queryTmcs(
    params: ManagementReportQueryReq,
  ): Promise<ResponseData<TmcsSalesCostVo[]>> {
    return omsRequest.post('/finance/tmcs/query', params);
  }

  /* ---- 沃尔玛山姆（type=11）：月度成本单价 / 物流费 ---- */
  /**
   * 上传某月成本单价 Excel
   * POST /oms/finance/walmart-cost/upload?month=yyyy-MM（multipart/form-data）
   * month 走 query，file 走 multipart body
   * Excel 需含「料号」+「2026」（成品单价）+「包材」+「渠道」列；同月覆盖
   */
  static async uploadWalmartCost(data: {
    month: string;
    file: File;
  }): Promise<ResponseData<number>> {
    const formData = new FormData();
    formData.append('file', data.file);
    return omsRequest.post('/finance/walmart-cost/upload', formData, {
      params: { month: data.month },
      headers: { 'Content-Type': 'multipart/form-data' },
      // Excel 解析可能较慢，单独放宽超时
      timeout: 1000 * 60 * 30,
      showLoading: false,
    });
  }

  /**
   * 查询某月成本单价 + 物流费行
   * POST /oms/finance/walmart-cost/list?month=yyyy-MM&keyword=xxx（参数走 query）
   */
  static async getWalmartCostList(
    params: WalmartCostListReq,
  ): Promise<ResponseData<WalmartCostVo[]>> {
    return omsRequest.post('/finance/walmart-cost/list', undefined, { params });
  }

  /**
   * 新增 / 更新单条成本单价（channel 同时维护渠道）
   * POST /oms/finance/walmart-cost/save?month=&materialNo=&costPrice=&goodsName=&channel=（参数走 query）
   */
  static async saveWalmartCost(params: WalmartCostSaveReq): Promise<ResponseData<WalmartCostVo>> {
    return omsRequest.post('/finance/walmart-cost/save', undefined, { params });
  }

  /**
   * 批量新增到新月份：只复制 kind=成本单价 行，targetMonth 已存在的料号跳过
   * POST /oms/finance/walmart-cost/copy?sourceMonth=&targetMonth=（参数走 query）
   * 返回本次新增条数
   */
  static async copyWalmartCost(params: WalmartCostCopyReq): Promise<ResponseData<number>> {
    return omsRequest.post('/finance/walmart-cost/copy', undefined, { params });
  }

  /**
   * 删除成本单价 / 物流费（id 或 month + materialNo）
   * POST /oms/finance/walmart-cost/delete?id=&month=&materialNo=（参数走 query）
   */
  static async deleteWalmartCost(params: WalmartCostDeleteReq): Promise<ResponseData<boolean>> {
    return omsRequest.post('/finance/walmart-cost/delete', undefined, { params });
  }

  /**
   * 录入 / 更新某月某渠道物流费（含税）
   * POST /oms/finance/walmart-cost/logistics-save?month=&channel=&amount=（参数走 query）
   */
  static async saveWalmartLogistics(
    params: WalmartLogisticsSaveReq,
  ): Promise<ResponseData<WalmartCostVo>> {
    return omsRequest.post('/finance/walmart-cost/logistics-save', undefined, { params });
  }

  /* ---- 沃尔玛山姆（type=11）：三份原始单上传 ---- */
  /**
   * 上传出货 / 退回 / 销售订单三份原始单
   * POST /oms/finance/walmart-sam/upload（multipart/form-data）
   * 三个文件均可选，同类型同月覆盖重传；返回入库行数
   */
  static async uploadWalmartSamFiles(data: WalmartSamUploadReq): Promise<ResponseData<number>> {
    const formData = new FormData();
    formData.append('month', data.month);
    if (data.chuhuoFile) {
      formData.append('chuhuoFile', data.chuhuoFile);
    }
    if (data.tuihuiFile) {
      formData.append('tuihuiFile', data.tuihuiFile);
    }
    if (data.orderFile) {
      formData.append('orderFile', data.orderFile);
    }
    return omsRequest.post('/finance/walmart-sam/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 三份 Excel 解析 + 成本匹配较慢，单独放宽超时
      timeout: 1000 * 60 * 30,
      showLoading: false,
    });
  }

  /* ---- 各渠道月账单 ---- */
  /**
   * 各渠道月账单 - 分页查询
   * 统一调用 /zfb-bill/page 接口，通过 platform 参数区分渠道（拼多多/抖音/天猫/小红书/支付宝）
   */
  static async getZfbBillPage(
    params: FinanceZfbBillInfoPageReq,
  ): Promise<ResponseData<IPageFinanceZfbBillInfoVo>> {
    // 本地测试
    return billRequest.post(
      '/finance/zfb-bill/page',
      {
        ...params,
        // channel 必传：优先取调用方显式传入的 channel；否则按映射（微信=wx、微盟=wm），其余渠道与 platform 一致
        channel: params.channel || (ZFB_BILL_CHANNEL_MAP[params.platform || ''] ?? params.platform),
      },
      {
        // 导出用例会用 pageSize=9999 / 500 拉整月全量账单，
        // 属于导出取数环节，按导出超时放宽
        timeout: EXPORT_TIMEOUT,
      },
    );
  }
  /**
   * 各渠道月账单 - 生成
   * 统一调用 /zfb-bill/generate 接口，通过 platform 参数区分渠道
   */
  static async generateZfbBill(
    params: FinanceZfbBillGenerateReq,
  ): Promise<ResponseData<FinanceZfbBillGenerateVo>> {
    // 本地测试
    return billRequest.post('/finance/zfb-bill/generate', params);
  }
  /**
   * 各渠道月账单 - 批量下载（后端代理打包为 ZIP 返回，避免 OSS CORS 限制）
   * 后端实现思路：接收 ids 列表，服务端到 OSS 拉取文件，打包成 zip 流式返回（Content-Type: application/zip）
   * channel 可选：微信/微盟 platform 同为「微信」，需要显式传 channel 区分（微盟传「微盟」）
   */
  static async batchDownloadZfbBill(params: {
    ids: number[];
    platform?: string;
    channel?: string;
  }): Promise<Blob> {
    const resp = await billRequest.post('/finance/zfb-bill/batch-download', params, {
      responseType: 'blob',
      // 支付宝账户多、账单文件大，服务端要逐个到 OSS 拉取再打包成 zip，
      // 属于重任务，60 秒默认超时必定不够（支付宝渠道就是卡在这里）
      timeout: HEAVY_TASK_TIMEOUT,
    });
    return resp as unknown as Blob;
  }
  /**
   * 各渠道月账单 - 导出所有账单文件（后端代理打包 ZIP 返回，避免 OSS CORS 限制）
   * GET /oms/finance/bill/download?billDate=yyyy-MM&platform=...
   * 入参：{ billDate: yyyy-MM, platform? }（platform 为空则下载所有平台）
   * 返回：zip Blob（服务端按账单日期/平台到 OSS 拉取全部账单文件打包）
   */
  static async downloadBills(params: {
    /** 账单日期，格式 yyyy-MM */
    billDate: string;
    /** 平台（可选，为空则下载所有平台） */
    platform?: string;
    /** 渠道（可选，微信/微盟 platform 同为「微信」时用于区分） */
    channel?: string;
  }): Promise<Blob> {
    const resp = await billRequest.get('/finance/bill/download', {
      params,
      responseType: 'blob',
      showLoading: false,
      // 各渠道批量打包耗时差异大：支付宝账户多、月账单文件大，服务端逐个到 OSS 拉取
      // 再压缩，60 秒默认超时会导致支付宝渠道稳定超时，按重任务超时放宽
      timeout: HEAVY_TASK_TIMEOUT,
    });
    return resp as unknown as Blob;
  }
  /**
   * 各渠道月账单 - 导出所有渠道店铺收入退款（后端直接生成 Excel 返回）
   * GET /oms/finance/shop-income/download?billDate=yyyy-MM
   * 入参：{ billDate: yyyy-MM }
   * 返回：xlsx Blob（服务端汇总各渠道店铺收入/退款，Content-Disposition 带文件名）
   */
  static async downloadShopIncome(params: {
    /** 账单日期，格式 yyyy-MM */
    billDate: string;
  }): Promise<Blob> {
    const resp = await billRequest.get('/finance/shop-income/download', {
      params,
      responseType: 'blob',
      showLoading: false,
      // 服务端要汇总全部渠道该月账单，耗时较长，按导出超时放宽
      timeout: EXPORT_TIMEOUT,
    });
    return resp as unknown as Blob;
  }
  /**
   * 账单配置列表（不分页）
   * GET /oms/finance/bill-config/list
   */
  static async getBillConfigList(params?: {
    platform?: string;
    shopName?: string;
    channel?: string;
  }): Promise<ResponseData<FinanceZfbBillConfig[]>> {
    // 本地测试
    return billRequest.get('/finance/bill-config/list', {
      params: {
        ...params,
        // channel 必传：优先取调用方显式传入的 channel；否则按映射（微信=wx、微盟=wm），其余与 platform 一致
        channel:
          params?.channel || (ZFB_BILL_CHANNEL_MAP[params?.platform || ''] ?? params?.platform),
      },
    });
  }
  /**
   * 上传天猫账单
   * POST /oms/finance/tm-bill/upload（multipart/form-data）
   * 后端解析账单比较耗时（10+ 分钟），单独把超时拉到 1 小时
   */
  static async uploadTmallBill(
    data: FinanceTmBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('channel', data.channel);
    formData.append('date', data.date);
    formData.append('financeBillConfigId', String(data.financeBillConfigId));
    formData.append('file', data.file);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/tm-bill/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 单接口覆盖：1 小时超时（默认实例只有 1 分钟）
      timeout: 1000 * 60 * 60,
      // 关闭 axios 进度条 UI（任务卡自己有 spinner）
      showLoading: false,
    });
  }
  /**
   * 上传抖音账单
   * POST /oms/finance/dy-bill/upload（multipart/form-data）
   * 后端解析账单比较耗时（10+ 分钟），单独把超时拉到 1 小时
   */
  static async uploadDouyinBill(
    data: FinanceDyBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('channel', data.channel);
    formData.append('date', data.date);
    formData.append('financeBillConfigId', String(data.financeBillConfigId));
    formData.append('file', data.file);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/dy-bill/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 单接口覆盖：1 小时超时（默认实例只有 1 分钟）
      timeout: 1000 * 60 * 60,
      // 关闭 axios 进度条 UI（任务卡自己有 spinner）
      showLoading: false,
    });
  }
  /**
   * 上传京东账单
   * POST /oms/finance/jd-bill/upload（multipart/form-data）
   * 京东一次需要上传 2 个文件：财务汇总表 file1 + 月账单 file2
   * 后端解析账单比较耗时（10+ 分钟），单独把超时拉到 1 小时
   */
  static async uploadJdBill(
    data: FinanceJdBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('channel', data.channel);
    formData.append('date', data.date);
    formData.append('financeBillConfigId', String(data.financeBillConfigId));
    formData.append('file1', data.file1);
    formData.append('file2', data.file2);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/jd-bill/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 单接口覆盖：1 小时超时（默认实例只有 1 分钟）
      timeout: 1000 * 60 * 60,
      // 关闭 axios 进度条 UI（任务卡自己有 spinner）
      showLoading: false,
    });
  }
  /**
   * 上传天猫缺货赔付账单
   * POST /oms/finance/tm-stockout-bill/upload
   * billDate / financeBillConfigId 走 query string，file 走 multipart body
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadStockoutBill(
    data: FinanceStockoutBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('file', data.file);
    return billRequest.post('/finance/tm-stockout-bill/upload', formData, {
      params: {
        billDate: data.billDate,
        financeBillConfigId: data.financeBillConfigId,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }
  /**
   * 上传小红书账单
   * POST /oms/finance/xhs-bill/upload（multipart/form-data）
   * billDate / financeBillConfigId 走 query string，file1 / file2 走 multipart body
   * 小红书一次需要上传 2 个文件：贷款明细（file1）+ 订单结算明细（file2）
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadXhsBill(
    data: FinanceXhsBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('file1', data.file1);
    formData.append('file2', data.file2);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/xhs-bill/upload', formData, {
      params: {
        billDate: data.billDate,
        financeBillConfigId: data.financeBillConfigId,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }

  /**
   * 上传拼多多账单
   * POST /oms/finance/pdd-bill/upload（multipart/form-data）
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadPddBill(
    data: FinancePddBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('channel', data.channel);
    formData.append('date', data.date);
    formData.append('financeBillConfigId', String(data.financeBillConfigId));
    formData.append('file', data.file);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/pdd-bill/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }
  /**
   * 上传快手账单
   * POST /oms/finance/ks-bill/upload（multipart/form-data）
   * billDate / financeBillConfigId 走 query string，file / walletFile / storeZipFile 走 multipart body
   * file = 订单流水导出（或含它的 zip）；walletFile = 安心钱包账单（可选，用于运费险解析）；
   * storeZipFile = 归档原始压缩包（可选）
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadKsBill(
    data: FinanceKsBillUploadReq,
  ): Promise<ResponseData<FinanceChannelExtendCostImportVo>> {
    const formData = new FormData();
    formData.append('file', data.file);
    if (data.walletFile) {
      formData.append('walletFile', data.walletFile);
    }
    if (data.storeZipFile) {
      formData.append('storeZipFile', data.storeZipFile);
    }
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/ks-bill/upload', formData, {
      params: {
        billDate: data.billDate,
        financeBillConfigId: data.financeBillConfigId,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }
  /**
   * 上传微信账单
   * POST /oms/finance/wx-bill/upload（multipart/form-data）
   * billDate / financeBillConfigId 走 query string，file 走 multipart body
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadWxBill(
    data: FinanceWxWmBillUploadReq,
  ): Promise<ResponseData<FinanceLedgerBillUploadVo>> {
    const formData = new FormData();
    formData.append('file', data.file);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/wx-bill/upload', formData, {
      params: {
        billDate: data.billDate,
        financeBillConfigId: data.financeBillConfigId,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }
  /**
   * 上传微盟账单
   * POST /oms/finance/wm-bill/upload（multipart/form-data）
   * billDate / financeBillConfigId 走 query string，file 走 multipart body
   * 后端解析账单比较耗时，单独把超时拉到 1 小时
   */
  static async uploadWmBill(
    data: FinanceWxWmBillUploadReq,
  ): Promise<ResponseData<FinanceLedgerBillUploadVo>> {
    const formData = new FormData();
    formData.append('file', data.file);
    appendBalanceFields(formData, data);
    return billRequest.post('/finance/wm-bill/upload', formData, {
      params: {
        billDate: data.billDate,
        financeBillConfigId: data.financeBillConfigId,
      },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 1000 * 60 * 60,
      showLoading: false,
    });
  }

  /**
   * 新增拼多多推广费
   * POST /oms/finance/channel-extend-cost/pdd-promotion
   */
  static async addPddPromotion(data: FinancePddPromotionAddReq): Promise<ResponseData<boolean>> {
    // 本地测试
    return billRequest.post('/finance/channel-extend-cost/pdd-promotion', data);
  }
}

export default ManagementReportApi;
