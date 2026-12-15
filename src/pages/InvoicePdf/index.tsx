import React, { useMemo } from 'react';
import { PageContainer } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Tabs } from 'antd';
import type { TabsProps } from 'antd';
import { FileDoneOutlined, SettingOutlined } from '@ant-design/icons';
import InvoiceAdmin from './components/InvoiceAdmin';
import MyInvoices from './components/MyInvoices';
import { getCurrentUsername } from './utils';

/**
 * 电子发票：侧边栏仅一个栏目，用 Tab 区分业务
 * - 发票管理：财务 / 信息部（上传 PDF、ZIP，查看全部，手工指定业务员，批量下载）
 * - 我的发票：业务员（只看自己名下，可单张 / 批量下载）
 */
const InvoicePdf: React.FC = () => {
  const access = useAccess();
  const username = useMemo(() => getCurrentUsername(), []);

  const canManage = !!access?.canInvoicePdfManage;

  const items: TabsProps['items'] = [
    ...(canManage
      ? [
          {
            key: 'admin',
            label: '发票管理',
            icon: <SettingOutlined />,
            children: <InvoiceAdmin uploadUser={username} />,
          },
        ]
      : []),
    {
      key: 'mine',
      label: '我的发票',
      icon: <FileDoneOutlined />,
      children: <MyInvoices username={username} />,
    },
  ];

  return (
    <PageContainer>
      <Tabs
        defaultActiveKey={canManage ? 'admin' : 'mine'}
        items={items}
        type="card"
        size="large"
      />
    </PageContainer>
  );
};

export default InvoicePdf;
