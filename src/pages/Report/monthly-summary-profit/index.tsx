import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Col, DatePicker, Row, Select, Space, Spin, Tag, Tooltip, message } from 'antd';
import { DownloadOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import ManagementReportApi, {
  type ManagementReportCalcRowVo,
  type ManagementReportPrepareStatusVo,
  type ManagementReportResultVersionVo,
} from '@/services/managementReportApi';

interface MonthlyColumnDef {
  title: string;
  dataIndex: keyof ManagementReportCalcRowVo;
  type: 'text' | 'amount' | 'rate';
  width?: number;
}

const COLUMN_DEFS: MonthlyColumnDef[] = [
  { title: 'A 期间', dataIndex: 'period', type: 'text', width: 12 },
  { title: 'B 团队', dataIndex: 'teamName', type: 'text', width: 14 },
  { title: 'C 店铺', dataIndex: 'shopName', type: 'text', width: 32 },
  { title: 'D 销售收款', dataIndex: 'salesIncome', type: 'amount' },
  { title: 'E 含税收入', dataIndex: 'taxIncludedIncome', type: 'amount' },
  { title: 'F 未税收入', dataIndex: 'untaxedIncome', type: 'amount' },
  { title: 'G 内部转移成本', dataIndex: 'internalTransferCost', type: 'amount' },
  { title: 'H 外部采购成本', dataIndex: 'externalPurchaseCost', type: 'amount' },
  { title: 'I 毛利', dataIndex: 'grossProfit', type: 'amount' },
  { title: 'J 毛利率', dataIndex: 'grossProfitRate', type: 'rate' },
  { title: 'K 营业税金及附加', dataIndex: 'businessTaxAndSurcharge', type: 'amount' },
  { title: 'L 物流成本', dataIndex: 'logisticsCost', type: 'amount' },
  { title: 'M 仓储损耗包材', dataIndex: 'warehouseLossPackagingCost', type: 'amount' },
  { title: 'N 平台费用', dataIndex: 'platformFee', type: 'amount' },
  { title: 'O 渠道站内营销费用', dataIndex: 'channelOnsiteMarketingFee', type: 'amount' },
  { title: 'P 渠道站外营销费用', dataIndex: 'channelOffsiteMarketingFee', type: 'amount' },
  { title: 'Q 渠道人工', dataIndex: 'channelLaborCost', type: 'amount' },
  { title: 'R 渠道其他费用', dataIndex: 'channelOtherFee', type: 'amount' },
  { title: 'S 费用总计', dataIndex: 'totalFee', type: 'amount' },
  { title: 'T 费用占比', dataIndex: 'feeRatio', type: 'rate' },
  { title: 'U 渠道净利', dataIndex: 'channelNetProfit', type: 'amount' },
  { title: 'V 净利率', dataIndex: 'netProfitRate', type: 'rate' },
  { title: 'W 考核成本调整', dataIndex: 'assessmentCostAdjustment', type: 'amount' },
  { title: 'X 考核渠道营销费用调整', dataIndex: 'assessmentChannelMarketingAdjustment', type: 'amount' },
  { title: 'Y 考核其他调整', dataIndex: 'assessmentOtherAdjustment', type: 'amount' },
  { title: 'Z 考核净利', dataIndex: 'assessmentNetProfit', type: 'amount' },
  { title: 'AA 考核净利率', dataIndex: 'assessmentNetProfitRate', type: 'rate' },
  { title: 'AB 净毛利额', dataIndex: 'netGrossProfit', type: 'amount' },
  { title: 'AC 净毛利率', dataIndex: 'netGrossProfitRate', type: 'rate' },
];

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  left: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  right: { style: 'thin', color: { argb: 'FFD9D9D9' } },
};

const readyTag = (ready: boolean, count?: number, error?: boolean) => {
  if (error) return <Tag color="red">检查失败</Tag>;
  if (ready) return <Tag color="green">已准备{typeof count === 'number' ? ` · ${count}` : ''}</Tag>;
  return <Tag color="red">未准备</Tag>;
};

