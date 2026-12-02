/**
 * 各渠道月账单 9 个 TAB 的下载/查询参数
 *
 * 与各 TAB 内部查询条件保持一致（platform 对应各面板「平台」条件；
 * 微信 / 微盟的 platform 同为「微信」，需显式传 channel 区分）。
 * 「导出所有渠道月账单」与「导出所有渠道月账单汇总」共用这一份，避免两处漂移。
 */
export interface ChannelBillSource {
  /** 渠道中文名，同时作为 zip 内的目录名 */
  label: string;
  /** 平台名（各 TAB 查询条件里的 platform 一致） */
  platform: string;
  /** 渠道名（微信/微盟 platform 同为「微信」，需显式传 channel 区分） */
  channel?: string;
}

export const CHANNEL_BILL_SOURCES: ChannelBillSource[] = [
  { label: '天猫支付宝', platform: '支付宝' },
  { label: '拼多多', platform: '拼多多' },
  { label: '抖音', platform: '抖音' },
  { label: '天猫聚合', platform: '天猫' },
  { label: '小红书', platform: '小红书' },
  { label: '京东', platform: '京东' },
  { label: '快手', platform: '快手' },
  { label: '微信', platform: '微信' },
  { label: '微盟', platform: '微信', channel: '微盟' },
];
