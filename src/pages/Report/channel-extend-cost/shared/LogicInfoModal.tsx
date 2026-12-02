import React from 'react';
import { Button, Modal } from 'antd';
import { CloseOutlined, InfoCircleOutlined } from '@ant-design/icons';
import StatModalTheme from './StatModalTheme';

export interface ModalTitleWithLogicProps {
  /** 弹窗原标题（如「店铺 月份 费用统计」） */
  title: React.ReactNode;
  /** 点击「计算逻辑说明」 */
  onOpenLogic: () => void;
  /** 说明是否已展开（用于切换按钮文案 / 图标；不传则保持旧行为） */
  logicOpen?: boolean;
}

/**
 * 费用统计弹窗标题：右侧放「计算逻辑说明」按钮，位置在弹窗关闭按钮左侧。
 * 通过 paddingRight 给右上角的关闭按钮留出空间，避免遮挡。
 */
export const ModalTitleWithLogic: React.FC<ModalTitleWithLogicProps> = ({
  title,
  onOpenLogic,
  logicOpen,
}) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      paddingRight: 32,
    }}
  >
    <StatModalTheme />
    <span
      style={{
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {title}
    </span>
    <Button
      size="small"
      type={logicOpen ? 'primary' : 'default'}
      ghost={logicOpen}
      icon={
        logicOpen ? (
          <CloseOutlined style={{ fontSize: 12 }} />
        ) : (
          <InfoCircleOutlined style={{ fontSize: 12 }} />
        )
      }
      style={{ fontSize: 12, height: 24, padding: '0 8px' }}
      onClick={onOpenLogic}
    >
      {logicOpen ? '收起说明' : '计算逻辑说明'}
    </Button>
  </div>
);

/** 说明内容排版（弹窗版与右侧并排面板共用，避免两套样式漂移） */
const LOGIC_INFO_CSS = `
  .logic-info-content {
    font-size: 13px;
    line-height: 1.9;
    color: #333;
  }
  .logic-info-content > div {
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0 !important;
    font-size: 13px !important;
    line-height: 1.9 !important;
  }
  .logic-info-content ul {
    margin: 6px 0 !important;
    padding-left: 20px !important;
  }
  .logic-info-content li {
    margin-bottom: 8px !important;
  }
  .logic-info-content li > ul {
    margin: 4px 0 !important;
  }
  .logic-info-content > div > ul > li {
    padding-bottom: 10px;
    border-bottom: 1px dashed #f0f0f0;
  }
  .logic-info-content > div > ul > li:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
  .logic-info-content strong {
    color: #1f1f1f;
    font-weight: 600;
  }
  .logic-info-content code {
    background: #f5f5f5;
    border: 1px solid #eee;
    border-radius: 3px;
    padding: 1px 5px;
    color: #c41d7f;
    font-size: 12px;
  }
  .logic-info-content .ant-table {
    font-size: 12px;
    margin-top: 6px;
    margin-bottom: 6px;
  }
  .logic-info-content .ant-table-thead > tr > th {
    background: #fafafa;
  }
`;

export interface LogicInfoModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  width?: number;
  children: React.ReactNode;
}

/**
 * 「计算逻辑说明」弹窗（嵌套在费用统计弹窗内）。
 *
 * 各渠道说明内容仍是各自维护，这里只统一排版：
 * - 去掉原来内嵌 Collapse 的灰色底/紧凑字号，改为白底、13px、1.9 行高
 * - 一级条目之间加虚线分隔，嵌套列表缩进统一
 * - code / strong / 表格做轻量样式，长时间阅读不那么累
 * （原内容里写死的 background/padding/fontSize/lineHeight 用 !important 覆盖）
 */
export const LogicInfoModal: React.FC<LogicInfoModalProps> = ({
  open,
  onClose,
  title = '计算逻辑说明',
  width = 1100,
  children,
}) => (
  <Modal
    title={title}
    open={open}
    onCancel={onClose}
    footer={null}
    width={width}
    destroyOnClose
    styles={{ body: { padding: '16px 20px', maxHeight: '72vh', overflow: 'auto' } }}
  >
    <style>{LOGIC_INFO_CSS}</style>
    <div className="logic-info-content">{children}</div>
  </Modal>
);

