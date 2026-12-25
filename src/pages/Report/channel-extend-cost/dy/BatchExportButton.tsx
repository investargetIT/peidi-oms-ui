import React from 'react';
import BatchExportButton, { fetchChannelShops } from '../shared/BatchExportButton';
import { fetchShopBalances } from '../shared/balanceFetcher';
import { fetchPromotionGroups } from '../shared/fetchPromotionGroups';
import ChannelExtendCostApi, { type FinanceFeeFormulaCell } from '@/services/channelExtendCostApi';
import { buildDyStat } from './batchStatBuilder';
import { renderDyStatExcel } from './batchExcelRenderer';

export interface BatchExportButtonProps {
  /** 当前选中的年月（来自 Base 搜索栏），格式 yyyy-MM */
  yearMonth: string;
}

/**
 * 抖音 TAB - 导出当前选中月份的所有店铺统计费用
 *
 * 通用壳见 shared/BatchExportButton；本文件只提供抖音的取数/渲染逻辑：
 * 每家店调 getDyCostStat（明细）+ getCostCategoryStat/queryEndingBalance（余额）
 * -> buildDyStat 按弹窗相同口径算出余额对账 + 费用明细
 * -> renderDyStatExcel 生成 Excel -> 全部打包成 zip 下载。
 *
 * 失败处理：失败的店铺仍生成空模板，店名 + 失败原因写入 zip 内的 _失败明细.txt。
 */
const DyBatchExportButton: React.FC<BatchExportButtonProps> = ({ yearMonth }) => (
  <BatchExportButton
    channel="抖音"
    yearMonth={yearMonth}
    fetchShops={() => fetchChannelShops('抖音', '抖音', { platformOnly: true })}
    renderShopExcel={async (shop, shopName) => {
      const shopId = shop.id as number;
      // 1. 明细表：新接口 /dy-cost-stat
      const statRes = await ChannelExtendCostApi.getDyCostStat({ shopId, yearMonth });
      if (statRes.code !== 200) {
        throw new Error('getDyCostStat 返回非 200');
      }
      const dyStatData = statRes.data || [];
      // 2. 余额对账：老接口 /cost-category-stat 内联余额项（无则回退 queryEndingBalance）
      const balances = await fetchShopBalances(shopId, yearMonth, '抖音');
      // 前端维护的本期费用额外取数单元格（接口异常时按无配置处理，不阻塞导出）
      let formulaCells: FinanceFeeFormulaCell[] = [];
      try {
        const formulaRes = await ChannelExtendCostApi.getFeeFormulaCells({
          channel: '抖音',
          formulaType: 'currentExpense',
        });
        if (formulaRes && formulaRes.code === 200 && Array.isArray(formulaRes.data)) {
          formulaCells = formulaRes.data;
        }
      } catch (e) {
        console.warn('加载抖音本期费用取数单元格配置失败（导出按无自定义配置处理）', e);
      }
      const statResult = buildDyStat({
        dyStatData,
        beginningBalance: balances.beginningBalance,
        endingBalance: balances.endingBalance,
        yearMonth,
        shopName,
        formulaCells,
      });
      // 推广费：来自 /cost-category-stat 的 infoName 行（失败返回空，不影响其它 Sheet）
      const promotionGroups = await fetchPromotionGroups({
        shopId,
        yearMonth,
        channel: '抖音',
      });
      return renderDyStatExcel(statResult, dyStatData, {
        groups: promotionGroups,
        yearMonth,
        platform: '抖音',
        shopName,
      });
    }}
    renderEmptyExcel={async (_shop, shopName) => {
      const emptyStat = buildDyStat({
        dyStatData: [],
        beginningBalance: null,
        endingBalance: null,
        yearMonth,
        shopName,
      });
      return renderDyStatExcel(emptyStat, []);
    }}
    descriptionLines={[
      '· 每店一个 Excel，含 3~4 个 Sheet：抖音余额对账 + 抖音汇总费用（仅平台/推广费用）+ 抖音费用明细（按业务分类）+（有推广费时）推广费',
      '· 明细表列按接口 details 动态生成，口径与前端弹窗完全一致（含合计行）',
      '· 失败的店铺会生成空模板，错误信息写入 zip 内的 _失败明细.txt',
    ]}
  />
);

export default DyBatchExportButton;
