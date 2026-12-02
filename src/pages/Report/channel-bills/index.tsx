import React, { useEffect, useState } from 'react';
import { Tabs } from 'antd';
import ZfbBillPanel from './zfb';
import TmallBillPanel from './tmall';
import PddBillPanel from './pdd';
import DyBillPanel from './dy';
import XhsBillPanel from './xhs';
import JdBillPanel from './jd';
import KsBillPanel from './kuaishou';
import WechatBillPanel from './wechat';
import WeimobBillPanel from './weimob';
import ExportAllChannelBillsButton from './common/ExportAllChannelBillsButton';
import ExportAllChannelBillSummaryButton from './common/ExportAllChannelBillSummaryButton';

const SUB_TAB_KEY = 'channel_bills_sub_tab';

const ChannelBillsTab: React.FC = () => {
  // 当前激活的子 tab：zfb / pdd / dy / tmall / xhs / jd / ks / wechat
  const [billSubTab, setBillSubTab] = useState<string>(() => {
    return localStorage.getItem(SUB_TAB_KEY) || 'zfb';
  });

  useEffect(() => {
    localStorage.setItem(SUB_TAB_KEY, billSubTab);
  }, [billSubTab]);

  const billSubTabItems = [
    { key: 'zfb', label: '天猫支付宝' },
    { key: 'pdd', label: '拼多多' },
    { key: 'dy', label: '抖音' },
    { key: 'tmall', label: '天猫聚合' },
    { key: 'xhs', label: '小红书' },
    { key: 'jd', label: '京东' },
    { key: 'ks', label: '快手' },
    { key: 'wechat', label: '微信' },
    { key: 'weimob', label: '微盟' },
  ];

  const renderSubTabContent = () => {
    switch (billSubTab) {
      case 'zfb':
        return <ZfbBillPanel />;
      case 'tmall':
        return <TmallBillPanel />;
      case 'pdd':
        return <PddBillPanel />;
      case 'dy':
        return <DyBillPanel />;
      case 'xhs':
        return <XhsBillPanel />;
      case 'jd':
        return <JdBillPanel />;
      case 'ks':
        return <KsBillPanel />;
      case 'wechat':
        return <WechatBillPanel />;
      case 'weimob':
        return <WeimobBillPanel />;
      default:
        return null;
    }
  };

  return (
    <>
      {/* TAB 栏上方右侧：一键导出所有渠道（所有 TAB）该月的账单汇总 / 账单文件 */}
      <div
        style={{
          marginBottom: 8,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 8,
        }}
      >
        <ExportAllChannelBillSummaryButton />
        <ExportAllChannelBillsButton />
      </div>
      <Tabs
        activeKey={billSubTab}
        onChange={setBillSubTab}
        items={billSubTabItems}
        style={{ marginBottom: 16 }}
        type="card"
      />
      {renderSubTabContent()}
    </>
  );
};

export default ChannelBillsTab;
