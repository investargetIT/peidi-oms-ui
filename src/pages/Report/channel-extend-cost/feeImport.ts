import dayjs from 'dayjs';
import ChannelExtendCostApi, {
  type FinanceFeeReportImportItem,
  type FinanceFeeReportImportReq,
} from '@/services/channelExtendCostApi';
import {
  getPromotionDisplayName,
  groupPromotionRows,
  splitStatData,
} from './common/promotionFee';
import { buildStatResult } from './common/statBuilder';
import { buildZfbDetailRows } from './zfb/batchStatBuilder';
import { buildTmallDetailRows } from './tmall/batchStatBuilder';
import {
  getDyCategoryMeta,
  getDyDetailColumnNames,
  getDyExpenseSummaryRows,
  getDySummaryRow,
} from './dy/batchStatBuilder';
import { buildJdStat, getMonthRange } from './jd/batchStatBuilder';
import { buildXhsStat } from './xhs/batchStatBuilder';
import { buildKuaishouStat } from './kuaishou/batchStatBuilder';
import { buildWxStat } from './wechat/batchStatBuilder';
import { buildWmStat } from './weimob/batchStatBuilder';
import {
  ensureCustomFeeMappingsLoaded,
  resolveCustomFeeClassification,
} from './common/customFeeMapping';

/**
 * 管报费用回填 - 前端取数/采集
 *
 * 人工在「渠道推广费用」页面选择月份、勾选在渠道推广费用中出现的店铺后：
 *   - 按各渠道费用统计口径重新取数（与弹窗展示同源，但不再依赖后端 finance_fee_mapping 分类）；
 *   - 一级/二级字段直接取各渠道前端展示字段：
 *       天猫：账单明细汇总 费用分类 / 分类（zfb 与 tm 合并，平台统一「天猫」）；
 *       拼多多：业务编码明细 分类 / 管报名称；
 *       抖音：汇总费用（业务编码费用汇总）分类 / 管报名称；
 *       京东：费用分类统计 分类 / 管报名称；
 *       小红书 / 快手：费用统计 分类 / 管报名称；
 *       微信 / 微盟：费用统计 费用分类 / 分类；
 *       平台推广费区块：一级「推广费用」，二级「站内推广费用名称」；
 *   - 各明细按带符号净额汇总到 平台+店铺+一级+二级，并取反为费用口径（正常费用为正，退款/冲减为负）回填。
 */

export interface FeeGroupSourceRecord {
  rawChannel: string;
  rawShopId: number;
  wdtName?: string;
  shopName?: string;
  financeBillConfigId?: number;
  yearMonth?: string;
}

export interface FeeImportShopGroup {
  key: string;
  platform: string;
  shopId: number;
  shopName: string;
  channels: string[];
  records: FeeGroupSourceRecord[];
}

interface FeeAcc {
  platform: string;
  shopId: number;
  firstLevel: string;
  secondLevel: string;
  businessDesc?: string;
  amount: number;
}

export function canonicalPlatform(raw?: string | null): string {
  const p = (raw || '').trim();
  if (!p) return '';
  if (['支付宝', '天猫', '天猫聚合', '天猫支付宝', 'zfb', 'tm'].includes(p)) {
    return '天猫';
  }
  return p;
}

/** 判断某条店铺账单来源属于天猫支付宝(zfb) 还是天猫聚合(tm) */
function tmallSourceKind(rawChannel?: string | null): 'zfb' | 'tm' {
  const c = (rawChannel || '').trim();
  if (c === '支付宝' || c === 'zfb') return 'zfb';
  return 'tm';
}

/**
 * 费用表金额口径：渠道净额（收入为正、支出为负）取反。
 * 正常费用支出为正数，退款/退款退费等冲减项为负数，费用表允许正有负。
 */
const feeReportAmountOfNet = (netAmount: number) => -netAmount;

