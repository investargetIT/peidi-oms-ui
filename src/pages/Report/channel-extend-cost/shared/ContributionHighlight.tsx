import React from 'react';
import { Button, Tooltip } from 'antd';
import { CloseOutlined } from '@ant-design/icons';

/**
 * 费用统计弹窗 - 汇总金额取数高亮
 *
 * 点击余额对账里的「本期收款 / 本期费用」金额后：
 *   1. 弹窗内展示该金额由哪些来源金额相加得到（逐项列出）；
 *   2. 下方来源明细表中参与计算的金额单元格加黄底高亮，方便逐格核对。
 */

export type ContributionKind = 'currentCollection' | 'currentExpense';

export const CONTRIBUTION_KIND_LABEL: Record<ContributionKind, string> = {
  currentCollection: '本期收款',
  currentExpense: '本期费用',
};

/** 参与汇总的金额单元格样式类（黄底，见 StatModalTheme） */
export const CONTRIBUTION_CELL_CLASS = 'stat-contribution-cell';

export interface ContributionItem {
  label: string;
  value: number;
  hint?: React.ReactNode;
}

export interface ContributionGroup {
  title?: string;
  items: ContributionItem[];
  /** 分组小计（有则展示；不传则不展示小计行） */
  subtotal?: number;
  subtotalLabel?: string;
}

export interface ContributionAmountProps {
  /** 余额对账中的汇总金额 */
  value: number | null | undefined;
  kind: ContributionKind;
  /** 当前正在高亮的汇总项；null 表示未选中 */
  activeKind: ContributionKind | null;
  onToggle: (kind: ContributionKind) => void;
  /** 页面显示名称（如京东页面列名是「收款」，默认用「本期收款」） */
  title?: string;
}

/**
 * 可点击的汇总金额（本期收款 / 本期费用）。
 * 点击后高亮来源金额，并展开取数明细；再次点击取消。
 */
export const ContributionAmount: React.FC<ContributionAmountProps> = ({
  value,
  kind,
  activeKind,
  onToggle,
  title,
}) => {
  const active = activeKind === kind;
  const label = title || CONTRIBUTION_KIND_LABEL[kind];
  const display = typeof value === 'number' ? value.toFixed(2) : '-';

  const toggle = (event?: React.MouseEvent | React.KeyboardEvent) => {
    event?.stopPropagation();
    onToggle(kind);
  };

  return (
    <Tooltip
      title={
        active
          ? `点击取消高亮「${label}」`
          : `点击查看「${label}」取的是哪些金额，并高亮对应金额格子`
      }
    >
      <span
        role="button"
        tabIndex={0}
        className={`stat-contribution-trigger${active ? ' is-active' : ''}`}
        style={{ fontSize: 12, fontWeight: 'bold' }}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggle(event);
          }
        }}
      >
        {display}
      </span>
    </Tooltip>
  );
};

export interface ContributionDetailPanelProps {
  /** 当前选中的汇总项；null 时不渲染 */
  kind: ContributionKind | null;
  /** 覆盖标题（如京东页面叫「收款」） */
  title?: string;
  groups: ContributionGroup[];
  /** 汇总金额 */
  total: number | null | undefined;
  onClose: () => void;
  /** 额外说明（可选） */
  hint?: React.ReactNode;
}

/**
 * 汇总项取数明细面板：固定在余额对账表下方展示，
 * 逐项列出参与计算的金额，并说明黄底单元格即为来源。
 */
export const ContributionDetailPanel: React.FC<ContributionDetailPanelProps> = ({
  kind,
  title,
  groups,
  total,
  onClose,
  hint,
}) => {
  if (!kind) return null;

  const label = title || CONTRIBUTION_KIND_LABEL[kind];
  const itemCount = groups.reduce((sum, g) => sum + g.items.length, 0);
  const cell: React.CSSProperties = { border: '1px solid #f0d98c', padding: '3px 8px' };

  return (
    <div
      className="stat-contribution-panel"
      style={{
        background: '#fffbe6',
        border: '1px solid #ffe58f',
        borderRadius: 8,
        padding: '10px 12px',
        marginBottom: 16,
        fontSize: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 6,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: '#1f1f1f' }}>
          「{label}」取数明细
          <span style={{ fontSize: 12, fontWeight: 400, color: '#8c6d1f', marginLeft: 8 }}>
            共 {itemCount} 项，合计{' '}
            <strong style={{ color: '#ad6800' }}>
              {typeof total === 'number' ? total.toFixed(2) : '-'}
            </strong>
          </span>
        </div>
        <Button
          type="text"
          size="small"
          icon={<CloseOutlined style={{ fontSize: 11 }} />}
          onClick={onClose}
          style={{ fontSize: 12, height: 22, padding: '0 4px', color: '#8c6d1f' }}
        >
          取消高亮
        </Button>
      </div>
      <div style={{ color: '#8c6d1f', marginBottom: 8, lineHeight: 1.6 }}>
        下方明细表中
        <span
          style={{
            display: 'inline-block',
            background: '#ffe58f',
            padding: '0 4px',
            borderRadius: 2,
            margin: '0 3px',
          }}
        >
          黄底金额格子
        </span>
        即为参与「{label}」计算的取数金额。{hint}
      </div>
      {groups.map((group, groupIndex) => (
        <div
          key={`${group.title || 'group'}-${groupIndex}`}
          style={{ maxHeight: 220, overflow: 'auto', marginBottom: groupIndex === groups.length - 1 ? 0 : 8 }}
        >
          <table
            style={{
              borderCollapse: 'collapse',
              width: '100%',
              background: '#fff',
              fontSize: 12,
            }}
          >
            <tbody>
              {group.title ? (
                <tr>
                  <td
                    colSpan={2}
                    style={{
                      ...cell,
                      background: '#fff7d6',
                      fontWeight: 600,
                      color: '#1f1f1f',
                    }}
                  >
                    {group.title}
                  </td>
                </tr>
              ) : null}
              {group.items.length === 0 ? (
                <tr>
                  <td colSpan={2} style={{ ...cell, color: '#8c8c8c' }}>
                    本月无参与计算的金额
                  </td>
                </tr>
              ) : (
                group.items.map((item, index) => (
                  <tr key={`${item.label}-${index}`}>
                    <td style={{ ...cell, color: '#595959', wordBreak: 'break-all' }}>
                      <div>{item.label}</div>
                      {item.hint ? (
                        <div style={{ fontSize: 11, color: '#8c8c8c', lineHeight: 1.5 }}>
                          {item.hint}
                        </div>
                      ) : null}
                    </td>
                    <td
                      style={{
                        ...cell,
                        textAlign: 'right',
                        whiteSpace: 'nowrap',
                        fontWeight: 500,
                      }}
                    >
                      {item.value.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
              {group.subtotal !== undefined ? (
                <tr>
                  <td style={{ ...cell, fontWeight: 600, background: '#fffdf5' }}>
                    {group.subtotalLabel || '小计'}
                  </td>
                  <td
                    style={{
                      ...cell,
                      textAlign: 'right',
                      whiteSpace: 'nowrap',
                      fontWeight: 600,
                      background: '#fffdf5',
                    }}
                  >
                    {group.subtotal.toFixed(2)}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
};