/** 将某一版本的大管报行数据导出为 Excel */
const exportRowsToExcel = async (
  rows: ManagementReportCalcRowVo[],
  ym: string,
  version?: string,
) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'peidi-oms-ui';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(`月度汇总及利润表-${version || ym}`);
  sheet.columns = COLUMN_DEFS.map((def) => ({
    header: def.title,
    key: String(def.dataIndex),
    width: def.type === 'text' ? def.width || 14 : 18,
  }));
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, size: 11 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } };
    cell.border = thinBorder;
  });
  rows.forEach((row) => {
    const excelRow = sheet.addRow(
      COLUMN_DEFS.map((def) => {
        const value = row[def.dataIndex];
        return value === null || value === undefined ? '' : value;
      }),
    );
    excelRow.eachCell((cell, colNumber) => {
      const def = COLUMN_DEFS[colNumber - 1];
      cell.border = thinBorder;
      if (def?.type === 'amount' && typeof cell.value === 'number') {
        cell.numFmt = '#,##0.00';
      } else if (def?.type === 'rate' && typeof cell.value === 'number') {
        cell.numFmt = '0.00%';
      }
    });
  });
  sheet.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMN_DEFS.length } };

  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `月度汇总及利润表_${version || ym}.xlsx`,
  );
};

/**
 * 财务管报 - 月度汇总及利润表
 *
 * 提供：选择月份、生成新版本（入库不覆盖）、按版本下载大管报 Excel（默认最新版本）、各数据源准备情况。
 */