/** 拉取某月渠道推广费用出现的店铺账单行（/group/page，分页拉全） */
export async function fetchFeeGroupPageRows(yearMonth: string): Promise<any[]> {
  const pageSize = 200;
  const all: any[] = [];
  for (let pageNum = 1; pageNum <= 100; pageNum++) {
    const res: any = await ChannelExtendCostApi.getGroupPage({
      pageNum,
      pageSize,
      yearMonth,
    } as any);
    if (!res || res.code !== 200) {
      throw new Error(res?.msg || '获取渠道推广费用店铺列表失败');
    }
    const records: any[] = res.data?.records || [];
    all.push(...records);
    const total = Number(res.data?.total);
    if (records.length === 0 || !Number.isFinite(total) || all.length >= total) {
      break;
    }
  }
  return all;
}

/**
 * 把 /group/page 原始行按「平台+店铺」归并成可勾选店铺：
 *   - 平台库存/渠道统一「天猫」（支付宝、天猫聚合、天猫支付宝均归天猫）；
 *   - 同一店铺的多个来源记录（zfb/tm 等）都保留在 records 中，回填时一起取数合并。
 */
export function buildFeeImportShopGroups(records: any[]): FeeImportShopGroup[] {
  const map = new Map<string, FeeImportShopGroup>();
  const seenSource = new Set<string>();

  (records || []).forEach((rec) => {
    if (!rec) return;
    const rawChannel = String(rec.channel || rec.platform || '').trim();
    const platform = canonicalPlatform(rawChannel);
    const rawShopId = Number(rec.shopId);
    if (!platform || !Number.isFinite(rawShopId)) return;
    const shopId = rawShopId;
    const key = `${platform}|${shopId}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        platform,
        shopId,
        shopName: '',
        channels: [],
        records: [],
      };
      map.set(key, group);
    }
    if (rawChannel && !group.channels.includes(rawChannel)) {
      group.channels.push(rawChannel);
    }
    const cfgId = rec.financeBillConfigId;
    const sourceKey = `${rawChannel}|${rawShopId}|${cfgId ?? ''}|${rec.yearMonth ?? ''}`;
    if (!seenSource.has(sourceKey)) {
      seenSource.add(sourceKey);
      group.records.push({
        rawChannel,
        rawShopId,
        wdtName: rec.wdtName,
        shopName: rec.shopName,
        financeBillConfigId: cfgId == null ? undefined : Number(cfgId),
        yearMonth: rec.yearMonth,
      });
    }
  });

  const groups = Array.from(map.values());
  groups.forEach((g) => {
    // 店名取 canonical 店铺的 wdt_name（优先同 shopId 的记录）
    const sameShop = g.records.find((r) => r.rawShopId === g.shopId && r.wdtName);
    if (sameShop?.wdtName) {
      g.shopName = String(sameShop.wdtName).trim();
      return;
    }
    const anyWdt = g.records.find((r) => r.wdtName);
    if (anyWdt?.wdtName) {
      g.shopName = String(anyWdt.wdtName).trim();
      return;
    }
    const cfgShop = g.records.find((r) => r.shopName);
    g.shopName = cfgShop?.shopName ? String(cfgShop.shopName).trim() : '';
  });

  // 平台顺序：天猫、拼多多、抖音、京东、小红书、快手、微信、微盟
  const order = ['天猫', '拼多多', '抖音', '京东', '小红书', '快手', '微信', '微盟'];
  groups.sort((a, b) => {
    const oa = order.indexOf(a.platform);
    const ob = order.indexOf(b.platform);
    return (oa === -1 ? 99 : oa) - (ob === -1 ? 99 : ob) || a.shopId - b.shopId;
  });
  return groups;
}

/** 拉取某渠道的推广费（各平台推广费）并加入汇总 */
async function collectPromotionFees(
  yearMonth: string,
  platform: string,
  shopId: number,
  channelForApi: string,
  addSigned: (
    platform: string,
    shopId: number,
    firstLevel: string,
    secondLevel: string,
    amount: number,
  ) => void,
  apiShopId: number = shopId,
) {
  try {
    const res: any = await ChannelExtendCostApi.getCostCategoryStat({
      shopId: apiShopId,
      yearMonth,
      channel: channelForApi,
    });
    if (!res || res.code !== 200 || !Array.isArray(res.data)) return;
    const { promotionRows } = splitStatData(res.data);
    const groups = groupPromotionRows(promotionRows);
    groups.forEach((group) => {
      const expense = group.values['本月支出:推广费合计'];
      if (typeof expense !== 'number' || !Number.isFinite(expense) || expense === 0) return;
      // 天猫/支付宝取接口 accountName（万相台无界等）；拼多多=推广费、抖音=巨量千川服务费、京东=京准通
      const promotionName =
        getPromotionDisplayName(platform, group.accountName) ||
        group.accountName ||
        '站内推广费';
      addSigned(platform, shopId, '推广费用', promotionName, expense);
    });
  } catch (e) {
    // 推广费只是补充数据，失败不阻断主费用回填
    console.warn('获取推广费失败（已忽略）', { platform, shopId, yearMonth }, e);
  }
}

/**
 * 采集所选店铺的管报费用行并提交后端
 */
export async function collectAndSubmitFeeRows(args: {
  yearMonth: string;
  groups: FeeImportShopGroup[];
  onProgress?: (text: string) => void;
}): Promise<{
  rows: FinanceFeeReportImportItem[];
  resp: FinanceFeeReportImportReq;
  result: any;
}> {
  const { yearMonth, groups, onProgress } = args;
  // 先加载用户维护的业务自定义映射（其他/空自动归类）
  await ensureCustomFeeMappingsLoaded(true);
  const accMap = new Map<string, FeeAcc>();

  const addSigned = (
    platform: string,
    shopId: number,
    firstLevel: string,
    secondLevel: string,
    amount: number,
    businessDesc?: string,
  ) => {
    let f = String(firstLevel ?? '').trim();
    let s = String(secondLevel ?? '').trim();
    const desc = String(businessDesc ?? '').trim();
    // 分类或名称为「其他」/「空」时，按业务描述查用户维护的自定义映射
    const custom = resolveCustomFeeClassification(platform, f, s, desc);
    if (custom) {
      f = custom.firstLevel;
      s = custom.secondLevel;
    }
    if (!platform || !Number.isFinite(shopId) || !f || !s) return;
    // 仍未匹配自定义映射且一级为「其他」或「空」的行不回填管报费用
    if (f === '其他' || f === '空') return;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount === 0) return;
    const key = `${platform}|${shopId}|${f}|${s}`;
    const acc = accMap.get(key);
    if (acc) {
      acc.amount += amount;
      if (!acc.businessDesc && desc) acc.businessDesc = desc;
    } else {
      accMap.set(key, {
        platform,
        shopId,
        firstLevel: f,
        secondLevel: s,
        businessDesc: desc || undefined,
        amount,
      });
    }
  };

  const seenSourceRecords = new Set<string>();
  const seenPromotionCalls = new Set<string>();

  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi];
    const platform = canonicalPlatform(group.platform);
    const shopId = group.shopId;
    onProgress?.(
      `正在采集 ${platform} ${group.shopName || shopId}（${gi + 1}/${groups.length}）...`,
    );

    for (const record of group.records) {
      const rawShopId = Number(record.rawShopId);
      if (!Number.isFinite(rawShopId)) continue;
      const rawChannel = String(record.rawChannel || '').trim();
      const sourceKey = `${platform}|${shopId}|${rawShopId}|${rawChannel}|${record.financeBillConfigId ?? ''}`;
      if (seenSourceRecords.has(sourceKey)) continue;
      seenSourceRecords.add(sourceKey);

      if (platform === '天猫') {
        const kind = tmallSourceKind(rawChannel);
        const cfgId = record.financeBillConfigId;
        if (cfgId) {
          try {
            const res: any = await ChannelExtendCostApi.getZfbCostStat({
              financeBillConfigId: Number(cfgId),
              billDate: yearMonth,
            });
            if (res && res.code === 200) {
              const rawRows = res.data?.rows || [];
              if (kind === 'zfb') {
                // 支付宝账单明细汇总：费用分类=一级，分类=二级（document_type 原样）
                const detailRows = buildZfbDetailRows(rawRows);
                detailRows.forEach((r) => {
                  addSigned(
                    platform,
                    shopId,
                    r.feeType,
                    r.category,
                    feeReportAmountOfNet((r.totalIncome || 0) + (r.totalExpense || 0)),
                    r.businessDesc || r.category,
                  );
                });
              } else {
                // 天猫聚合账单明细汇总：费用分类=一级，分类=remarkToCategory(备注)=二级
                const detailRows = buildTmallDetailRows(rawRows);
                detailRows.forEach((r) => {
                  addSigned(
                    platform,
                    shopId,
                    r.feeType,
                    r.category,
                    feeReportAmountOfNet((r.totalIncome || 0) + (r.totalExpense || 0)),
                    r.businessDesc || r.remark || r.category,
                  );
                });
              }
            }
          } catch (e) {
            console.error('获取天猫/支付宝账单明细汇总失败', { rawChannel, rawShopId, yearMonth }, e);
          }
        }
        // 天猫聚合账户本身没有站内外推广费，推广费挂在支付宝账单上（天猫支付宝 TAB）
        if (kind === 'zfb') {
          const promoKey = `天猫|${shopId}|zfb|${rawShopId}`;
          if (!seenPromotionCalls.has(promoKey)) {
            seenPromotionCalls.add(promoKey);
            await collectPromotionFees(yearMonth, '天猫', shopId, '支付宝', addSigned, rawShopId);
          }
        }
        continue;
      }

      if (platform === '拼多多') {
        try {
          const res: any = await ChannelExtendCostApi.getCostCategoryStat({
            shopId: rawShopId,
            yearMonth,
            channel: '拼多多',
          });
          if (res && res.code === 200) {
            const stat = buildStatResult({
              statData: res.data || [],
              beginningBalance: null,
              endingBalance: null,
              yearMonth,
              channel: '拼多多',
              shopName: group.shopName,
            });
            stat.detail.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.feeMajorCategory,
                r.feeCategory,
                feeReportAmountOfNet(r.calculate || 0),
                r.businessDesc,
              );
            });
          }
        } catch (e) {
          console.error('获取拼多多费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '抖音') {
        try {
          const res: any = await ChannelExtendCostApi.getDyCostStat({
            shopId: rawShopId,
            yearMonth,
          });
          if (res && res.code === 200) {
            const data = res.data || [];
            const columnNames = getDyDetailColumnNames(data);
            const categoryMeta = getDyCategoryMeta(data, columnNames);
            const summaryRow = getDySummaryRow(data, categoryMeta);
            const rows = getDyExpenseSummaryRows({
              data,
              columnNames,
              summaryRow,
            });
            rows.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.category,
                r.mgmtName,
                feeReportAmountOfNet(r.amount || 0),
                r.desc,
              );
            });
          }
        } catch (e) {
          console.error('获取抖音费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '京东') {
        try {
          const { startDate, endDate } = getMonthRange(yearMonth);
          const res: any = await ChannelExtendCostApi.getJdCostStat({
            shopId: rawShopId,
            startDate,
            endDate,
          });
          if (res && res.code === 200) {
            const data = res.data || {};
            const stat = buildJdStat({
              jd2ExpenseStat: data.jd2ExpenseStat || [],
              jd1CalculateStat: data.jd1CalculateStat || [],
              lastMonthJd1CalculateStat: data.lastMonthJd1CalculateStat || [],
              lastMonthEndingBalance: null,
              billBeginningBalance: null,
              billEndingBalance: null,
              shopId: rawShopId,
              yearMonth,
              shopName: group.shopName,
            });
            stat.jd1Category.rows.forEach((r) => {
              if (typeof r.amount !== 'number' || !Number.isFinite(r.amount)) return;
              // 京东钱包支出分类(jd2)金额本身为正费用口径；账单收支(jd1)为净额，需取反
              const amount = r.source === 'jd2' ? r.amount : feeReportAmountOfNet(r.amount);
              addSigned(platform, shopId, r.major, r.category, amount, r.desc);
            });
          }
        } catch (e) {
          console.error('获取京东费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '小红书') {
        try {
          const res: any = await ChannelExtendCostApi.getXhsCostStat({
            shopId: rawShopId,
            yearMonth,
          });
          if (res && res.code === 200) {
            const stat = buildXhsStat({
              xhsStatData: res.data || [],
              beginningBalance: null,
              endingBalance: null,
              yearMonth,
              shopName: group.shopName,
            });
            stat.rows.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.category,
                r.name,
                feeReportAmountOfNet((r.income || 0) + (r.expense || 0)),
                r.businessDesc || r.name,
              );
            });
          }
        } catch (e) {
          console.error('获取小红书费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '快手') {
        try {
          const res: any = await ChannelExtendCostApi.getKuaishouCostStat({
            shopId: rawShopId,
            yearMonth,
          });
          if (res && res.code === 200) {
            const stat = buildKuaishouStat({
              kuaishouStatData: res.data || [],
              beginningBalance: null,
              endingBalance: null,
              yearMonth,
              shopName: group.shopName,
            });
            stat.rows.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.category,
                r.name,
                feeReportAmountOfNet((r.income || 0) + (r.expense || 0)),
                r.businessDesc || r.name,
              );
            });
          }
        } catch (e) {
          console.error('获取快手费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '微信') {
        try {
          const res: any = await ChannelExtendCostApi.getWxCostSummary({
            shopId: rawShopId,
            yearMonth,
          });
          if (res && res.code === 200) {
            const stat = buildWxStat({
              wxStatData: res.data || [],
              beginningBalance: null,
              endingBalance: null,
              yearMonth,
              shopName: group.shopName,
            });
            stat.rows.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.expenseCategory,
                r.category,
                feeReportAmountOfNet(r.amount || 0),
                r.businessDesc || r.businessType,
              );
            });
          }
        } catch (e) {
          console.error('获取微信费用统计失败', { rawShopId, yearMonth }, e);
        }
      } else if (platform === '微盟') {
        try {
          const res: any = await ChannelExtendCostApi.getWmCostSummary({
            shopId: rawShopId,
            yearMonth,
          });
          if (res && res.code === 200) {
            const stat = buildWmStat({
              wmStatData: res.data || [],
              beginningBalance: null,
              endingBalance: null,
              yearMonth,
              shopName: group.shopName,
            });
            stat.rows.forEach((r) => {
              addSigned(
                platform,
                shopId,
                r.expenseCategory,
                r.category,
                feeReportAmountOfNet(r.amount || 0),
                r.businessDesc || r.businessType,
              );
            });
          }
        } catch (e) {
          console.error('获取微盟费用统计失败', { rawShopId, yearMonth }, e);
        }
      }

      // 各平台推广费（拼多多/抖音/京东等；微信/微盟等无数据时后端返回空自动跳过）
      const promoKey = `${platform}|${shopId}|${rawShopId}|${rawChannel}`;
      if (!seenPromotionCalls.has(promoKey)) {
        seenPromotionCalls.add(promoKey);
        await collectPromotionFees(
          yearMonth,
          platform,
          shopId,
          rawChannel || platform,
          addSigned,
          rawShopId,
        );
      }
    }
  }

  const groupNameMap = new Map<string, string>();
  groups.forEach((g) => {
    groupNameMap.set(`${canonicalPlatform(g.platform)}|${g.shopId}`, g.shopName);
  });

  const rows: FinanceFeeReportImportItem[] = [];
  accMap.forEach((acc) => {
    // 保留正负号：正常费用为正，退款/退费冲减等为负
    const inclusive =
      Math.round((acc.amount + Math.sign(acc.amount) * Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(inclusive) || inclusive === 0) return;
    rows.push({
      platform: acc.platform,
      shopId: acc.shopId,
      shopName: groupNameMap.get(`${acc.platform}|${acc.shopId}`) || '',
      firstLevel: acc.firstLevel,
      secondLevel: acc.secondLevel,
      businessDesc: acc.businessDesc,
      taxIncludedIncome: inclusive,
    });
  });

  const resp: FinanceFeeReportImportReq = { yearMonth, rows };
  const result = await ChannelExtendCostApi.importFeeReport(resp);
  return { rows, resp, result };
}

/** 月份选择默认值：上个月 */
export function defaultFeeImportYearMonth(): string {
  return dayjs().subtract(1, 'month').format('YYYY-MM');
}
