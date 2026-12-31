import React, { useEffect, useState } from 'react';
import { useAccess } from '@umijs/max';
import { PageContainer } from '@ant-design/pro-components';
import { Result, Spin } from 'antd';
import dayjs from 'dayjs';
import InvoiceApi from '@/services/invoiceApi';

/**
 * 发票相关页面的访问守卫：
 * - 白名单人员（信息部/财务部/指定人员，即 canGeneralPermissions）直接放行，展示全部数据；
 * - 其他登录用户：用姓名匹配近 12 个月的开票单据，有单据才放行，且只展示自己的；
 * - 无单据则显示「无权限」。
 */
type AccessState = 'checking' | 'allowed' | 'denied';

interface InvoiceAccessGuardProps {
  /** 页面名称，用于无权限提示文案 */
  pageName?: string;
  /** ownSalesman：undefined 表示白名单（看全部）；字符串表示非白名单（只看该业务员） */
  children: (ownSalesman?: string) => React.ReactNode;
}

const ACCESS_CHECK_MONTHS = 12;

/** 无权限提示插画：单据 + 锁 */
const NoAccessIllustration: React.FC = () => (
  <svg
    width="200"
    height="160"
    viewBox="0 0 200 160"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <ellipse cx="100" cy="148" rx="64" ry="8" fill="#EEF2FF" />
    <rect
      x="52"
      y="16"
      width="96"
      height="122"
      rx="12"
      fill="#F7F9FF"
      stroke="#C7D2FE"
      strokeWidth="2"
    />
    <rect x="70" y="40" width="60" height="8" rx="4" fill="#DDE3FF" />
    <rect x="70" y="60" width="44" height="8" rx="4" fill="#DDE3FF" />
    <rect x="70" y="80" width="52" height="8" rx="4" fill="#DDE3FF" />
    <path
      d="M82 116v-10a18 18 0 1 1 36 0v10"
      stroke="#4F6EF7"
      strokeWidth="7"
      strokeLinecap="round"
    />
    <rect x="70" y="112" width="60" height="42" rx="10" fill="#4F6EF7" />
    <circle cx="100" cy="130" r="5" fill="#fff" />
    <rect x="97.5" y="132" width="5" height="12" rx="2.5" fill="#fff" />
    <circle cx="163" cy="52" r="16" fill="#FFF1F0" />
    <path d="M163 44v10" stroke="#FF4D4F" strokeWidth="3" strokeLinecap="round" />
    <circle cx="163" cy="60" r="2" fill="#FF4D4F" />
  </svg>
);

const InvoiceAccessGuard: React.FC<InvoiceAccessGuardProps> = ({
  pageName = '开票申请',
  children,
}) => {
  const access = useAccess();
  const [accessState, setAccessState] = useState<AccessState>('checking');
  const [ownSalesman, setOwnSalesman] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    const checkAccess = async () => {
      // 白名单直接放行，看全部
      if (access?.canGeneralPermissions) {
        if (!cancelled) {
          setOwnSalesman(undefined);
          setAccessState('allowed');
        }
        return;
      }

      // 取当前登录用户名（钉钉姓名）
      let username = '';
      try {
        username = JSON.parse(localStorage.getItem('user-check') || '{}')?.username || '';
      } catch {
        username = '';
      }
      if (!username) {
        if (!cancelled) setAccessState('denied');
        return;
      }

      // 近 12 个月
      const start = dayjs().subtract(ACCESS_CHECK_MONTHS, 'month').format('YYYY-MM-DD');
      const end = dayjs().format('YYYY-MM-DD');
      const searchStr = JSON.stringify([
        { searchName: 'salesman', searchType: 'equals', searchValue: `"${username}"` },
        { searchName: 'date', searchType: 'betweenStr', searchValue: `${start},${end}` },
      ]);

      try {
        // 待提交（状态 0）+ 审核/历史（状态非 0）都查，只要有一张单子就放行
        const [noAppRes, appRes] = await Promise.all([
          InvoiceApi.getInvoiceNoAppPage({ pageNo: 1, pageSize: 1, searchStr }),
          InvoiceApi.getInvoiceAppPage({ pageNo: 1, pageSize: 1, searchStr }),
        ]);
        const hasData = (noAppRes?.data?.total || 0) > 0 || (appRes?.data?.total || 0) > 0;
        if (!cancelled) {
          if (hasData) {
            setOwnSalesman(username);
            setAccessState('allowed');
          } else {
            setAccessState('denied');
          }
        }
      } catch {
        if (!cancelled) setAccessState('denied');
      }
    };

    checkAccess();
    return () => {
      cancelled = true;
    };
  }, [access?.canGeneralPermissions]);

  if (accessState === 'checking') {
    return (
      <PageContainer>
        <div style={{ padding: '80px 0', textAlign: 'center' }}>
          <Spin size="large" />
          <div style={{ marginTop: 12, color: '#8c8c8c' }}>正在校验访问权限...</div>
        </div>
      </PageContainer>
    );
  }

  if (accessState === 'denied') {
    return (
      <PageContainer>
        <Result
          icon={<NoAccessIllustration />}
          subTitle={
            <div
              style={{
                fontSize: 22,
                fontWeight: 700,
                lineHeight: 1.7,
                color: '#1f1f1f',
                maxWidth: 720,
                margin: '0 auto',
              }}
            >
              您近 12 个月内没有开票单据，无法访问{pageName}页。
            </div>
          }
        />
      </PageContainer>
    );
  }

  return <>{children(ownSalesman)}</>;
};

export default InvoiceAccessGuard;
