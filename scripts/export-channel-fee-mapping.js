/* eslint-disable */
/**
 * 导出「渠道推广费用」各 Tab 的费用分类映射为一份 Excel。
 * 采用「管报费用」的扁平格式：一 Tab 一 sheet，列 = 一级 / 二级 / 原始项（系统返回）…
 * 表头/边框样式对齐《管报费用.xlsx》。
 *
 * 运行：node scripts/export-channel-fee-mapping.js
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ExcelJS = require('exceljs');

require.extensions['.ts'] = function (mod, filename) {
  const src = fs.readFileSync(filename, 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
      esModuleInterop: true,
      isolatedModules: true,
    },
    fileName: filename,
  });
  mod._compile(out.outputText, filename);
};

const BASE = path.join(__dirname, '..', 'src', 'pages', 'Report', 'channel-extend-cost');
const req = (p) => require(path.join(BASE, p));

const bc = req('common/businessCodes.ts');
const wx = req('common/wxWmCategoryConfig.ts');
const dy = req('dy/dyFeeMapping.ts');
const jd = req('jd/jdCategoryConfig.ts');
const tmall = req('tmall/batchStatBuilder.ts');
const zfb = req('zfb/batchStatBuilder.ts');
const ks = req('kuaishou/batchStatBuilder.ts');
const xhs = req('xhs/batchStatBuilder.ts');

const wb = new ExcelJS.Workbook();
wb.creator = 'peidi-oms-ui';
wb.created = new Date();

// —— 与《管报费用.xlsx》一致的样式 ——
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
const HEADER_FONT = { bold: true, size: 11, name: '宋体', color: { argb: 'FF000000' } };
const DATA_FONT = { size: 11, name: '宋体', color: { argb: 'FF000000' } };
const THIN = { style: 'thin', color: { argb: 'FFBFBFBF' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

/** 扁平表：row1=表头，data 从 row2 起；无合并/冻结，风格同《管报费用》 */
function addFlatSheet(name, headers, rows, widths) {
  const ws = wb.addWorksheet(name);
  const hr = ws.getRow(1);
  headers.forEach((h, i) => {
    const c = hr.getCell(i + 1);
    c.value = h;
    c.font = HEADER_FONT;
    c.fill = HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'left' };
    c.border = BORDER;
  });
  hr.height = 20;
  rows.forEach((row, ri) => {
    const r = ws.getRow(2 + ri);
    row.forEach((v, ci) => {
      const c = r.getCell(ci + 1);
      c.value = v === undefined || v === null ? '' : v;
      c.font = DATA_FONT;
      c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
      c.border = BORDER;
    });
  });
  (widths || []).forEach((w, i) => { if (w) ws.getColumn(i + 1).width = w; });
  return ws;
}

// ---------- 拼多多：通用业务编码映射 ----------
const summaryCodeGroup = {};
bc.summaryGroups.forEach((g) => g.codes.forEach((c) => (summaryCodeGroup[c] = g.name)));
const orderedCodes = [];
bc.summaryGroups.forEach((g) => g.codes.forEach((c) => { if (!orderedCodes.includes(c)) orderedCodes.push(c); }));
bc.feeCategories.forEach((fc) => fc.codes.forEach((c) => { if (!orderedCodes.includes(c)) orderedCodes.push(c); }));
const pddRows = orderedCodes.map((code) => {
  const cat = bc.getFeeCategory(code);
  return [bc.getFeeMajorCategory(cat), cat, code, summaryCodeGroup[code] || ''];
});

// ---------- 抖音：业务描述 + 明细列名 ----------
const dyRows = [];
dy.DY_BIZ_DESC_MAPPING_ROWS.forEach((r) => dyRows.push(['业务描述', r.category, r.mgmtName, r.bizDesc]));
['订单净收入', '平台服务费', '佣金', '服务商佣金', '招商服务费', '站外推广费'].forEach((name) => {
  const meta = dy.dyColumnMetaOf(name);
  dyRows.push(['明细列名', meta.feeType, meta.mgmtName, name]);
});

