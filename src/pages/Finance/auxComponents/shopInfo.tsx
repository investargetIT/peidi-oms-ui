import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import FinanceApi from '@/services/financeApi';
import { AutoComplete, Button, Form, FormInstance, Input, message, Modal, Radio, Select, Table } from 'antd';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import dayjs from 'dayjs';

export interface ShopInfoModalRef {
  handleShopInfoAdd: () => void;
  handleShopInfoExport: () => void;
}

// 收款账号 JSON 字符串 -> 字符串数组（非法/为空时返回空数组）
const parseCollectionAccounts = (raw: any): string[] => {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v ?? '').trim()).filter(Boolean);
    }
  } catch (e) {
    // 兼容历史非 JSON 数据：按单个账号展示
    return [raw.trim()].filter(Boolean);
  }
  return [];
};

// 店铺信息导出列（对齐表格主要业务字段）
const EXPORT_COLUMNS: { title: string; dataIndex: string }[] = [
  { title: 'ID', dataIndex: 'id' },
  { title: '店铺名称', dataIndex: 'shopName' },
  { title: '旺店通店铺名称', dataIndex: 'wdtName' },
  { title: 'U9名称', dataIndex: 'u9Name' },
  { title: '旺店通店铺编号', dataIndex: 'wdtShopNo' },
  { title: '收款账号', dataIndex: 'collectionAccounts' },
  { title: '团队', dataIndex: 'team' },
  { title: '渠道', dataIndex: 'channel' },
  { title: '平台', dataIndex: 'platform' },
  { title: '组织', dataIndex: 'org' },
  { title: '成本取值组织', dataIndex: 'unitCostOrg' },
  { title: '负责人', dataIndex: 'salesman' },
  { title: '是否参与汇总', dataIndex: 'needSummary' },
  { title: '是否仅退款', dataIndex: 'needRefund' },
];

