import { PageContainer } from '@ant-design/pro-components';
import React, { useState } from 'react';
import { Tabs, TabsProps } from 'antd';
import { HistoryOutlined, ClockCircleOutlined } from '@ant-design/icons';
import PendingReview from './PendingReview';
import HistoricalRecords from './HistoricalRecords';
import InvoiceAccessGuard from '@/components/InvoiceAccessGuard';

interface InvoiceAuditContentProps {
  /** undefined：白名单看全部；字符串：非白名单只看该业务员 */
  onlyOwnSalesman?: string;
}

const InvoiceAuditContent: React.FC<InvoiceAuditContentProps> = ({ onlyOwnSalesman }) => {
  const [activeKey, setActiveKey] = useState('1');
  const [refreshKey, setRefreshKey] = useState(0);

  const tabsItems: TabsProps['items'] = [
    {
      key: '1',
      label: '开票',
      children: <PendingReview key={`pending-${refreshKey}`} onlyOwnSalesman={onlyOwnSalesman} />,
      icon: <ClockCircleOutlined />,
    },
    {
      key: '2',
      label: '历史记录',
      children: (
        <HistoricalRecords key={`history-${refreshKey}`} onlyOwnSalesman={onlyOwnSalesman} />
      ),
      icon: <HistoryOutlined />,
    },
  ];

  const handleTabChange = (key: string) => {
    setActiveKey(key);
    // 每次切换标签时增加refreshKey，强制重新加载组件
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <PageContainer>
      <Tabs
        activeKey={activeKey}
        onChange={handleTabChange}
        items={tabsItems}
        type="card"
        size="large"
      />
    </PageContainer>
  );
};

const InvoiceAudit: React.FC = () => (
  <InvoiceAccessGuard pageName="开票审核">
    {(ownSalesman) => <InvoiceAuditContent onlyOwnSalesman={ownSalesman} />}
  </InvoiceAccessGuard>
);

export default InvoiceAudit;
