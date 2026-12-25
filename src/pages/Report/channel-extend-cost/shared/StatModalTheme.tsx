import React from 'react';

/**
 * 费用统计弹窗统一视觉主题（配合 Modal 的 rootClassName="stat-stat-modal"）。
 *
 * 目标：表格多的时候区域分明、阅读不累。
 * - 弹窗内容区浅灰底，每张表格独立成白色卡片
 * - 表头统一浅灰底 + 半粗，行高/内边距稍微放松
 * - 区块标题统一加蓝色竖条
 */
const StatModalTheme: React.FC = () => (
  <style>{`
    .stat-stat-modal .ant-modal-content {
      border-radius: 12px;
      overflow: hidden;
    }
    /* 展开说明时弹窗会加宽，限制不超过视口，避免最外层出现横向滚动条 */
    .stat-stat-modal .ant-modal {
      max-width: calc(100vw - 32px);
    }
    .stat-stat-modal .ant-modal-wrap {
      overflow-x: hidden;
    }
    .stat-stat-modal .ant-modal-header {
      margin-bottom: 0;
      padding-bottom: 12px;
      border-bottom: 1px solid #f0f0f0;
    }
    .stat-stat-modal .ant-modal-body {
      background: #f5f7fa !important;
      max-height: 74vh;
      overflow-y: auto;
    }
    /* 展开「计算逻辑说明」时：左右两栏各自滚动，
       外层 body 不再出现第二个滚动条（否则一次滚轮会同时带动两层） */
    .stat-stat-modal .ant-modal-body:has(.stat-logic-open-root) {
      overflow: hidden !important;
    }
    .stat-stat-modal .ant-modal-body::-webkit-scrollbar {
      width: 8px;
    }
    .stat-stat-modal .ant-modal-body::-webkit-scrollbar-thumb {
      background: #d9d9d9;
      border-radius: 4px;
    }
    .stat-stat-modal .ant-modal-body::-webkit-scrollbar-track {
      background: transparent;
    }

    /* 每张表格一张白色卡片 */
    .stat-stat-modal .ant-table-wrapper {
      background: #fff;
      border: 1px solid #f0f0f0;
      border-radius: 8px;
      padding: 8px;
      margin-bottom: 16px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
    }
    .stat-stat-modal .ant-table-wrapper:last-child {
      margin-bottom: 0;
    }

    /* 表格排版放松一点 */
    .stat-stat-modal .ant-table {
      font-size: 12px;
    }
    .stat-stat-modal .ant-table-thead > tr > th {
      background: #fafafa !important;
      color: #1f1f1f;
      font-weight: 600;
    }
    .stat-stat-modal .ant-table-tbody > tr > td {
      padding: 6px 8px !important;
    }
    .stat-stat-modal .ant-table-tbody > tr:hover > td {
      background: #f5faff !important;
    }
    .stat-stat-modal .ant-table-summary > tr > td {
      background: #fafafa !important;
      font-weight: 600;
    }

    /* 汇总金额（本期收款 / 本期费用）可点击：点击后展示取数明细并高亮来源金额 */
    .stat-stat-modal .stat-contribution-trigger {
      cursor: pointer;
      border-bottom: 1px dashed #bfbfbf;
    }
    .stat-stat-modal .stat-contribution-trigger.is-active {
      background: #ffadd2;
      border: 1px solid #eb2f96;
      border-radius: 3px;
      padding: 1px 4px;
    }
    /* 参与汇总的金额单元格：粉底高亮（覆盖行 hover / 合并行原有底色） */
    .stat-stat-modal .ant-table-tbody > tr > td.stat-contribution-cell,
    .stat-stat-modal .ant-table-tbody > tr:hover > td.stat-contribution-cell,
    .stat-stat-modal .ant-table-summary > tr > td.stat-contribution-cell,
    .stat-stat-modal .ant-table-summary > tr:hover > td.stat-contribution-cell {
      background: #ffadd2 !important;
    }
    /* 编辑本期费用时：金额格可点击，但滑过不高亮，只有点击才选中/取消 */
    .stat-stat-modal .ant-table-tbody > tr > td.stat-formula-edit-cell {
      cursor: pointer;
      user-select: none;
    }
    .stat-stat-modal .ant-table-tbody > tr:hover > td.stat-formula-edit-cell:not(.stat-contribution-cell) {
      background: transparent !important;
    }

    /* 区块标题：蓝色竖条 + 统一间距 */
    .stat-section-title {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 600;
      color: #1f1f1f;
    }
    .stat-section-title::before {
      content: '';
      display: inline-block;
      width: 3px;
      height: 14px;
      border-radius: 2px;
      background: #1677ff;
    }
  `}</style>
);

export default StatModalTheme;