const ShopInfo = (props: {}, ref: React.Ref<ShopInfoModalRef> | undefined) => {
  const [dataSource, setDataSource] = useState<any[]>([]);
  const [isShopInfoModalOpen, setIsShopInfoModalOpen] = useState(false);
  const shopInfoFormRef = useRef<FormInstance<any>>(null);
  const [shopInfoModalTitle, setShopInfoModalTitle] = useState('新增店铺');
  // 成本取值组织枚举（来自 financeUnitCostApi.getGroupList）
  const [unitCostOrgOptions, setUnitCostOrgOptions] = useState<{ value: string; label: string }[]>([]);

  //#region 请求相关
  const fetchShopPage = () => {
    FinanceApi.getShopPage()
      .then((res) => {
        if (res.code === 200 && res.data) {
          setDataSource([...res.data].reverse());
        }
      })
      .catch((error) => {
        message.error('获取店铺信息失败: ' + error);
        console.error('Failed to fetch shop page:', error);
      });
  };
  //#endregion

  //#region 操作相关
  const handleShopInfoCancel = () => {
    shopInfoFormRef.current?.resetFields();
    setIsShopInfoModalOpen(false);
  };
  const handleShopInfoAdd = () => {
    setShopInfoModalTitle('新增店铺');
    setIsShopInfoModalOpen(true);
  };
  const handleShopInfoEdit = (record: any) => {
    setShopInfoModalTitle('编辑店铺');
    setTimeout(() => {
      const accounts = parseCollectionAccounts(record.collectionAccounts);
      shopInfoFormRef.current?.setFieldsValue({
        ...record,
        // 至少保留一行输入框，方便直接编辑/新增
        collectionAccounts: accounts.length ? accounts : [''],
      });
    }, 0);
    setIsShopInfoModalOpen(true);
  };
  // 店铺信息提交
  const handleShopInfoSubmit = async () => {
    // 先校验表单
    const values = await shopInfoFormRef.current?.validateFields();
    if (!values) {
      return;
    }
    // 收款账号：数组 -> 去空去重后的 JSON 字符串（空数组提交 null 以清空）
    const accountList = Array.from(
      new Set(
        (Array.isArray(values.collectionAccounts) ? values.collectionAccounts : [])
          .map((v: any) => String(v ?? '').trim())
          .filter(Boolean),
      ),
    );
    const payload = {
      ...values,
      collectionAccounts: accountList.length ? JSON.stringify(accountList) : null,
    };
    if (shopInfoModalTitle === '新增店铺') {
      try {
        const res = await FinanceApi.postShopNew(payload);
        if (res.code !== 200) {
          message.error('店铺信息新增失败: ' + res.msg);
          return;
        }
        message.success('店铺信息新增成功');
        fetchShopPage();
        handleShopInfoCancel();
      } catch (error) {
        message.error('店铺信息新增失败: ' + error);
      }
    } else {
      try {
        const res = await FinanceApi.postShopUpdate(payload);
        if (res.code !== 200) {
          message.error('店铺信息修改失败: ' + res.msg);
          return;
        }
        message.success('店铺信息修改成功');
        fetchShopPage();
        handleShopInfoCancel();
      } catch (error) {
        message.error('店铺信息修改失败' + error);
      }
    }
  };
  // 店铺信息导出（导出当前全量店铺列表为 Excel）
  const handleShopInfoExport = async () => {
    if (!dataSource.length) {
      message.warning('暂无店铺信息可导出');
      return;
    }
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'peidi-oms-ui';
      workbook.created = new Date();
      const sheet = workbook.addWorksheet('店铺信息');

      // 表头
      sheet.addRow(EXPORT_COLUMNS.map((c) => c.title));
      sheet.getRow(1).eachCell((cell) => {
        cell.font = { bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      // 数据
      dataSource.forEach((record) => {
        sheet.addRow(
          EXPORT_COLUMNS.map((c) => {
            const v = record[c.dataIndex];
            // 是否参与汇总 / 是否仅退款：1→是 0→否
            if (c.dataIndex === 'needSummary' || c.dataIndex === 'needRefund') {
              return v === 1 || v === '1' ? '是' : v === 0 || v === '0' ? '否' : v ?? '';
            }
            // 收款账号：JSON 数组转顿号分隔
            if (c.dataIndex === 'collectionAccounts') {
              return parseCollectionAccounts(v).join('、');
            }
            return v ?? '';
          }),
        );
      });

      // 列宽
      sheet.columns = EXPORT_COLUMNS.map((c, idx) => ({
        width: Math.max(12, c.title.length * 2 + 4),
        key: String(idx),
      }));

      const buffer = await workbook.xlsx.writeBuffer();
      saveAs(
        new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `店铺信息_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`,
      );
      message.success(`导出成功：共 ${dataSource.length} 条`);
    } catch (error) {
      console.error('导出店铺信息失败:', error);
      message.error('导出失败，请稍后重试');
    }
  };
  //#endregion

  useEffect(() => {
    fetchShopPage();
    fetchUnitCostOrgOptions();
  }, []);

  // 获取成本取值组织枚举
  const fetchUnitCostOrgOptions = async () => {
    try {
      const res = await FinanceApi.getUnitCostOrgList();
      if (res.code === 200 && Array.isArray(res.data)) {
        setUnitCostOrgOptions(
          res.data.map((item) => ({ value: item, label: item })),
        );
      }
    } catch (error) {
      message.error('获取成本取值组织失败: ' + error);
      console.error('Failed to fetch unit cost org list:', error);
    }
  };

  // 自动生成店铺名称筛选选项
  const shopNameFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniqueShopNames = Array.from(
      new Set(dataSource.filter((item) => item.shopName).map((item) => item.shopName)),
    );

    return uniqueShopNames.map((name) => ({
      text: name,
      value: name,
    }));
  }, [dataSource]);
  // 自动生成团队筛选选项
  const teamFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniqueTeams = Array.from(
      new Set(dataSource.filter((item) => item.team).map((item) => item.team)),
    );

    return uniqueTeams.map((team) => ({
      text: team,
      value: team,
    }));
  }, [dataSource]);

  // 自动生成渠道筛选选项
  const channelFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniqueChannels = Array.from(
      new Set(dataSource.filter((item) => item.channel).map((item) => item.channel)),
    );

    return uniqueChannels.map((channel) => ({
      text: channel,
      value: channel,
    }));
  }, [dataSource]);

  // 自动生成平台筛选选项
  const platformFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniquePlatforms = Array.from(
      new Set(dataSource.filter((item) => item.platform).map((item) => item.platform)),
    );

    return uniquePlatforms.map((platform) => ({
      text: platform,
      value: platform,
    }));
  }, [dataSource]);

  // 自动生成旺店通店铺名称筛选选项
  const wdtNameFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniqueWdtNames = Array.from(
      new Set(dataSource.filter((item) => item.wdtName).map((item) => item.wdtName)),
    );

    return uniqueWdtNames.map((name) => ({
      text: name,
      value: name,
    }));
  }, [dataSource]);

  // 自动生成组织筛选选项
  const orgFilters = React.useMemo(() => {
    if (!dataSource.length) return [];

    const uniqueOrgs = Array.from(
      new Set(dataSource.filter((item) => item.org).map((item) => item.org)),
    );

    return uniqueOrgs.map((org) => ({
      text: org,
      value: org,
    }));
  }, [dataSource]);

  const columns: any = [
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
    },
    {
      title: '店铺名称',
      dataIndex: 'shopName',
      key: 'shopName',
      filters: shopNameFilters,
      onFilter: (value: string, record: { shopName: string | string[] }) =>
        record.shopName === value,
      filterSearch: true,
    },
    {
      title: '旺店通店铺名称',
      dataIndex: 'wdtName',
      key: 'wdtName',
      filters: wdtNameFilters,
      onFilter: (value: string, record: { wdtName: string | string[] }) =>
        record.wdtName === value,
      filterSearch: true,
    },
    {
      title: 'U9名称',
      dataIndex: 'u9Name',
      key: 'u9Name',
    },
    {
      title: '旺店通店铺编号',
      dataIndex: 'wdtShopNo',
      key: 'wdtShopNo',
    },
    {
      title: '收款账号',
      dataIndex: 'collectionAccounts',
      key: 'collectionAccounts',
      render: (value: any) => {
        const list = parseCollectionAccounts(value);
        return list.length ? list.join('、') : '';
      },
    },
    {
      title: '别名',
      dataIndex: 'otherName',
      key: 'otherName',
      hidden: true,
    },
    {
      title: '团队',
      dataIndex: 'team',
      key: 'team',
      filters: teamFilters,
      onFilter: (value: string, record: { team: string | string[] }) => record.team === value,
      filterSearch: true,
    },
    {
      title: '渠道',
      dataIndex: 'channel',
      key: 'channel',
      filters: channelFilters,
      onFilter: (value: string, record: { channel: string | string[] }) => record.channel === value,
      filterSearch: true,
    },
    {
      title: '平台',
      dataIndex: 'platform',
      key: 'platform',
      filters: platformFilters,
      onFilter: (value: string, record: { platform: string | string[] }) =>
        record.platform === value,
      filterSearch: true,
    },
    {
      title: '组织',
      dataIndex: 'org',
      key: 'org',
      filters: orgFilters,
      onFilter: (value: string, record: { org: string | string[] }) => record.org === value,
      filterSearch: true,
    },
    {
      title: '成本取值组织',
      dataIndex: 'unitCostOrg',
      key: 'unitCostOrg',
      filters: unitCostOrgOptions.map((o) => ({ text: o.label, value: o.value })),
      onFilter: (value: string, record: { unitCostOrg: string | string[] }) =>
        record.unitCostOrg === value,
      filterSearch: true,
    },
    {
      title: '负责人_',
      dataIndex: 'principal',
      key: 'principal',
      hidden: true,
    },
    {
      title: '负责人',
      dataIndex: 'salesman',
      key: 'salesman',
    },
    {
      title: 'DSR日期',
      dataIndex: 'dsrDate',
      key: 'dsrDate',
      hidden: true,
    },
    {
      title: '物流评分',
      dataIndex: 'logisticScore',
      key: 'logisticScore',
      hidden: true,
    },
    {
      title: '产品评分',
      dataIndex: 'productScore',
      key: 'productScore',
      hidden: true,
    },
    {
      title: '服务评分',
      dataIndex: 'serviceScore',
      key: 'serviceScore',
      hidden: true,
    },
    {
      title: '是否参与汇总',
      dataIndex: 'needSummary',
      key: 'needSummary',
      render: (value: number) =>
        value === 1 ? (
          <span style={{ color: 'green' }}>是</span>
        ) : (
          <span style={{ color: 'red' }}>否</span>
        ),
    },
    {
      title: '是否仅退款',
      dataIndex: 'needRefund',
      key: 'needRefund',
      render: (value: number) =>
        value === 1 ? (
          <span style={{ color: 'green' }}>是</span>
        ) : (
          <span style={{ color: 'red' }}>否</span>
        ),
      filters: [
        {
          text: '是',
          value: 1,
        },
        {
          text: '否',
          value: 0,
        },
      ],
      onFilter: (value: number, record: { needRefund: number }) => record.needRefund === value,
    },
    {
      title: '目标',
      dataIndex: 'target',
      key: 'target',
      hidden: true,
    },
    {
      title: '年份',
      dataIndex: 'year',
      key: 'year',
      hidden: true,
    },
    {
      title: '操作',
      dataIndex: 'operation',
      key: 'operation',
      fixed: 'right',
      render: (value: number, record: any) => (
        <>
          <Button type="link" size="small" onClick={() => handleShopInfoEdit(record)}>
            编辑
          </Button>
        </>
      ),
    },
  ];

  // 表头不换行：列较多，避免表头文字折行（配合表格横向滚动）
  columns.forEach((col: any) => {
    col.onHeaderCell = () => ({ style: { whiteSpace: 'nowrap' } });
  });

  useImperativeHandle(ref, () => ({
    handleShopInfoAdd,
    handleShopInfoExport,
    fetchShopPage,
  }));

  return (
    <div>
      <Table
        size="small"
        dataSource={dataSource}
        columns={columns}
        pagination={false}
        rowKey="id"
        scroll={{ x: 'max-content' }}
      />

      <Modal
        title={shopInfoModalTitle}
        closable={{ 'aria-label': 'Custom Close Button' }}
        open={isShopInfoModalOpen}
        onOk={() => {
          handleShopInfoSubmit();
        }}
        onCancel={() => {
          handleShopInfoCancel();
        }}
      >
        <Form
          ref={shopInfoFormRef}
          name="shopInfoForm"
          labelCol={{ span: 6 }}
          wrapperCol={{ span: 16 }}
          style={{ maxWidth: 600 }}
          initialValues={{}}
          autoComplete="off"
        >
          <Form.Item<any> label="ID" name="id" hidden>
            <Input />
          </Form.Item>
          <Form.Item<any>
            label="店铺名称"
            name="shopName"
            rules={[{ required: true, message: '请输入店铺名称' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item<any>
            label="旺店通店铺名称"
            name="wdtName"
            rules={[{ required: true, message: '请输入旺店通店铺名称' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item<any> label="U9名称" name="u9Name">
            <Input placeholder="请输入U9名称" />
          </Form.Item>
          <Form.Item<any> label="旺店通店铺编号" name="wdtShopNo">
            <Input placeholder="请输入旺店通店铺编号" />
          </Form.Item>
          <Form.Item<any> label="收款账号">
            <Form.List name="collectionAccounts" initialValue={['']}>
              {(fields, { add, remove }) => (
                <>
                  {fields.map((field) => (
                    <div key={field.key} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                      <Form.Item {...field} style={{ flex: 1, marginBottom: 0 }}>
                        <Input placeholder="请输入收款账号（可添加多个）" allowClear />
                      </Form.Item>
                      {fields.length > 1 && (
                        <Button danger onClick={() => remove(field.name)}>
                          删除
                        </Button>
                      )}
                    </div>
                  ))}
                  <Button type="dashed" onClick={() => add('')} block>
                    + 添加收款账号
                  </Button>
                </>
              )}
            </Form.List>
          </Form.Item>
          <Form.Item<any>
            label="团队"
            name="team"
          >
            <AutoComplete
              placeholder="请选择或输入团队"
              allowClear
              options={teamFilters.map((f) => ({ value: f.value, label: f.text }))}
              filterOption={(input, option) =>
                String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item<any>
            label="渠道"
            name="channel"
            rules={[{ required: true, message: '请选择渠道' }]}
          >
            <Select
              placeholder="请选择渠道"
              showSearch
              allowClear
              options={channelFilters.map((f) => ({ value: f.value, label: f.text }))}
            />
          </Form.Item>
          <Form.Item<any>
            label="平台"
            name="platform"
            rules={[{ required: true, message: '请选择平台' }]}
          >
            <Select
              placeholder="请选择平台"
              showSearch
              allowClear
              options={platformFilters.map((f) => ({ value: f.value, label: f.text }))}
            />
          </Form.Item>
          <Form.Item<any>
            label="组织"
            name="org"
            rules={[{ required: true, message: '请输入组织' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item<any>
            label="成本取值组织"
            name="unitCostOrg"
            rules={[{ required: true, message: '请选择成本取值组织' }]}
          >
            <Select
              placeholder="请选择成本取值组织"
              showSearch
              allowClear
              options={unitCostOrgOptions}
            />
          </Form.Item>
          <Form.Item<any>
            label="负责人"
            name="salesman"
            rules={[{ required: true, message: '请输入负责人' }]}
          >
            <Input />
          </Form.Item>
          {/* 是否参与汇总 */}
          <Form.Item<any> label="是否参与汇总" name="needSummary" initialValue={1}>
            <Radio.Group>
              <Radio value={1}>是</Radio>
              <Radio value={0}>否</Radio>
            </Radio.Group>
          </Form.Item>
          {/* 是否仅退款 */}
          <Form.Item<any> label="是否仅退款" name="needRefund" initialValue={0}>
            <Radio.Group>
              <Radio value={1}>是</Radio>
              <Radio value={0}>否</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default forwardRef(ShopInfo);
