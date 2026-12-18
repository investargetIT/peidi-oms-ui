import React, { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, message } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  ChannelExtendCostApi,
  type FinanceFeeCustomMapping,
  type FinanceFeeCustomMappingSaveReq,
} from '@/services/channelExtendCostApi';
import {
  CUSTOM_MAPPING_CHANNELS,
  ensureCustomFeeMappingsLoaded,
  getCachedCustomMappings,
} from './common/customFeeMapping';

export interface FeeCustomMappingModalProps {
  visible: boolean;
  onClose: () => void;
}

const formatRate = (rate?: number | string | null) => {
  const n = Number(rate);
  if (!Number.isFinite(n)) return '-';
  const pct = Math.round(n * 100 * 10000) / 10000;
  return `${n}（${pct}%）`;
};

/**
 * 管报费用业务自定义映射维护弹窗
 *
 * 用户手动维护：业务描述 / 一级名称 / 二级名称 / 税率。
 * 当费用统计的分类或管报名称为「其他」/「空」时，按业务描述匹配本表自动归类。
 */
const FeeCustomMappingModal: React.FC<FeeCustomMappingModalProps> = ({ visible, onClose }) => {
  const [form] = Form.useForm<FinanceFeeCustomMappingSaveReq>();
  const [list, setList] = useState<FinanceFeeCustomMapping[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const selectedChannel = Form.useWatch('channel', form);

  const reload = async () => {
    setLoading(true);
    try {
      await ensureCustomFeeMappingsLoaded(true);
      setList([...getCachedCustomMappings()]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      reload();
    } else {
      form.resetFields();
      setEditingId(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handleResetForm = () => {
    form.resetFields();
    form.setFieldsValue({ taxRate: 0.06 });
    setEditingId(undefined);
  };

  const handleSave = async () => {
    let values: FinanceFeeCustomMappingSaveReq;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    // 天猫没有独立业务描述：业务描述留空时，自动用本次填写的二级名称（分类列）作为匹配键
    if (values.channel === '天猫' && !String(values.businessDesc || '').trim()) {
      values.businessDesc = String(values.secondLevel || '').trim();
    }
    setSaving(true);
    try {
      const res = await ChannelExtendCostApi.saveFeeCustomMapping({
        ...values,
        id: editingId,
      });
      if (!res || res.code !== 200) {
        message.error(res?.msg || '保存失败');
        return;
      }
      message.success(editingId ? '修改成功' : '新增成功');
      handleResetForm();
      await reload();
    } catch (e) {
      console.error('保存业务自定义映射失败:', e);
      message.error('保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (record: FinanceFeeCustomMapping) => {
    setEditingId(record.id);
    form.setFieldsValue({
      channel: record.channel,
      businessDesc: record.businessDesc,
      firstLevel: record.firstLevel,
      secondLevel: record.secondLevel,
      taxRate: Number(record.taxRate),
    });
  };

  const handleDelete = async (record: FinanceFeeCustomMapping) => {
    if (!record.id) return;
    try {
      const res = await ChannelExtendCostApi.deleteFeeCustomMapping(record.id);
      if (!res || res.code !== 200) {
        message.error(res?.msg || '删除失败');
        return;
      }
      message.success('删除成功');
      if (editingId === record.id) handleResetForm();
      await reload();
    } catch (e) {
      console.error('删除业务自定义映射失败:', e);
      message.error('删除失败，请稍后重试');
    }
  };

  const columns = [
    { title: '渠道', dataIndex: 'channel', key: 'channel', width: 100 },
    { title: '业务描述', dataIndex: 'businessDesc', key: 'businessDesc', width: 240 },
    { title: '一级名称', dataIndex: 'firstLevel', key: 'firstLevel', width: 120 },
    { title: '二级名称', dataIndex: 'secondLevel', key: 'secondLevel', width: 160 },
    {
      title: '税率',
      dataIndex: 'taxRate',
      key: 'taxRate',
      width: 130,
      render: (value: number) => formatRate(value),
    },
    {
      title: '操作',
      key: 'action',
      width: 130,
      render: (_: unknown, record: FinanceFeeCustomMapping) => (
        <Space size={4}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title={`确定删除 ${record.channel}「${record.businessDesc}」的映射吗？`}
            okText="删除"
            cancelText="取消"
            onConfirm={() => handleDelete(record)}
          >
            <Button type="link" size="small" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Modal
      title="业务自定义映射维护"
      open={visible}
      onCancel={onClose}
      footer={
        <Button onClick={onClose}>关闭</Button>
      }
      width={980}
      maskClosable={false}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="使用说明"
        description={
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>
            当费用统计中某行分类（一级）或管报名称（二级）为「其他」/「空」时，系统按「渠道 + 业务描述」精确匹配下表，
            命中后自动归类为表里维护的一级名称、二级名称，并按表中税率回填；不同渠道的映射互不通用。
            <br />
            一般渠道填写费用统计中的「业务描述」（如 售后费用-欺诈发货、商品保险服务费）；
            <strong>天猫没有独立业务描述列，业务描述可留空，系统自动用二级名称/分类列名称匹配</strong>
            （如 花呗分期-退款退费）。
            <br />
            税率按小数填写：0.06 表示 6%，0 表示 0%。
          </div>
        }
      />

      <Form<FinanceFeeCustomMappingSaveReq>
        form={form}
        layout="inline"
        initialValues={{ taxRate: 0.06 }}
        style={{ marginBottom: 12, rowGap: 8 }}
      >
        <Form.Item
          name="channel"
          label="渠道"
          rules={[{ required: true, message: '请选择渠道' }]}
        >
          <Select
            placeholder="请选择渠道"
            style={{ width: 110 }}
            options={CUSTOM_MAPPING_CHANNELS}
          />
        </Form.Item>
        <Form.Item
          name="businessDesc"
          label={selectedChannel === '天猫' ? '业务描述/分类' : '业务描述'}
          rules={
            selectedChannel === '天猫'
              ? []
              : [{ required: true, whitespace: true, message: '请输入业务描述' }]
          }
        >
          <Input
            placeholder={
              selectedChannel === '天猫'
                ? '可留空，默认用二级名称（如 花呗分期-退款退费）'
                : '例如：售后费用-欺诈发货'
            }
            style={{ width: 260 }}
            allowClear
          />
        </Form.Item>
        <Form.Item
          name="firstLevel"
          label="一级名称"
          rules={[{ required: true, whitespace: true, message: '请输入一级名称' }]}
        >
          <Input placeholder="例如：平台费用" style={{ width: 130 }} allowClear />
        </Form.Item>
        <Form.Item
          name="secondLevel"
          label="二级名称"
          rules={[{ required: true, whitespace: true, message: '请输入二级名称' }]}
        >
          <Input placeholder="例如：赔付" style={{ width: 140 }} allowClear />
        </Form.Item>
        <Form.Item
          name="taxRate"
          label="税率"
          rules={[{ required: true, message: '请输入税率' }]}
        >
          <InputNumber min={0} max={1} step={0.01} precision={4} style={{ width: 100 }} />
        </Form.Item>
        <Form.Item>
          <Space>
            <Button type="primary" icon={<PlusOutlined />} loading={saving} onClick={handleSave}>
              {editingId ? '保存修改' : '新增映射'}
            </Button>
            <Button onClick={handleResetForm}>重置</Button>
            <Button icon={<ReloadOutlined />} onClick={reload} loading={loading}>
              刷新
            </Button>
          </Space>
        </Form.Item>
      </Form>

      <Table<FinanceFeeCustomMapping>
        size="small"
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={list}
        pagination={{ pageSize: 8, showSizeChanger: false }}
        locale={{ emptyText: '暂无自定义映射' }}
      />
    </Modal>
  );
};

export default FeeCustomMappingModal;