export interface LogicInfoPanelProps {
  open: boolean;
  /**
   * 收起回调。并排面板本身不再渲染收起按钮（收起统一走弹窗标题栏），
   * 保留该参数仅为兼容既有调用方。
   */
  onClose?: () => void;
  title?: string;
  /** 说明顶部固定展示的「当前页面数」（不随说明滚动） */
  summary?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * 「计算逻辑说明」右侧并排面板。
 *
 * 与 LogicInfoModal 的区别：不弹遮罩、不覆盖数据，直接作为费用统计弹窗
 * body 的 flex 子节点，左边看数据、右边看说明，两边各自滚动。
 * 用法：主内容与 <LogicInfoPanel> 放进同一个 display:flex 容器。
 */
export const LogicInfoPanel: React.FC<LogicInfoPanelProps> = ({
  open,
  title = '计算逻辑说明',
  summary,
  children,
}) => {
  if (!open) return null;
  return (
    <div
      style={{
        flex: '0 0 clamp(360px, 32vw, 560px)',
        minWidth: 360,
        maxWidth: 560,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        borderLeft: '1px solid #f0f0f0',
        paddingLeft: 16,
      }}
    >
      <style>{LOGIC_INFO_CSS}</style>
      {/* 标题固定不滚动；标题以下的「逐项拆解 + 说明正文」共用一个滚动条，
          避免拆解表一长就把说明正文挤出可视区 */}
      <div
        style={{
          flex: '0 0 auto',
          paddingBottom: 8,
          borderBottom: '1px solid #f0f0f0',
          marginBottom: 8,
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        {title}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', paddingRight: 8 }}>
        {summary ? <div>{summary}</div> : null}
        <div className="logic-info-content">
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
};

export interface LogicInfoSplitLayoutProps {
  /** 说明是否展开 */
  logicOpen: boolean;
  /** 收起说明 */
  onClose: () => void;
  /** 说明内容（通常是一个 <ul>） */
  note: React.ReactNode;
  /** 说明顶部固定展示的「当前页面数」（不随说明滚动） */
  summary?: React.ReactNode;
  /** 主内容（余额对账 / 明细表等） */
  children: React.ReactNode;
}

/**
 * 费用统计弹窗的「左数据 + 右说明」布局。
 *
 * - 说明展开时：整体固定高度，左右两栏各自滚动，互不遮挡；
 * - 说明收起时：主内容保持原来的自适应高度。
 *
 * 用法：包住弹窗 body 的全部内容，note 传说明文案。
 */
export const LogicInfoSplitLayout: React.FC<LogicInfoSplitLayoutProps> = ({
  logicOpen,
  onClose,
  note,
  summary,
  children,
}) => {
  const rootRef = React.useRef<HTMLDivElement>(null);

  /**
   * 展开说明时锁死 Modal body 的滚动：
   * body 自身还有 max-height: 74vh + overflow-y: auto，若内层高度与它相差 1px
   * （sub-pixel 取整）就会再冒出一个外层滚动条。这里直接操作 DOM，兼容性比 CSS :has() 稳。
   */
  React.useEffect(() => {
    const body = rootRef.current?.closest('.ant-modal-body') as HTMLElement | null;
    if (!body) return undefined;
    if (!logicOpen) return undefined;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prevOverflow;
    };
  }, [logicOpen]);

  return (
    <div
      ref={rootRef}
      className={logicOpen ? 'stat-logic-open-root' : undefined}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        gap: 16,
        // 与 Modal body 的 74vh（上下 padding 共 24px）对齐，并留 4px 安全余量：
        // 避免取整误差导致 body 又出现外层滚动条；左右两栏各自内部滚动
        ...(logicOpen ? { height: 'calc(74vh - 28px)', minHeight: 360 } : null),
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          overflow: logicOpen ? 'auto' : 'visible',
          paddingRight: logicOpen ? 4 : 0,
        }}
      >
        {children}
      </div>
      <LogicInfoPanel open={logicOpen} onClose={onClose} summary={summary}>
        {note}
      </LogicInfoPanel>
    </div>
  );
};

/** 金额展示：数字保留 2 位，缺失显示 - */
const formatLogicValue = (value: number | null | undefined) =>
  typeof value === 'number' ? value.toFixed(2) : '-';

export interface LogicBalanceSourceRow {
  /** 余额对账表的列名，如「本期收款」 */
  label: string;
  /** 本月实际值；null / undefined 显示 - */
  value: number | null | undefined;
  /** 取值位置：这一列的数是从左边哪里来的（一句话指路） */
  source: React.ReactNode;
  /** 校验列：|值| < 0.001 绿色 0.00，否则红色实际值 */
  check?: boolean;
  /** 是否加粗（计算余额 / 校验建议加粗） */
  bold?: boolean;
}

export interface LogicBalanceSourceProps {
  /** 余额对账的逐列出处 */
  rows: LogicBalanceSourceRow[];
  /** 复合项展开（如本期费用由哪几块组成），无则不展示 */
  detail?: React.ReactNode;
  title?: string;
}

/**
 * 「余额对账每一个数的出处」表：
 * 一行 = 余额对账的一列，值 = 本月实时数，「取值位置」指到左边具体区块/列。
 *
 * 面向客户：打开说明就能看清每个数字从哪张表、哪一列来，不用自己反推。
 */
export const LogicBalanceSource: React.FC<LogicBalanceSourceProps> = ({
  rows,
  detail,
  title = '余额对账每个数是怎么来的',
}) => {
  const cell: React.CSSProperties = { border: '1px solid #e8e8e8', padding: '3px 8px' };
  return (
    <div style={{ margin: '2px 0 8px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{title}</div>
      <table
        style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12, background: '#fff' }}
      >
        <thead>
          <tr>
            {['余额对账列', '本月值', '取值位置（左侧哪张表）'].map((col, index) => (
              <th
                key={col}
                style={{
                  ...cell,
                  background: '#fafafa',
                  textAlign: index === 1 ? 'right' : 'left',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const balanced =
              row.check && typeof row.value === 'number' && Math.abs(row.value) < 0.001;
            const display = row.check && balanced ? '0.00' : formatLogicValue(row.value);
            return (
              <tr key={row.label}>
                <td style={{ ...cell, fontWeight: row.bold || row.check ? 600 : 400 }}>
                  {row.label}
                </td>
                <td
                  style={{
                    ...cell,
                    textAlign: 'right',
                    whiteSpace: 'nowrap',
                    fontWeight: row.bold || row.check ? 600 : 400,
                    color: row.check ? (balanced ? 'green' : 'red') : undefined,
                  }}
                >
                  {display}
                </td>
                <td style={{ ...cell, color: '#595959', lineHeight: 1.6 }}>{row.source}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {detail ? <div style={{ marginTop: 6 }}>{detail}</div> : null}
    </div>
  );
};

export interface LogicMappingTableProps {
  /** 折叠标题，默认「完整映射表」 */
  title?: string;
  /** 表头 */
  columns: string[];
  /** 映射数据行（每行与 columns 一一对应） */
  rows: string[][];
}

/**
 * 「完整映射表」折叠块：默认收起，需要核对归类时再展开。
 * 用于把原来占满整屏的映射清单收纳起来，既保留可查性，又不干扰主说明。
 */
export const LogicMappingTable: React.FC<LogicMappingTableProps> = ({
  title = '完整映射表',
  columns,
  rows,
}) => (
  <details
    style={{
      marginTop: 6,
      border: '1px dashed #d9d9d9',
      borderRadius: 4,
      padding: '4px 8px',
      background: '#fafafa',
    }}
  >
    <summary style={{ cursor: 'pointer', fontSize: 12, color: '#1677ff' }}>
      {title}（共 {rows.length} 条，点击展开）
    </summary>
    <div style={{ maxHeight: 280, overflow: 'auto', marginTop: 6 }}>
      <table
        style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12, background: '#fff' }}
      >
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col}
                style={{
                  border: '1px solid #e8e8e8',
                  padding: '2px 8px',
                  background: '#fafafa',
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                }}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  style={{
                    border: '1px solid #e8e8e8',
                    padding: '2px 8px',
                    color: '#595959',
                    wordBreak: 'break-all',
                  }}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);

export interface LogicBreakdownItem {
  /** 明细项名称（页面上的行 / 列名） */
  label: string;
  /** 该项金额；null / undefined 显示 - */
  value: number | null | undefined;
  /** 备注（可选，如「页面：支出金额（出账）」「收入类，支出列为 0」） */
  hint?: React.ReactNode;
}

export interface LogicBreakdownGroup {
  /** 分组标题，如「本期收款：合计行订单净收入」 */
  title: string;
  /** 分组内的逐项明细 */
  items: LogicBreakdownItem[];
  /** 分组小计（逐项相加的结果） */
  subtotal?: number | null;
  /** 小计行的说明文字，如「= 本期费用」 */
  subtotalLabel?: string;
  /**
   * 算式说明：把「这个合计怎么来的」写成一行，如
   * 「-9,438.83 + (-766.25) = -10,205.08」。autoFormula=true 时由 items 自动拼。
   */
  formula?: React.ReactNode;
}

export interface LogicBreakdownProps {
  groups: LogicBreakdownGroup[];
  /** 计算余额 / 期末余额 / 校验等收尾行 */
  result: LogicCurrentValueRow[];
  title?: string;
  /** 是否在小计后自动拼一行「逐项相加 = 小计」算式（默认开启） */
  autoFormula?: boolean;
  /** 收尾处「计算余额」的算式说明（可选，如「上月 + 收款 + 费用 + 提现 = 计算余额」） */
  totalFormula?: React.ReactNode;
}

/** 带正负号的金额展示：正数显示 +x.xx，负数显示 -x.xx */
export const formatSignedValue = (value: number) =>
  `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}`;

/**
 * 说明顶部的「逐项拆解」表：把本店本月的每一个构成项（收款各分类、费用各列、
 * 各纯收支行、提现等）逐条列出并给出小计，最后一行给校验结论。
 *
 * 与 LogicCurrentValues 的区别：那个只给合计，这个给「怎么加出来的」，
 * 财务照着页面逐行核对即可复现。
 */
export const LogicBreakdown: React.FC<LogicBreakdownProps> = ({
  groups,
  result,
  title = '本店本月逐项拆解',
  autoFormula = true,
  totalFormula,
}) => {
  const cell: React.CSSProperties = { border: '1px solid #e8e8e8', padding: '2px 8px' };
  return (
    <div style={{ margin: '2px 0 8px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{title}</div>
      <table
        style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12, background: '#fff' }}
      >
        <tbody>
          {groups.map((group) => (
            <React.Fragment key={group.title}>
              <tr>
                <td
                  colSpan={2}
                  style={{
                    ...cell,
                    background: '#fafafa',
                    fontWeight: 600,
                    color: '#1f1f1f',
                  }}
                >
                  {group.title}
                </td>
              </tr>
              {group.items.length === 0 ? (
                <tr>
                  <td colSpan={2} style={{ ...cell, color: '#8c8c8c' }}>
                    本月无该项
                  </td>
                </tr>
              ) : null}
              {group.items.map((item, index) => (
                <tr key={`${group.title}-${item.label}-${index}`}>
                  <td style={{ ...cell, color: '#595959', wordBreak: 'break-all' }}>
                    <div>{item.label}</div>
                    {item.hint ? (
                      <div style={{ fontSize: 11, color: '#8c8c8c', lineHeight: 1.5 }}>
                        {item.hint}
                      </div>
                    ) : null}
                  </td>
                  <td style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {formatLogicValue(item.value)}
                  </td>
                </tr>
              ))}
              {group.subtotal !== undefined ? (
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>{group.subtotalLabel || '小计'}</td>
                  <td
                    style={{
                      ...cell,
                      textAlign: 'right',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {formatLogicValue(group.subtotal)}
                  </td>
                </tr>
              ) : null}
              {(() => {
                // 算式行：把「怎么加出来的」写清楚，避免只看到合计没法复现
                let formula = group.formula;
                if (!formula && autoFormula && group.subtotal !== undefined) {
                  const nums = group.items
                    .map((it) => it.value)
                    .filter((v): v is number => typeof v === 'number');
                  if (nums.length > 1) {
                    formula = `${nums.map(formatSignedValue).join(' ')} = ${formatLogicValue(
                      group.subtotal,
                    )}`;
                  }
                }
                if (!formula) return null;
                return (
                  <tr>
                    <td
                      colSpan={2}
                      style={{
                        ...cell,
                        background: '#fafafa',
                        color: '#1f1f1f',
                        fontSize: 11.5,
                        lineHeight: 1.6,
                      }}
                    >
                      <strong>算式：</strong>
                      {formula}
                    </td>
                  </tr>
                );
              })()}
            </React.Fragment>
          ))}
          {result.map((row) => {
            const balanced =
              row.check && typeof row.value === 'number' && Math.abs(row.value) < 0.001;
            const display = row.check && balanced ? '0.00' : formatLogicValue(row.value);
            return (
              <tr key={row.label}>
                <td
                  style={{
                    ...cell,
                    color: '#595959',
                    fontWeight: row.bold || row.check ? 600 : 400,
                  }}
                >
                  {row.label}
                </td>
                <td
                  style={{
                    ...cell,
                    textAlign: 'right',
                    fontWeight: row.bold || row.check ? 600 : 400,
                    color: row.check ? (balanced ? 'green' : 'red') : undefined,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {display}
                </td>
              </tr>
            );
          })}
          {totalFormula ? (
            <tr>
              <td
                colSpan={2}
                style={{
                  ...cell,
                  background: '#fafafa',
                  color: '#1f1f1f',
                  fontSize: 11.5,
                  lineHeight: 1.6,
                }}
              >
                <strong>算式：</strong>
                {totalFormula}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
};

export interface LogicCurrentValueRow {
  /** 页面字段名，如 上月余额 / 本期收款 */
  label: string;
  /** 当前店铺、当前月份的实际值；null / undefined 显示 - */
  value: number | null | undefined;
  /** 校验值：|值| < 0.001 显示绿色 0.00，否则红色实际值 */
  check?: boolean;
  /** 是否加粗（计算余额 / 校验建议加粗） */
  bold?: boolean;
}

/**
 * 「当前页面数」小表：把当前店铺 / 当前月份的实际汇总值直接渲染进说明，
 * 财务不用来回对照弹窗表格，打开说明就能看到本月这组数。
 */
export const LogicCurrentValues: React.FC<{
  rows: LogicCurrentValueRow[];
  title?: string;
}> = ({ rows, title = '当前页面数（本店本月）' }) => (
  <div style={{ margin: '2px 0 8px' }}>
    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{title}</div>
    <table
      style={{
        borderCollapse: 'collapse',
        width: '100%',
        fontSize: 12,
        background: '#fff',
      }}
    >
      <tbody>
        {rows.map((row) => {
          const balanced =
            row.check && typeof row.value === 'number' && Math.abs(row.value) < 0.001;
          const display = row.check && balanced ? '0.00' : formatLogicValue(row.value);
          const color = row.check ? (balanced ? 'green' : 'red') : undefined;
          return (
            <tr key={row.label}>
              <td
                style={{
                  border: '1px solid #e8e8e8',
                  padding: '2px 8px',
                  color: '#595959',
                }}
              >
                {row.label}
              </td>
              <td
                style={{
                  border: '1px solid #e8e8e8',
                  padding: '2px 8px',
                  textAlign: 'right',
                  fontWeight: row.bold || row.check ? 600 : 400,
                  color,
                }}
              >
                {display}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
