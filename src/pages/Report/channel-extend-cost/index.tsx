import React, { useEffect, useState } from 'react';
import { Button, Space, Tabs } from 'antd';
import { DownloadOutlined, SettingOutlined } from '@ant-design/icons';
import ZfbExtendCostPanel from './zfb';
import PddExtendCostPanel from './pdd';
import DyExtendCostPanel from './dy';
import TmallExtendCostPanel from './tmall';
import XhsExtendCostPanel from './xhs';
import KuaishouExtendCostPanel from './kuaishou';
import WechatExtendCostPanel from './wechat';
import WeimobExtendCostPanel from './weimob';
import JdExtendCostPanel from './jd';
import FeeReportImportModal from './FeeReportImportModal';
import FeeReportDownloadModal from './FeeReportDownloadModal';
import FeeCustomMappingModal from './FeeCustomMappingModal';
import { ensureCustomFeeMappingsLoaded } from './common/customFeeMapping';

const SUB_TAB_KEY = 'channel_extend_cost_sub_tab';
// v2 迁移标记：v2 把默认 tab 从 'pdd' 改成 'zfb'，老用户清掉一次 saved value 让其回到新默认
const MIGRATION_FLAG_KEY = 'channel_extend_cost_sub_tab_v2_migrated';

/**
 * 渠道推广费用 - 一级 Tab
 *
 * 9 个渠道（天猫支付宝/拼多多/抖音/天猫聚合/小红书/京东/快手/微信/微盟）按统一顺序排列。
 * 各渠道共用 ../shared/ChannelExtendCostBase 实现，仅 channel 名称不同。
 * 后续如果某个渠道有独立的业务差异，可在该渠道目录下 fork 一份独立实现。
 */
const ChannelExtendCostTab: React.FC = () => {
  // 管报费用回填弹窗
  const [feeImportVisible, setFeeImportVisible] = useState(false);
  // 管报费用明细下载弹窗
  const [feeDownloadVisible, setFeeDownloadVisible] = useState(false);
  // 业务自定义映射维护弹窗
  const [feeCustomMappingVisible, setFeeCustomMappingVisible] = useState(false);
  // 当前激活的子 tab：zfb / pdd / dy / tmall / xhs / kuaishou / jd
  // 懒加载里做一次性迁移：v2 升级时清掉旧 saved value，让老用户回到新默认 'zfb'（首个 tab）
  // 用版本标记 key 防重复执行；迁移在首次渲染前完成，不会出现"先看到旧 tab 再切"的闪烁
  const [subTab, setSubTab] = useState<string>(() => {
    if (!localStorage.getItem(MIGRATION_FLAG_KEY)) {
      localStorage.removeItem(SUB_TAB_KEY);
      localStorage.setItem(MIGRATION_FLAG_KEY, '1');
      return 'zfb';
    }
    return localStorage.getItem(SUB_TAB_KEY) || 'zfb';
  });

  useEffect(() => {
    localStorage.setItem(SUB_TAB_KEY, subTab);
  }, [subTab]);

  useEffect(() => {
    // 页面加载时预加载业务自定义映射，供各渠道费用统计自动归类「其他/空」使用
    ensureCustomFeeMappingsLoaded(true);
  }, []);

  const subTabItems = [
    { key: 'zfb', label: '天猫支付宝' },
    { key: 'pdd', label: '拼多多' },
    { key: 'dy', label: '抖音' },
    { key: 'tmall', label: '天猫聚合' },
    { key: 'xhs', label: '小红书' },
    { key: 'jd', label: '京东' },
    { key: 'kuaishou', label: '快手' },
    { key: 'wechat', label: '微信' },
    { key: 'weimob', label: '微盟' },
  ];

  const renderSubTabContent = () => {
    switch (subTab) {
      case 'zfb':
        return <ZfbExtendCostPanel />;
      case 'pdd':
        return <PddExtendCostPanel />;
      case 'dy':
        return <DyExtendCostPanel />;
      case 'tmall':
        return <TmallExtendCostPanel />;
      case 'xhs':
        return <XhsExtendCostPanel />;
      case 'kuaishou':
        return <KuaishouExtendCostPanel />;
      case 'jd':
        return <JdExtendCostPanel />;
      case 'wechat':
        return <WechatExtendCostPanel />;
      case 'weimob':
        return <WeimobExtendCostPanel />;
      default:
        return null;
    }
  };

  return (
    <>
      <Tabs
        activeKey={subTab}
        onChange={setSubTab}
        items={subTabItems}
        style={{ marginBottom: 16 }}
        type="card"
        tabBarExtraContent={
          <Space>
            <Button
              icon={<SettingOutlined />}
              onClick={() => setFeeCustomMappingVisible(true)}
            >
              业务自定义映射
            </Button>
            <Button
              icon={<DownloadOutlined />}
              onClick={() => setFeeDownloadVisible(true)}
            >
              下载管报费用
            </Button>
            <Button type="primary" onClick={() => setFeeImportVisible(true)}>
              费用回填到管报表
            </Button>
          </Space>
        }
      />
      {renderSubTabContent()}
      <FeeReportImportModal
        visible={feeImportVisible}
        onClose={() => setFeeImportVisible(false)}
      />
      <FeeReportDownloadModal
        visible={feeDownloadVisible}
        onClose={() => setFeeDownloadVisible(false)}
      />
      <FeeCustomMappingModal
        visible={feeCustomMappingVisible}
        onClose={() => setFeeCustomMappingVisible(false)}
      />
    </>
  );
};

export default ChannelExtendCostTab;
