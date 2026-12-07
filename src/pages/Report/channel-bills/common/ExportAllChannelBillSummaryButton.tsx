import React, { useState } from 'react';
import { Alert, Button, DatePicker, Modal, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { saveAs } from 'file-saver';
import dayjs, { type Dayjs } from 'dayjs';
import ManagementReportApi from '@/services/managementReportApi';

const EXPORT_KEY = 'export-all-channel-bill-summary';

/** 后端异常时可能把 JSON 错误包成 blob，识别后返回错误文案 */
const readJsonError = async (blob: Blob): Promise<string | null> => {
  if (!blob.type || !blob.type.includes('json')) return null;
  try {
    const json = JSON.parse(await blob.text());
    if (json && json.code && json.code !== 200) return json.msg || '导出失败';
  } catch {
    // 解析失败按正常文件处理
  }
  return null;
};

/**
 * 各渠道月账单 - TAB 栏上方的「导出所有渠道店铺收入退款」按钮
 *
 * 位置在「导出所有渠道月账单」左边；导出的是一份数据汇总 Excel（不是账单文件）：
 * 直接调用后端 GET /oms/finance/shop-income/download?billDate=yyyy-MM，
 * 由服务端汇总除「天猫支付宝」外的 8 个渠道（拼多多 / 抖音 / 天猫聚合 / 小红书 /
 * 京东 / 快手 / 微信 / 微盟）该月的店铺收入与退款，前端拿到 xlsx 后直接下载，
 * 不再逐个渠道查询后在前端拼 Excel。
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

    try {
      // 拦截器在超时/断网时可能返回错误对象而非 Blob，这里按 any 兼容两种返回
      const payload: any = await ManagementReportApi.downloadShopIncome({ billDate: yearMonth });
      if (!(payload instanceof Blob)) {
        // code -1 是 axiosRequest 对「无响应」的统一兜底（超时/断网）
        const reason =
          payload?.code === -1
            ? '请求超时或网络中断（服务端汇总耗时过长）'
            : payload?.msg || '导出失败';
        message.destroy(EXPORT_KEY);
        message.error(`导出失败：${reason}`);
        return;
      }

      const jsonError = await readJsonError(payload);
      if (jsonError) {
        message.destroy(EXPORT_KEY);
        message.error(`导出失败：${jsonError}`);
        return;
      }

      saveAs(payload, `各渠道店铺收入退款_${yearMonth}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`);

      message.destroy(EXPORT_KEY);
      message.success('导出成功');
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
              1. 由服务端汇总全部 8 个渠道（拼多多 / 抖音 / 天猫聚合 / 小红书 / 京东 / 快手 / 微信 /
              微盟）该月的店铺收入与退款
              <br />
              2. 直接生成并下载 1 个 Excel：月份 / 平台 / 店铺 / 收款 / 退款 / 销售总额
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