const MonthlySummaryProfitTab: React.FC = () => {
  const [yearMonth, setYearMonth] = useState<Dayjs>(() => dayjs().subtract(1, 'month'));
  const [status, setStatus] = useState<ManagementReportPrepareStatusVo | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [versions, setVersions] = useState<ManagementReportResultVersionVo[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<string | undefined>(undefined);
  const [generating, setGenerating] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const statusRequestSeq = useRef(0);
  const versionRequestSeq = useRef(0);

  const ym = yearMonth.format('YYYY-MM');

  const loadStatus = useCallback(async (month: string) => {
    const seq = ++statusRequestSeq.current;
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await ManagementReportApi.getCalcPrepareStatus(month);
      if (seq !== statusRequestSeq.current) return;
      if (res?.code === 200 || res?.success) {
        if (res.data) {
          setStatus(res.data);
        } else {
          setStatus(null);
          setStatusError(`${month} 未返回数据准备情况`);
        }
      } else {
        setStatus(null);
        const errMsg = res?.msg || '获取数据准备情况失败';
        setStatusError(errMsg);
        message.error(errMsg);
      }
    } catch (error) {
      if (seq !== statusRequestSeq.current) return;
      console.error('获取数据准备情况失败:', error);
      setStatus(null);
      setStatusError('获取数据准备情况失败，请稍后重试');
      message.error('获取数据准备情况失败');
    } finally {
      if (seq === statusRequestSeq.current) {
        setStatusLoading(false);
      }
    }
  }, []);

  const loadVersions = useCallback(async (month: string, preferredVersion?: string) => {
    const seq = ++versionRequestSeq.current;
    setVersionsLoading(true);
    try {
      const res = await ManagementReportApi.getCalcVersions(month);
      if (seq !== versionRequestSeq.current) return;
      if (res?.code === 200 || res?.success) {
        const list = Array.isArray(res.data) ? res.data : [];
        setVersions(list);
        const preferred = preferredVersion !== undefined
          && list.some((item) => item.version === preferredVersion)
          ? preferredVersion
          : list[0]?.version;
        setSelectedVersion(preferred);
      } else {
        setVersions([]);
        setSelectedVersion(undefined);
        message.error(res?.msg || '获取管报版本列表失败');
      }
    } catch (error) {
      if (seq !== versionRequestSeq.current) return;
      console.error('获取管报版本列表失败:', error);
      setVersions([]);
      setSelectedVersion(undefined);
      message.error('获取管报版本列表失败');
    } finally {
      if (seq === versionRequestSeq.current) {
        setVersionsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    // 切换月份时先清空旧月份数据，避免加载期间把上个月的状态显示在新月份下
    setStatus(null);
    setStatusError(null);
    setVersions([]);
    setSelectedVersion(undefined);
    loadStatus(ym);
    loadVersions(ym);
  }, [ym, loadStatus, loadVersions]);

  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    const key = 'monthly-summary-generate';
    message.loading({ content: `正在生成 ${ym} 月度汇总及利润表...`, key, duration: 0 });
    try {
      const res = await ManagementReportApi.calcReport({ yearMonth: ym });
      if (!(res?.code === 200 || res?.success)) {
        message.destroy(key);
        message.error(res?.msg || '生成月度汇总及利润表失败');
        return;
      }
      const rows = Array.isArray(res.data?.rows) ? res.data.rows : [];
      const newVersion = res.data?.version;
      message.destroy(key);
      if (!rows.length) {
        message.warning('当前月份没有可生成的数据');
        return;
      }
      if (typeof newVersion === 'string' && newVersion) {
        message.success(`已生成 ${ym} 版本 ${newVersion}：共 ${rows.length} 行`);
        await loadVersions(ym, newVersion);
      } else {
        message.success(`生成成功：共 ${rows.length} 行`);
        await loadVersions(ym);
      }
    } catch (error) {
      console.error('生成月度汇总及利润表失败:', error);
      message.destroy(key);
      message.error('生成失败，请稍后重试');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async () => {
    if (downloading) return;
    if (selectedVersion === undefined) {
      message.warning('请先生成管报或选择要下载的版本');
      return;
    }
    setDownloading(true);
    const key = 'monthly-summary-download';
    message.loading({
      content: `正在获取 ${ym} 版本 ${selectedVersion} 月度汇总及利润表...`,
      key,
      duration: 0,
    });
    try {
      const res = await ManagementReportApi.getCalcReportByVersion(ym, selectedVersion);
      if (!(res?.code === 200 || res?.success)) {
        message.destroy(key);
        message.error(res?.msg || '获取管报版本失败');
        return;
      }
      const rows = Array.isArray(res.data) ? res.data : [];
      if (!rows.length) {
        message.destroy(key);
        message.warning('该版本没有可下载的数据');
        return;
      }
      await exportRowsToExcel(rows, ym, selectedVersion);
      message.destroy(key);
      message.success(`下载成功：${ym} 版本 ${selectedVersion}，共 ${rows.length} 行`);
    } catch (error) {
      console.error('下载月度汇总及利润表失败:', error);
      message.destroy(key);
      message.error('下载失败，请稍后重试');
    } finally {
      setDownloading(false);
    }
  };

  const allReady = useMemo(() => {
    if (!status) return false;
    return (
      status.feeReport?.ready &&
      status.shopBill?.ready &&
      status.financeCost?.ready &&
      (status.manualData || []).every((item) => item.ready) &&
      (status.reportTypes || []).every((item) => item.ready)
    );
  }, [status]);

  const missingCount = useMemo(() => {
    if (!status) return 0;
    const base = [
      !status.feeReport?.ready,
      !status.shopBill?.ready,
      !status.financeCost?.ready,
    ].filter(Boolean).length;
    const manualMissing = (status.manualData || []).filter((item) => !item.ready).length;
    const typeMissing = (status.reportTypes || []).filter((item) => !item.ready).length;
    return base + manualMissing + typeMissing;
  }, [status]);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        title="月度汇总及利润表"
        extra={
          <Space wrap>
            <DatePicker.MonthPicker
              value={yearMonth}
              onChange={(value) => value && setYearMonth(value)}
              format="YYYY-MM"
              allowClear={false}
              style={{ width: 150 }}
            />
            <Button
              icon={<ReloadOutlined />}
              loading={statusLoading}
              onClick={() => {
                loadStatus(ym);
                loadVersions(ym, selectedVersion);
              }}
            >
              刷新准备情况
            </Button>
            <Select
              value={selectedVersion}
              onChange={(value) => setSelectedVersion(value)}
              placeholder={versionsLoading ? '版本加载中...' : '暂无版本'}
              loading={versionsLoading}
              style={{ width: 260 }}
              options={versions.map((item) => ({
                value: item.version,
                label: `版本 ${item.version}${item.createdAt ? ` · ${item.createdAt}` : ''}${typeof item.rowCount === 'number' ? ` · ${item.rowCount} 行` : ''}`,
              }))}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              loading={generating}
              onClick={handleGenerate}
            >
              生成新版本
            </Button>
            <Button
              icon={<DownloadOutlined />}
              loading={downloading}
              disabled={selectedVersion === undefined}
              onClick={handleDownload}
            >
              下载月度汇总及利润表
            </Button>
          </Space>
        }
      >
        <Spin spinning={statusLoading}>
          {!status ? (
            <div
              style={{
                padding: '24px 0',
                textAlign: 'center',
                color: statusError ? '#ff4d4f' : '#999',
              }}
            >
              {statusLoading
                ? `正在查询 ${ym} 数据准备情况...`
                : statusError || '暂无数据准备情况'}
            </div>
          ) : (
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <Alert
                type={allReady ? 'success' : 'warning'}
                showIcon
                message={
                  allReady
                    ? `${ym} 数据准备完整，可以生成管报并按版本下载`
                    : `${ym} 还有 ${missingCount} 项数据未准备完整，请确认后再生成/下载`
                }
              />

              <Row gutter={[16, 16]}>
                <Col xs={24} md={8}>
                  <Card
                    size="small"
                    title={
                      <Tooltip
                        mouseEnterDelay={0.15}
                        title={
                          <div style={{ maxHeight: 280, maxWidth: 360, overflowY: 'auto' }}>
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>
                              费用表有数据的店铺（{(status.feeReport?.shops || []).filter(Boolean).length}）
                            </div>
                            {(status.feeReport?.shops || []).filter(Boolean).length ? (
                              (status.feeReport?.shops || [])
                                .filter(Boolean)
                                .map((shop, index) => <div key={`${shop}-${index}`}>{shop}</div>)
                            ) : (
                              <div>暂无店铺数据</div>
                            )}
                          </div>
                        }
                      >
                        <span style={{ cursor: 'help', borderBottom: '1px dashed #bfbfbf' }}>费用表</span>
                      </Tooltip>
                    }
                  >
                    <Space wrap>
                      {readyTag(!!status.feeReport?.ready, status.feeReport?.count)}
                      <span style={{ color: '#666' }}>
                        明细 {status.feeReport?.detailCount ?? 0} 条 / 其他费用{' '}
                        {status.feeReport?.otherFeeCount ?? 0} 条
                      </span>
                    </Space>
                  </Card>
                </Col>
                <Col xs={24} md={8}>
                  <Card
                    size="small"
                    title={
                      <Tooltip
                        mouseEnterDelay={0.15}
                        title={
                          <div style={{ maxHeight: 280, maxWidth: 360, overflowY: 'auto' }}>
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>
                              店铺收入/退款有数据的店铺（{(status.shopBill?.shops || []).filter(Boolean).length}）
                            </div>
                            {(status.shopBill?.shops || []).filter(Boolean).length ? (
                              (status.shopBill?.shops || [])
                                .filter(Boolean)
                                .map((shop, index) => <div key={`${shop}-${index}`}>{shop}</div>)
                            ) : (
                              <div>暂无店铺数据</div>
                            )}
                          </div>
                        }
                      >
                        <span style={{ cursor: 'help', borderBottom: '1px dashed #bfbfbf' }}>
                          店铺收入 / 退款
                        </span>
                      </Tooltip>
                    }
                  >
                    <Space wrap>
                      {readyTag(!!status.shopBill?.ready, status.shopBill?.count)}
                      <span style={{ color: '#666' }}>
                        账单 {status.shopBill?.count ?? 0} 条 · 收入{' '}
                        {status.shopBill?.incomeCount ?? 0} 条 · 退款{' '}
                        {status.shopBill?.refundCount ?? 0} 条
                      </span>
                    </Space>
                  </Card>
                </Col>
                <Col xs={24} md={8}>
                  <Card size="small" title="财务成本表">
                    <Space wrap>
                      {readyTag(!!status.financeCost?.ready, status.financeCost?.count)}
                      <span style={{ color: '#666' }}>月初快照规则</span>
                    </Space>
                  </Card>
                </Col>
              </Row>

              <Card size="small" title="人工上传数据">
                <Space wrap size={[8, 8]}>
                  {(status.manualData || []).map((item) => (
                    <Tag key={item.dataType} color={item.ready ? 'green' : 'red'}>
                      {item.dataType}：{item.ready ? `${item.count} 条` : '未上传'}
                    </Tag>
                  ))}
                </Space>
              </Card>

              <Card size="small" title="各管报数据类型">
                <Row gutter={[12, 12]}>
                  {(status.reportTypes || []).map((item) => (
                    <Col xs={12} sm={8} md={6} lg={4} key={item.type}>
                      <div
                        style={{
                          border: '1px solid #f0f0f0',
                          borderRadius: 6,
                          padding: '8px 10px',
                          background: item.ready ? '#f6ffed' : '#fff2f0',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontWeight: 500 }}>
                            {item.type}. {item.name}
                          </span>
                          <Badge status={item.ready ? 'success' : 'error'} />
                        </div>
                        <div style={{ marginTop: 4, fontSize: 12, color: '#666' }}>
                          {item.error ? '检查失败' : item.ready ? `${item.count} 行数据` : '暂无数据'}
                        </div>
                      </div>
                    </Col>
                  ))}
                </Row>
              </Card>
            </Space>
          )}
        </Spin>
      </Card>
    </Space>
  );
};

export default MonthlySummaryProfitTab;
