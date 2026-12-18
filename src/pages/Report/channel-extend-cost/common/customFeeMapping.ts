import { useEffect, useState } from 'react';
import { ChannelExtendCostApi, type FinanceFeeCustomMapping } from '@/services/channelExtendCostApi';

/**
 * 管报费用业务自定义映射（前端缓存 + 匹配）
 *
 * 规则：当某行业务的分类（一级）或管报名称（二级）为「其他」/「空」时，
 * 用该行的业务描述精确匹配用户维护的映射；命中后用映射的一级/二级/税率覆盖。
 */
const STORAGE_KEY = 'channel_extend_cost_custom_fee_mapping_v1';

const normalizeDesc = (v?: string | null) => String(v ?? '').trim();

export const CUSTOM_MAPPING_CHANNELS = [
  { label: '天猫', value: '天猫' },
  { label: '拼多多', value: '拼多多' },
  { label: '抖音', value: '抖音' },
  { label: '京东', value: '京东' },
  { label: '小红书', value: '小红书' },
  { label: '快手', value: '快手' },
  { label: '微信', value: '微信' },
  { label: '微盟', value: '微盟' },
];

/** 渠道归一：兼容页面/接口可能传入的渠道码 */
export const normalizeChannel = (channel?: string | null): string => {
  const c = String(channel ?? '').trim();
  if (!c) return '';
  if (['zfb', 'tm', '支付宝', '天猫聚合', '天猫支付宝'].includes(c)) return '天猫';
  if (c === 'pdd') return '拼多多';
  if (c === 'dy') return '抖音';
  if (['jd1', 'jd2', 'jd_self', '京东自营'].includes(c)) return '京东';
  if (c === 'xhs') return '小红书';
  if (c === 'ks') return '快手';
  if (c === 'wx') return '微信';
  if (c === 'wm') return '微盟';
  return c;
};

const buildMap = (list: FinanceFeeCustomMapping[]) => {
  const map = new Map<string, FinanceFeeCustomMapping>();
  (list || []).forEach((item) => {
    const channel = normalizeChannel(item?.channel);
    const desc = normalizeDesc(item?.businessDesc);
    if (!channel || !desc || !item?.firstLevel || !item?.secondLevel) return;
    const key = `${channel}|${desc}`;
    if (!map.has(key)) map.set(key, item);
  });
  return map;
};

const readStorage = (): FinanceFeeCustomMapping[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

let mappings: FinanceFeeCustomMapping[] = readStorage();
let mappingMap = buildMap(mappings);
let loaded = false;
let loadPromise: Promise<void> | null = null;
let mappingVersion = 0;
const mappingListeners = new Set<() => void>();

export const getCustomFeeMappingVersion = () => mappingVersion;

export function subscribeCustomFeeMapping(listener: () => void): () => void {
  mappingListeners.add(listener);
  return () => {
    mappingListeners.delete(listener);
  };
}

/** 页面组件订阅映射版本，映射新增/修改/删除后自动重算费用统计 */
export function useCustomFeeMappingVersion(): number {
  const [version, setVersion] = useState(mappingVersion);
  useEffect(() => {
    const listener = () => setVersion(mappingVersion);
    const unsubscribe = subscribeCustomFeeMapping(listener);
    listener();
    return unsubscribe;
  }, []);
  return version;
}

export function getCachedCustomMappings(): FinanceFeeCustomMapping[] {
  return mappings;
}

export function setCustomFeeMappings(list: FinanceFeeCustomMapping[]) {
  mappings = Array.isArray(list) ? list : [];
  mappingMap = buildMap(mappings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mappings));
  } catch {
    // 忽略本地存储失败
  }
  mappingVersion += 1;
  mappingListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // 忽略订阅组件异常
    }
  });
}

/** 确保已从后端加载自定义映射（页面初始化/点击费用统计前调用） */
export async function ensureCustomFeeMappingsLoaded(force = false): Promise<void> {
  if (!force && loaded) return;
  if (loadPromise) return loadPromise;
  loadPromise = ChannelExtendCostApi.getFeeCustomMappings()
    .then((res) => {
      if (res && res.code === 200 && Array.isArray(res.data)) {
        setCustomFeeMappings(res.data);
        loaded = true;
      }
    })
    .catch((e) => {
      console.warn('加载管报费用业务自定义映射失败（使用本地缓存）', e);
    })
    .finally(() => {
      loadPromise = null;
    });
  return loadPromise;
}

export function isUnclassifiedLevel(value?: string | null): boolean {
  const v = normalizeDesc(value);
  return !v || v === '其他' || v === '空';
}

export function findCustomFeeMapping(
  channel: string | null | undefined,
  businessDesc?: string | null,
): FinanceFeeCustomMapping | null {
  const ch = normalizeChannel(channel);
  const desc = normalizeDesc(businessDesc);
  if (!ch || !desc) return null;
  return mappingMap.get(`${ch}|${desc}`) || null;
}

/** 分类/名称为其他或空时按 渠道+业务描述 查自定义映射；命中返回映射后的分类与税率 */
export function resolveCustomFeeClassification(
  channel: string | null | undefined,
  firstLevel?: string | null,
  secondLevel?: string | null,
  businessDesc?: string | null,
): { firstLevel: string; secondLevel: string; taxRate: number; businessDesc: string } | null {
  if (!isUnclassifiedLevel(firstLevel) && !isUnclassifiedLevel(secondLevel)) return null;
  // 天猫等没有独立业务描述的渠道：业务描述为空时用当前二级名称（分类列）作为匹配键
  const matchDesc = normalizeDesc(businessDesc) || normalizeDesc(secondLevel);
  const m = findCustomFeeMapping(channel, matchDesc);
  if (!m) return null;
  const fl = normalizeDesc(m.firstLevel);
  const sl = normalizeDesc(m.secondLevel);
  if (!fl || !sl) return null;
  return {
    firstLevel: fl,
    secondLevel: sl,
    taxRate: Number(m.taxRate),
    businessDesc: normalizeDesc(m.businessDesc),
  };
}

// 模块加载即异步拉取一次（有本地缓存时先用缓存兜底）
void ensureCustomFeeMappingsLoaded();
