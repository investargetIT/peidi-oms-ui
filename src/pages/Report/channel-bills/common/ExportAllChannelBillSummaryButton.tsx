import React, { useState } from 'react';
import { Alert, Button, DatePicker, Modal, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import dayjs, { type Dayjs } from 'dayjs';
import ManagementReportApi, { type FinanceZfbBillInfoVo } from '@/services/managementReportApi';
import { CHANNEL_BILL_SOURCES, type ChannelBillSource } from './channelBillSources';

const EXPORT_KEY = 'export-all-channel-bill-summary';

/**
 * 本按钮参与汇总的渠道：排除「天猫支付宝」
 * （天猫支付宝账单的收入/退款口径与本汇总不同，按需求不纳入）。
 * 「导出所有渠道月账单」仍使用完整的 CHANNEL_BILL_SOURCES。
 */
const SUMMARY_BILL_SOURCES = CHANNEL_BILL_SOURCES.filter(
  (source) => source.label !== '天猫支付宝',
);

/** 汇总行：与导出的 5 列一一对应 */
interface BillSummaryRow {
  channelName: string;
  billDate: string;
  shopName: string;
  shopIncome: number | null;
  shopRefund: number | null;
}

/** 金额：非有限数字一律按空处理（页面展示也是「-」） */
const toAmount = (value?: number | null): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** 限并发的 map（与「导出所有渠道月账单」保持一致，避免同时打 9 个重查询） */
const pMap = async <T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
};

/**
 * 各渠道月账单 - TAB 栏上方的「导出所有渠道店铺收入退款」按钮
 *
 * 位置在「导出所有渠道月账单」左边；导出的是数据汇总（不是账单文件）：
 * 按月一次性查询除「天猫支付宝」外的 8 个 TAB 的账单列表
 * （POST /oms/finance/zfb-bill/page，入参与各 TAB 查询一致），
 * 只保留 5 列写入一个 Excel：渠道名 / 账单日期 / 店铺名称 / 店铺收入 / 店铺退款。
 *
 * 单个渠道查询失败不阻断整体导出：成功的渠道照常写入，
 * 失败的渠道在导出完成后用 message 提示。
 */
