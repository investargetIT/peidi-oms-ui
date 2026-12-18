import React, { useCallback, useEffect, useState } from 'react';
import { Alert, DatePicker, Modal, Space, Table, Tag, message } from 'antd';
import dayjs from 'dayjs';
import {
  buildFeeImportShopGroups,
  collectAndSubmitFeeRows,
  defaultFeeImportYearMonth,
  fetchFeeGroupPageRows,
  type FeeImportShopGroup,
} from './feeImport';

export interface FeeReportImportModalProps {
  visible: boolean;
  onClose: () => void;
  onDone?: () => void;
}

/**
 * 管报费用回填弹窗
 *
 * 人工选择月份 → 勾选「渠道推广费用」中出现的店铺 → 前端按各渠道费用统计口径采集
 * 一级/二级/含税收入 → POST /fee-report/import 回填 finance_fee_report_detail。
 * 后端按 平台+一级+二级 匹配 finance_fee_mapping 税率，未命中默认 6%。
 */
const FeeReportImportModal: React.FC<FeeReportImportModalProps> = ({
  visible,
  onClose,
  onDone,
}) => {
  const [yearMonth, setYearMonth] = useState<string>(defaultFeeImportYearMonth);
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<FeeImportShopGroup[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState('');

  const loadGroups = useCallback(async (ym: string) => {
    setLoading(true);
    setGroups([]);
    setSelectedKeys([]);
    try {
      const records = await fetchFeeGroupPageRows(ym);
      const list = buildFeeImportShopGroups(records);
      setGroups(list);
      if (list.length === 0) {
        message.info(`${ym} 在渠道推广费用中没有查到店铺`);
      }
    } catch (e: any) {
      console.error('加载回填店铺列表失败', e);
      message.error(e?.message || '加载店铺列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      void loadGroups(yearMonth);
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMonthChange = (value: any) => {
    if (!value) return;
    const ym = value.format('YYYY-MM');
    setYearMonth(ym);
    void loadGroups(ym);
  };

  const handleImport = async () => {
    const selectedGroups = groups.filter((g) => selectedKeys.includes(g.key));
    if (selectedGroups.length === 0) {
      message.warning('请先勾选要回填的店铺');
      return;
    }
    setImporting(true);
    setProgressText('正在采集费用数据...');
    try {
      const { rows, result } = await collectAndSubmitFeeRows({
        yearMonth,
        groups: selectedGroups,
        onProgress: (text) => setProgressText(text),
      });
      if (result && result.code === 200) {
        const data = result.data || {};
        const extra = data.defaultTaxCount
          ? `，税率未命中默认 6% 的行：${data.defaultTaxCount}`
          : '';
        message.success(
          `回填成功：${yearMonth} 写入 ${data.rowCount ?? rows.length} 行，覆盖 ${
            data.shopCount ?? selectedGroups.length
          } 个店铺${extra}`,
        );
        onDone?.();
        onClose();
      } else {
        message.error(result?.msg || '回填失败');
      }
    } catch (e: any) {
      console.error('管报费用回填失败', e);
      message.error(e?.message || '回填失败');
    } finally {
      setImporting(false);
      setProgressText('');
    }
  };

  const columns = [
    {
      title: '平台',
      dataIndex: 'platform',
      key: 'platform',
      width: 90,
    },
    {
      title: '店铺ID',
      dataIndex: 'shopId',
      key: 'shopId',
      width: 100,
    },
    {
      title: '店名（wdt_name）',
      dataIndex: 'shopName',
      key: 'shopName',
      width: 260,
    },
    {
      title: '渠道来源',
      dataIndex: 'channels',
      key: 'channels',
      render: (channels: string[]) => (
        <Space wrap size={4}>
          {(channels || []).map((c) => (
            <Tag key={c}>{c}</Tag>
          ))}
        </Space>
      ),
    },
  ];

  return (
    <Modal
      title="费用回填到管报表"
      open={visible}
      width={920}
      onCancel={onClose}
      onOk={handleImport}
      okText="开始回填"
      cancelText="取消"
      confirmLoading={importing}
      maskClosable={!importing}
      closable={!importing}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="选择月份并勾选在「渠道推广费用」中出现的店铺，前端按各渠道费用统计口径采集数据后写入管报费用明细表。"
        description="天猫支付宝与天猫聚合合并为「天猫」；平台推广费区块一级名称为「推广费用」，二级名称为「站内推广费用名称」；一级为「其他」或「空」的行不回填；税率由后端按平台+一级+二级匹配 finance_fee_mapping，未命中默认 6%。"
      />
      <Space style={{ marginBottom: 12 }} wrap>
        <span>月份：</span>
        <DatePicker
          picker="month"
          allowClear={false}
          value={dayjs(`${yearMonth}-01`)}
          onChange={handleMonthChange}
          disabled={importing}
        />
        <span>已选 {selectedKeys.length} 个店铺</span>
      </Space>
      {importing && progressText ? (
        <div style={{ marginBottom: 8, color: '#1677ff' }}>{progressText}</div>
      ) : null}
      <Table
        rowKey="key"
        size="small"
        loading={loading}
        dataSource={groups}
        columns={columns as any}
        rowSelection={{
          selectedRowKeys: selectedKeys,
          onChange: (keys) => setSelectedKeys(keys),
          preserveSelectedRowKeys: true,
        }}
        pagination={{ pageSize: 50, showSizeChanger: false }}
        scroll={{ y: 380 }}
      />
    </Modal>
  );
};

export default FeeReportImportModal;