// ---------- 京东 ----------
const jdRows = jd.SORTED_JD1_CATEGORY_MAPPING.map((m) => {
  const notes = [];
  if (m.desc === '运营服务费' && jd.JD_OPERATION_FEE_FROM_JD2_SHOP_IDS.length) {
    notes.push('特定店铺(shopId=' + jd.JD_OPERATION_FEE_FROM_JD2_SHOP_IDS.join('/') + ')改取京东钱包支出分类统计');
  }
  if (jd.FORCED_SHOW_DESCS.includes(m.desc)) notes.push('强制显示（无列时金额显示 -）');
  return [
    m.major,
    m.category,
    m.desc,
    m.source === 'jd2' ? '京东钱包支出分类统计' : '京东账单收支计算列表（总计行）',
    (m.sumDescs || []).join(' + '),
    notes.join('；'),
  ];
});

// ---------- 天猫聚合：分类→费用分类 + 备注→分类 ----------
const tmallRows = [];
tmall.TMALL_FEE_TYPE_GROUPS.forEach((g) =>
  g.categories.forEach((cat) => tmallRows.push(['分类→费用分类', g.feeType, cat, cat])),
);
Object.entries(tmall.TMALL_REMARK_CATEGORY_MAP).forEach(([remark, cat]) =>
  tmallRows.push(['备注→分类', tmall.TMALL_FEE_TYPE_MAP[cat] || '', cat, remark]),
);

// ---------- 支付宝：分类→费用分类 ----------
const zfbRows = [];
zfb.ZFB_FEE_TYPE_GROUPS.forEach((g) => g.categories.forEach((cat) => zfbRows.push([g.feeType, cat])));

// ---------- 微信 / 微盟：业务类型→分类/费用分类 ----------
const wxRows = wx.WX_WM_MAPPING_ROWS.map((r) => [r.expenseCategory, r.category, r.businessType]);

// ---------- 快手：分类→管报名称 ----------
const ksRows = ks.KUAISHOU_ROW_DEFS.map((d) => [
  d.category,
  d.displayName,
  d.sourceName,
  d.net ? '净收入 = 合计收入 - 订单退款' : '',
]);

// ---------- 小红书：固定规则 ----------
const xhsRows = [
  ['其他', '计佣基数', '固定规则：name === 计佣基数 → 其他'],
  ['其他', '提现', '固定规则：name === 提现 → 其他'],
  ['平台费用', '（其余所有项）', '除上述两项外一律归「平台费用」'],
];

// ================= 组表：每个 Tab 一个 sheet，扁平格式 =================
addFlatSheet('天猫支付宝', ['一级', '二级'], zfbRows, [18, 34]);
addFlatSheet('拼多多', ['一级', '二级', '业务编码', '汇总分组'], pddRows, [16, 18, 14, 18]);
addFlatSheet('抖音', ['映射维度', '一级', '二级', '原始项（系统返回）'], dyRows, [12, 14, 20, 30]);
addFlatSheet('天猫聚合', ['映射维度', '一级', '二级', '原始项（系统返回）'], tmallRows, [16, 14, 36, 30]);
addFlatSheet('小红书', ['一级', '二级', '规则说明'], xhsRows, [14, 18, 44]);
addFlatSheet('京东', ['一级', '二级', '原始项（业务描述）', '金额取数来源', '合计业务描述', '备注'], jdRows, [14, 16, 34, 30, 22, 40]);
addFlatSheet('快手', ['一级', '二级', '原始项（后端 name）', '计算说明'], ksRows, [14, 18, 20, 24]);
addFlatSheet('微信', ['一级', '二级', '原始项（业务类型）'], wxRows, [14, 16, 22]);
addFlatSheet('微盟', ['一级', '二级', '原始项（业务类型）'], wxRows, [14, 16, 22]);

const out = path.join(__dirname, '..', '渠道推广费用_费用分类映射.xlsx');
wb.xlsx.writeFile(out).then(() => {
  console.log('已生成:', out);
  console.log('Sheet:', wb.worksheets.map((w) => w.name).join(' | '));
});