const ExportAllChannelBillSummaryButton: React.FC = () => {
  const [modalOpen, setModalOpen] = useState(false);
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs().subtract(1, 'month'));
  const [loading, setLoading] = useState(false);

  const openModal = () => {
    // 每次打开都回到默认月份，避免沿用上次的月份
    setBillDate(dayjs().subtract(1, 'month'));
    setModalOpen(true);
  };

  const fetchChannelBills = async (
    source: ChannelBillSource,
    yearMonth: string,
  ): Promise<FinanceZfbBillInfoVo[]> => {
    const res = await ManagementReportApi.getZfbBillPage({
      pageNum: 1,
      // 导出场景一次拉全量（与各 TAB 导出取数一致）
      pageSize: 9999,
      billDate: yearMonth,
      platform: source.platform,
      channel: source.channel,
    });
    if (res.code !== 200) {
      throw new Error(res.msg || '查询失败');
    }
    return res.data?.records || [];
  };

  const buildWorkbook = (rows: BillSummaryRow[]) => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Peidi OMS';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('账单汇总');
    sheet.addRow(['渠道名', '账单日期', '店铺名称', '店铺收入', '店铺退款']);
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    rows.forEach((row) => {
      const excelRow = sheet.addRow([
        row.channelName,
        row.billDate,
        row.shopName,
        row.shopIncome ?? '',
        row.shopRefund ?? '',
      ]);
      // 只给有值的金额单元格设格式，空值保持空白
      excelRow.getCell(4).numFmt = '#,##0.00';
      excelRow.getCell(5).numFmt = '#,##0.00';
    });

    sheet.columns = [
      { width: 14, key: 'channelName' },
      { width: 14, key: 'billDate' },
      { width: 40, key: 'shopName' },
      { width: 16, key: 'shopIncome' },
      { width: 16, key: 'shopRefund' },
    ];
    return workbook;
  };

  const handleExport = async () => {
    if (loading) return;
    if (!billDate) {
      message.warning('请先选择账单日期（月份）');
      return;
    }
    const yearMonth = billDate.format('YYYY-MM');
    setLoading(true);
    message.loading({
      content: '正在导出所有渠道店铺收入退款，请稍候...',
      key: EXPORT_KEY,
      duration: 0,
    });

    const failures: string[] = [];

    try {
      const channelRecords = await pMap(SUMMARY_BILL_SOURCES, 3, async (source) => {
        try {
          return await fetchChannelBills(source, yearMonth);
        } catch (error: any) {
          console.error(`查询 ${source.label} 月账单失败:`, error);
          failures.push(`${source.label}：${error?.message || '查询失败'}`);
          return [] as FinanceZfbBillInfoVo[];
        }
      });

      const rows: BillSummaryRow[] = channelRecords.flatMap((records, index) =>
        records.map((record) => ({
          channelName: SUMMARY_BILL_SOURCES[index]?.label || '',
          billDate: record.billDate || yearMonth,
          shopName: record.shopName || record.merchantName || '',
          shopIncome: toAmount(record.shopIncome),
          shopRefund: toAmount(record.shopRefund),
        })),
      );

      if (rows.length === 0) {
        message.destroy(EXPORT_KEY);
        if (failures.length > 0) {
          message.error(`导出失败：\n${failures.join('；')}`);
        } else {
          message.warning(`${yearMonth} 没有可导出的账单数据`);
        }
        return;
      }

      message.loading({ content: '正在生成 Excel，请稍候...', key: EXPORT_KEY, duration: 0 });
      const workbook = buildWorkbook(rows);
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      saveAs(blob, `各渠道店铺收入退款_${yearMonth}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`);

      message.destroy(EXPORT_KEY);
      if (failures.length > 0) {
        message.warning(
          `已导出 ${rows.length} 条账单汇总，${failures.length} 个渠道查询失败：\n${failures.join(
            '；',
          )}`,
        );
      } else {
        message.success(`已导出 ${rows.length} 条账单汇总`);
      }
      setModalOpen(false);
    } catch (error) {
      console.error('导出所有渠道店铺收入退款失败:', error);
      message.destroy(EXPORT_KEY);
      message.error('导出失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        type="primary"
        className="excel-export-btn"
        icon={<DownloadOutlined />}
        onClick={openModal}
        loading={loading}
      >
        导出所有渠道店铺收入退款
      </Button>

      <Modal
        title="导出所有渠道店铺收入退款"
        open={modalOpen}
        onCancel={() => {
          if (!loading) setModalOpen(false);
        }}
        onOk={handleExport}
        okText={loading ? '导出中...' : '开始导出'}
        cancelText="取消"
        width={520}
        destroyOnClose
        maskClosable={!loading}
        closable={!loading}
        confirmLoading={loading}
        okButtonProps={{ disabled: !billDate }}
      >
        <Alert
          type="info"
          showIcon
          message="导出说明"
          description={
            <div style={{ fontSize: 12, lineHeight: 1.7 }}>
              1. 一次性汇总全部 {SUMMARY_BILL_SOURCES.length} 个 TAB（拼多多 / 抖音 / 天猫聚合 /
              小红书 / 京东 / 快手 / 微信 / 微盟）该月的账单数据
              <br />
              2. 导出为 1 个 Excel，列：渠道名 / 账单日期 / 店铺名称 / 店铺收入 / 店铺退款
              <br />
              3. 账单日期格式：yyyy-MM（如 2026-10），一般导出上一月账单
              <br />
              4. 本汇总不含「天猫支付宝」TAB（该渠道不参与本次导出）
            </div>
          }
          style={{ marginBottom: 16 }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>
            账单日期 <span style={{ color: '#ff4d4f' }}>*</span>
          </span>
          <DatePicker.MonthPicker
            style={{ width: '100%' }}
            value={billDate}
            onChange={(date) => setBillDate(date)}
            format="YYYY-MM"
            placeholder="请选择月份"
            allowClear
            disabled={loading}
          />
        </div>
      </Modal>
    </>
  );
};

export default ExportAllChannelBillSummaryButton;