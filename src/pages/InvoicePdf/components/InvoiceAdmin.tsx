import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Input,
  List,
  message,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import type { TableColumnsType, UploadFile } from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  InboxOutlined,
  ReloadOutlined,
  SearchOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';
import InvoicePdfApi, {
  type FinanceInvoicePdf,
  type InvoicePdfUploadResult,
} from '@/services/invoicePdfApi';
import UserApi from '@/services/userApi';
import { formatFileSize, parseBlobError, saveBlob, openDownloadUrl } from '../utils';

interface InvoiceAdminProps {
  /** 上传人（当前登录人姓名） */
  uploadUser: string;
}

const InvoiceAdmin: React.FC<InvoiceAdminProps> = ({ uploadUser }) => {
  const [loading, setLoading] = useState(false);
  const [dataSource, setDataSource] = useState<FinanceInvoicePdf[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  // 筛选
  const [salesman, setSalesman] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [matchStatus, setMatchStatus] = useState<number | undefined>(undefined);

  // 上传
  const [pdfFileList, setPdfFileList] = useState<UploadFile[]>([]);
  const [zipFileList, setZipFileList] = useState<UploadFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [resultVisible, setResultVisible] = useState(false);
  const [uploadResult, setUploadResult] = useState<InvoicePdfUploadResult | null>(null);

  // 指定业务员
  const [assignRecord, setAssignRecord] = useState<FinanceInvoicePdf | null>(null);
  const [assignName, setAssignName] = useState('');
  const [assigning, setAssigning] = useState(false);
  // 业务员下拉候选人（统一用户中心，仅佩蒂智创），首次打开弹窗时加载
  const [salesmanOptions, setSalesmanOptions] = useState<{ label: string; value: string }[]>([]);
  const [salesmanOptionsLoading, setSalesmanOptionsLoading] = useState(false);
  const salesmanOptionsLoadedRef = useRef(false);

  // 批量下载
  const [downloading, setDownloading] = useState(false);
  // 单张下载中的发票 id（用于行内按钮 loading）
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  // 删除
  const [deleting, setDeleting] = useState(false);

  const fetchList = useCallback(
    async (override?: { salesman?: string; buyerName?: string; matchStatus?: number }) => {
      const s = override ? override.salesman : salesman;
      const b = override ? override.buyerName : buyerName;
      const m = override ? override.matchStatus : matchStatus;
      setLoading(true);
      try {
        const res = await InvoicePdfApi.list({
          salesman: s?.trim() || undefined,
          buyerName: b?.trim() || undefined,
          matchStatus: m,
        });
        if (res.code === 200) {
          setDataSource(res.data || []);
          setSelectedRowKeys([]);
        } else {
          message.error(res.msg || '查询失败');
        }
      } catch (e) {
        console.error('查询电子发票失败:', e);
        message.error('查询失败');
      } finally {
        setLoading(false);
      }
    },
    [salesman, buyerName, matchStatus],
  );

  useEffect(() => {
    fetchList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetFilters = () => {
    setSalesman('');
    setBuyerName('');
    setMatchStatus(undefined);
  };

  // ---------------- 上传 ----------------
  const showResult = (res: any) => {
    if (res?.code === 200 && res.data) {
      setUploadResult(res.data as InvoicePdfUploadResult);
      setResultVisible(true);
      fetchList();
    } else {
      message.error(res?.msg || '上传失败');
    }
  };

  const showUploadError = (e: any) => {
    console.error('上传失败，详情:', e?.response?.data || e);
    message.error(e?.response?.data?.msg || e?.message || '上传失败');
  };

  const handleUploadPdf = async () => {
    const files = pdfFileList.map((f) => f.originFileObj as File).filter(Boolean);
    if (!files.length) {
      message.warning('请先选择要上传的 PDF 文件');
      return;
    }
    setUploading(true);
    try {
      const res = await InvoicePdfApi.upload(files, uploadUser);
      showResult(res);
      setPdfFileList([]);
    } catch (e) {
      showUploadError(e);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadZip = async () => {
    const file = zipFileList[0]?.originFileObj as File | undefined;
    if (!file) {
      message.warning('请先选择 ZIP 文件');
      return;
    }
    setUploading(true);
    try {
      const res = await InvoicePdfApi.uploadZip(file, uploadUser);
      showResult(res);
      setZipFileList([]);
    } catch (e) {
      showUploadError(e);
    } finally {
      setUploading(false);
    }
  };

  // ---------------- 下载 ----------------
  const handleDownload = async (record: FinanceInvoicePdf) => {
    if (downloadingId !== null) return;
    setDownloadingId(record.id);
    const key = `invoice-download-${record.id}`;
    message.loading({ content: '正在获取下载地址…', key, duration: 0 });
    try {
      const res = await InvoicePdfApi.getDownloadUrl(record.id);
      if (res.code === 200 && res.data) {
        openDownloadUrl(res.data);
        message.success({ content: '已开始下载', key });
      } else {
        message.error({ content: res.msg || '获取下载地址失败', key });
      }
    } catch (e) {
      console.error('获取下载地址失败:', e);
      message.error({ content: '获取下载地址失败', key });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadZip = async () => {
    const ids = selectedRowKeys.map((k) => Number(k));
    if (!ids.length) {
      message.warning('请先勾选要下载的发票');
      return;
    }
    const key = 'invoice-zip-download';
    setDownloading(true);
    message.loading({ content: `正在打包 ${ids.length} 张发票…`, key, duration: 0 });
    try {
      const res: any = await InvoicePdfApi.downloadZip({ ids });
      if (res instanceof Blob) {
        if (res.type?.includes('json')) {
          message.error({ content: await parseBlobError(res), key });
          return;
        }
        saveBlob(res, '发票.zip');
        message.success({ content: '打包完成，已开始下载', key });
      } else {
        message.error({ content: res?.msg || '下载失败', key });
      }
    } catch (e) {
      console.error('批量下载失败:', e);
      message.error({ content: '批量下载失败', key });
    } finally {
      setDownloading(false);
    }
  };

  // ---------------- 删除 ----------------
  const handleDelete = (ids: number[]) => {
    if (!ids.length) {
      message.warning('请先勾选要删除的发票');
      return;
    }
    Modal.confirm({
      title: `确认删除 ${ids.length} 张发票？`,
      icon: <ExclamationCircleOutlined />,
      content: '将同时删除 OSS 上的发票原件，删除后不可恢复。',
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        setDeleting(true);
        try {
          const res = await InvoicePdfApi.remove(ids);
          if (res.code === 200) {
            const count = Number(res.data ?? 0);
            if (count > 0) {
              message.success(`已删除 ${count} 张发票`);
            } else {
              message.warning('没有可删除的发票');
            }
            fetchList();
          } else {
            message.error(res.msg || '删除失败');
          }
        } catch (e) {
          console.error('删除发票失败:', e);
          message.error('删除失败');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  // ---------------- 指定业务员 ----------------
  const loadSalesmanOptions = useCallback(async () => {
    if (salesmanOptionsLoadedRef.current || salesmanOptionsLoading) return;
    setSalesmanOptionsLoading(true);
    try {
      const options = await UserApi.getSalesmanOptions();
      setSalesmanOptions(options);
      salesmanOptionsLoadedRef.current = true;
    } catch (e: any) {
      console.error('加载业务员列表失败:', e);
      message.error(e?.message || '加载业务员列表失败');
    } finally {
      setSalesmanOptionsLoading(false);
    }
  }, [salesmanOptionsLoading]);

  const openAssign = (record: FinanceInvoicePdf) => {
    setAssignRecord(record);
    setAssignName(record.salesman || '');
    loadSalesmanOptions();
  };

  const handleAssign = async () => {
    if (!assignRecord) return;
    if (!assignName.trim()) {
      message.warning('请选择业务员');
      return;
    }
    setAssigning(true);
    try {
      const res = await InvoicePdfApi.assign(assignRecord.id, assignName.trim());
      if (res.code === 200) {
        message.success('指定成功');
        setAssignRecord(null);
        fetchList();
      } else {
        message.error(res.msg || '指定失败');
      }
    } catch (e) {
      console.error('指定业务员失败:', e);
      message.error('指定失败');
    } finally {
      setAssigning(false);
    }
  };

  const columns: TableColumnsType<FinanceInvoicePdf> = [
    { title: '发票号码', dataIndex: 'invoiceNo', width: 200, ellipsis: true },
    { title: '开票日期', dataIndex: 'invoiceDate', width: 110 },
    { title: '购方名称', dataIndex: 'buyerName', ellipsis: true },
    {
      title: '价税合计',
      dataIndex: 'totalAmount',
      width: 110,
      align: 'right',
      render: (v) => (v === null || v === undefined || v === '' ? '-' : Number(v).toFixed(2)),
    },
    {
      title: '业务员',
      dataIndex: 'salesman',
      width: 120,
      render: (v, record) =>
        v ? (
          <Space size={4}>
            <span>{v}</span>
            {record.salesmanSource === 'MANUAL' ? <Tag color="blue">手工</Tag> : null}
          </Space>
        ) : (
          '-'
        ),
    },
    {
      title: '匹配状态',
      dataIndex: 'matchStatus',
      width: 100,
      render: (v) =>
        v === 1 ? <Tag color="success">已匹配</Tag> : <Tag color="warning">未匹配</Tag>,
    },
    { title: '上传人', dataIndex: 'uploadUser', width: 90 },
    {
      title: '文件名',
      dataIndex: 'fileName',
      ellipsis: true,
      render: (v, record) => (
        <Tooltip title={record.parseMessage || undefined}>
          <span>{v || '-'}</span>
        </Tooltip>
      ),
    },
    { title: '大小', dataIndex: 'fileSize', width: 90, render: (v) => formatFileSize(v) },
    { title: '上传时间', dataIndex: 'createdAt', width: 170, render: (v) => v || '-' },
    {
      title: '操作',
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0}>
          <Tooltip title="下载">
            <Button
              type="link"
              size="small"
              icon={<DownloadOutlined />}
              loading={downloadingId === record.id}
              disabled={downloadingId !== null && downloadingId !== record.id}
              onClick={() => handleDownload(record)}
            />
          </Tooltip>
          {record.matchStatus !== 1 ? (
            <Tooltip title="指定业务员">
              <Button
                type="link"
                size="small"
                icon={<UserSwitchOutlined />}
                onClick={() => openAssign(record)}
              />
            </Tooltip>
          ) : null}
          <Tooltip title="删除">
            <Button
              type="link"
              size="small"
              danger
              icon={<DeleteOutlined />}
              loading={deleting}
              onClick={() => handleDelete([record.id])}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} xl={14}>
          <Card title="上传发票 PDF" size="small">
            <Space align="start" wrap>
              <Upload
                multiple
                accept=".pdf"
                fileList={pdfFileList}
                beforeUpload={() => false}
                onChange={({ fileList }) => setPdfFileList(fileList)}
              >
                <Button icon={<InboxOutlined />}>选择 PDF（可多选）</Button>
              </Upload>
              <Button type="primary" loading={uploading} onClick={handleUploadPdf}>
                上传 PDF
              </Button>
            </Space>
            <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
              系统按文件名 / PDF 正文识别购方抬头并自动匹配业务员；单个文件失败不影响其它文件。
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card title="上传 ZIP 包" size="small">
            <Space align="start" wrap>
              <Upload
                accept=".zip"
                maxCount={1}
                fileList={zipFileList}
                beforeUpload={() => false}
                onChange={({ fileList }) => setZipFileList(fileList)}
              >
                <Button icon={<InboxOutlined />}>选择 ZIP</Button>
              </Upload>
              <Button type="primary" loading={uploading} onClick={handleUploadZip}>
                上传 ZIP
              </Button>
            </Space>
            <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
              几百张发票建议打包成 ZIP（UTF-8 编码）上传；包内可含子目录，仅处理 .pdf。
            </Typography.Text>
          </Card>
        </Col>
      </Row>

      <Card title="发票列表">
        <Space wrap style={{ marginBottom: 16 }}>
          <Input
            allowClear
            placeholder="业务员（精确）"
            style={{ width: 160 }}
            value={salesman}
            onChange={(e) => setSalesman(e.target.value)}
          />
          <Input
            allowClear
            placeholder="购方抬头（模糊）"
            style={{ width: 200 }}
            value={buyerName}
            onChange={(e) => setBuyerName(e.target.value)}
          />
          <Select
            allowClear
            placeholder="匹配状态"
            style={{ width: 140 }}
            value={matchStatus}
            onChange={setMatchStatus}
            options={[
              { label: '已匹配', value: 1 },
              { label: '未匹配', value: 0 },
            ]}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={() => fetchList()}>
            查询
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              resetFilters();
              fetchList({ salesman: '', buyerName: '', matchStatus: undefined });
            }}
          >
            重置
          </Button>
          <Button icon={<DownloadOutlined />} loading={downloading} onClick={handleDownloadZip}>
            下载选中（{selectedRowKeys.length}）
          </Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            loading={deleting}
            disabled={!selectedRowKeys.length}
            onClick={() => handleDelete(selectedRowKeys.map((k) => Number(k)))}
          >
            删除选中（{selectedRowKeys.length}）
          </Button>
        </Space>

        <Table<FinanceInvoicePdf>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={dataSource}
          scroll={{ x: 1600 }}
          rowSelection={{ selectedRowKeys, onChange: setSelectedRowKeys }}
          pagination={{ pageSize: 20, showSizeChanger: true, showTotal: (t) => `共 ${t} 张` }}
        />
      </Card>

      <Modal
        title="上传结果"
        open={resultVisible}
        width={720}
        onCancel={() => setResultVisible(false)}
        footer={<Button onClick={() => setResultVisible(false)}>关闭</Button>}
      >
        {uploadResult ? (
          <>
            <Alert
              type={uploadResult.failedCount || uploadResult.unmatchedCount ? 'warning' : 'success'}
              showIcon
              message={`共 ${uploadResult.totalCount} 个文件：入库并匹配 ${uploadResult.matchedCount}，未匹配 ${uploadResult.unmatchedCount}，失败 ${uploadResult.failedCount}`}
              style={{ marginBottom: 12 }}
            />
            {uploadResult.unmatched?.length ? (
              <>
                <Typography.Text strong>未匹配（到列表中可「指定业务员」）</Typography.Text>
                <List
                  size="small"
                  style={{ marginBottom: 12 }}
                  dataSource={uploadResult.unmatched}
                  renderItem={(item) => (
                    <List.Item>
                      <Space direction="vertical" size={0} style={{ width: '100%' }}>
                        <Typography.Text ellipsis={{ tooltip: item.fileName }}>
                          {item.fileName}
                        </Typography.Text>
                        <Typography.Text type="secondary">
                          抬头：{item.buyerName || '-'}　原因：{item.reason || '-'}
                        </Typography.Text>
                      </Space>
                    </List.Item>
                  )}
                />
              </>
            ) : null}
            {uploadResult.failed?.length ? (
              <>
                <Typography.Text strong>失败（未入库）</Typography.Text>
                <List
                  size="small"
                  dataSource={uploadResult.failed}
                  renderItem={(item) => (
                    <List.Item>
                      <Space direction="vertical" size={0} style={{ width: '100%' }}>
                        <Typography.Text ellipsis={{ tooltip: item.fileName }}>
                          {item.fileName}
                        </Typography.Text>
                        <Typography.Text type="secondary">{item.reason || '-'}</Typography.Text>
                      </Space>
                    </List.Item>
                  )}
                />
              </>
            ) : null}
          </>
        ) : null}
      </Modal>

      <Modal
        title="指定业务员"
        open={!!assignRecord}
        onCancel={() => setAssignRecord(null)}
        onOk={handleAssign}
        confirmLoading={assigning}
        okText="确定"
        cancelText="取消"
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Typography.Text type="secondary">
            发票：{assignRecord?.invoiceNo || '-'}（{assignRecord?.buyerName || '未识别抬头'}）
          </Typography.Text>
          <Select
            showSearch
            allowClear
            placeholder="搜索并选择业务员"
            style={{ width: '100%' }}
            loading={salesmanOptionsLoading}
            value={assignName || undefined}
            onChange={(value) => setAssignName(value || '')}
            options={salesmanOptions}
            optionFilterProp="label"
            notFoundContent={salesmanOptionsLoading ? '加载中…' : '无匹配人员'}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            列表仅含佩蒂智创人员，指定后将按该姓名归属发票。
          </Typography.Text>
        </Space>
      </Modal>
    </>
  );
};

export default InvoiceAdmin;
