import React, { useState } from 'react';
import { Alert, Button, DatePicker, Modal, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { saveAs } from 'file-saver';
import dayjs, { type Dayjs } from 'dayjs';
import { ChannelExtendCostApi } from '@/services/channelExtendCostApi';

const EXPORT_KEY = 'export-finance-fee-report-detail';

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

export interface FeeReportDownloadModalProps {
  visible: boolean;
  onClose: () => void;
}

/**
 * 下载管报费用明细弹窗
 * 选择月份后调用 GET /oms/finance/channel-extend-cost/finance_fee_report_detail/download
 * 导出字段：年月 / 店名 / 一级 / 二级 / 未税金额 / 税率 / 价税合计（含 finance_report_other_fee 其他费用）
 */
const FeeReportDownloadModal: React.FC<FeeReportDownloadModalProps> = ({ visible, onClose }) => {
  const [yearMonth, setYearMonth] = useState<Dayjs>(dayjs().subtract(1, 'month'));
  const [loading, setLoading] = useState(false);

  const handleClose = () => {
    if (!loading) onClose();
  };

  const handleDownload = async () => {
    if (loading || !yearMonth) return;
    const ym = yearMonth.format('YYYY-MM');
    setLoading(true);
    message.loading({ content: '正在导出管报费用明细...', key: EXPORT_KEY, duration: 0 });
    try {
      const payload: any = await ChannelExtendCostApi.downloadFinanceFeeReportDetail(ym);
      if (!(payload instanceof Blob)) {
        const reason =
          payload?.code === -1
            ? '请求超时或网络中断'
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
      saveAs(payload, `管报费用明细_${ym}.xlsx`);
      message.destroy(EXPORT_KEY);
      message.success('导出成功');
      onClose();
    } catch (error) {
      console.error('导出管报费用明细失败:', error);
      message.destroy(EXPORT_KEY);
      message.error('导出失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const open = visible;

  return (
    <Modal
      title="下载管报费用明细"
      open={open}
      onCancel={handleClose}
      onOk={handleDownload}
      okText={loading ? '导出中...' : '下载 Excel'}
      cancelText="取消"
      width={560}
      okButtonProps={{ icon: <DownloadOutlined />, disabled: !yearMonth }}
      confirmLoading={loading}
      maskClosable={!loading}
      closable={!loading}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        message="导出说明"
        description={
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>
            1. 导出 finance_fee_report_detail 表数据，并合并 finance_report_other_fee
            其他费用（京东自营 / 天猫超市 / 天猫国际 / 亚马逊 / 京东1号店）
            <br />
            2. 字段：年月 / 店名 / 一级 / 二级 / 未税金额 / 税率 / 价税合计
            <br />
            3. 请先选择要导出的月份（格式 yyyy-MM），一般导出上一月
          </div>
        }
        style={{ marginBottom: 16 }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 12, color: '#666' }}>
          月份 <span style={{ color: '#ff4d4f' }}>*</span>
        </span>
        <DatePicker.MonthPicker
          style={{ width: '100%' }}
          value={yearMonth}
          onChange={(date) => {
            if (date) setYearMonth(date);
          }}
          format="YYYY-MM"
          placeholder="请选择月份"
          allowClear={false}
          disabled={loading}
        />
      </div>
    </Modal>
  );
};

export default FeeReportDownloadModal;
