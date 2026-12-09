import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Input, message, Space, Table, Tooltip } from 'antd';
import type { TableColumnsType } from 'antd';
import { DownloadOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import InvoicePdfApi, { type FinanceInvoicePdf } from '@/services/invoicePdfApi';
import { formatFileSize, saveBlob, parseBlobError, openDownloadUrl } from '../utils';

interface MyInvoicesProps {
  /** 当前登录人姓名（业务员端固定筛选自己） */
  username: string;
}

const MyInvoices: React.FC<MyInvoicesProps> = ({ username }) => {
  const [loading, setLoading] = useState(false);
  const [dataSource, setDataSource] = useState<FinanceInvoicePdf[]>([]);
  const [buyerName, setBuyerName] = useState('');
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [downloading, setDownloading] = useState(false);
  // 单张下载中的发票 id（用于行内按钮 loading）
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const fetchList = useCallback(
    async (buyer?: string) => {
      if (!username) {
        message.warning('未获取到当前登录人姓名，无法查询个人发票');
        return;
      }
      setLoading(true);
      try {
        const res = await InvoicePdfApi.list({
          salesman: username,
          buyerName: buyer?.trim() || undefined,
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
    [username],
  );

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  // 单张下载：先取预签名地址，再打开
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

  // 批量下载：选中 -> ids；不选 -> 该业务员全部
  const handleDownloadZip = async (useSelection: boolean) => {
    const ids = selectedRowKeys.map((k) => Number(k));
    if (useSelection && !ids.length) {
      message.warning('请先勾选要下载的发票');
      return;
    }
    const key = 'invoice-zip-download';
    setDownloading(true);
    message.loading({
      content: useSelection ? '正在打包选中的发票…' : '正在打包全部发票…',
      key,
      duration: 0,
    });
    try {
      const res: any = await InvoicePdfApi.downloadZip(
        useSelection ? { ids } : { salesman: username },
      );
      if (res instanceof Blob) {
        if (res.type?.includes('json')) {
          message.error({ content: await parseBlobError(res), key });
          return;
        }
        const fileName = useSelection ? '发票.zip' : `${username}_发票.zip`;
        saveBlob(res, fileName);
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

  const columns: TableColumnsType<FinanceInvoicePdf> = [
    { title: '发票号码', dataIndex: 'invoiceNo', width: 200, ellipsis: true },
    { title: '开票日期', dataIndex: 'invoiceDate', width: 120 },
    { title: '购方名称', dataIndex: 'buyerName', ellipsis: true },
    {
      title: '价税合计',
      dataIndex: 'totalAmount',
      width: 120,
      align: 'right',
      render: (v) => (v === null || v === undefined || v === '' ? '-' : Number(v).toFixed(2)),
    },
    { title: '业务员', dataIndex: 'salesman', width: 100 },
    { title: '上传人', dataIndex: 'uploadUser', width: 100 },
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
    {
      title: '大小',
      dataIndex: 'fileSize',
      width: 90,
      render: (v) => formatFileSize(v),
    },
    {
      title: '上传时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v) => v || '-',
    },
    {
      title: '操作',
      key: 'action',
      width: 60,
      fixed: 'right',
      render: (_, record) => (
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
      ),
    },
  ];

  return (
    <Card>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input
          allowClear
          placeholder="购方抬头（模糊搜索）"
          style={{ width: 240 }}
          value={buyerName}
          onChange={(e) => setBuyerName(e.target.value)}
          onPressEnter={() => fetchList(buyerName)}
        />
        <Button type="primary" icon={<SearchOutlined />} onClick={() => fetchList(buyerName)}>
          查询
        </Button>
        <Button icon={<ReloadOutlined />} onClick={() => fetchList(buyerName)}>
          刷新
        </Button>
        <Button
          icon={<DownloadOutlined />}
          loading={downloading}
          onClick={() => handleDownloadZip(true)}
        >
          下载选中（{selectedRowKeys.length}）
        </Button>
        <Button
          icon={<DownloadOutlined />}
          loading={downloading}
          onClick={() => handleDownloadZip(false)}
        >
          下载我的全部
        </Button>
      </Space>

      <Table<FinanceInvoicePdf>
        rowKey="id"
        size="middle"
        loading={loading}
        columns={columns}
        dataSource={dataSource}
        scroll={{ x: 1300 }}
        rowSelection={{
          selectedRowKeys,
          onChange: setSelectedRowKeys,
        }}
        pagination={{ pageSize: 20, showSizeChanger: true, showTotal: (t) => `共 ${t} 张` }}
      />
    </Card>
  );
};

export default MyInvoices;
