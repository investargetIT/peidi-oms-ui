/**
 * @see https://umijs.org/docs/max/access#access
 * */
export default function access(
  initialState: { currentUser?: any; ddUserInfo?: any; parentByUser?: any } | undefined,
) {
  const { currentUser, ddUserInfo, parentByUser } = initialState ?? {};
  // console.log('#################', initialState);
  // 钉钉用户ID可能落在不同字段（不同登录方式返回不一致），统一收集后按字符串比较
  const userIds = [
    currentUser?.id,
    currentUser?.userId,
    currentUser?.userid,
    currentUser?.dingId,
    currentUser?.dingUserId,
    ddUserInfo?.userid,
  ]
    .filter((id) => id !== undefined && id !== null && id !== '')
    .map((id) => String(id));
  const isUser = (...ids: string[]) => ids.some((id) => userIds.includes(id));
  // 尝试从parentByUser中获取部门ID列表
  const parentDeptIds = parentByUser?.parent_list?.[0]?.parent_dept_id_list || [];
  // console.log('parentDeptIds', parentDeptIds);

  // 财务部(981619927) / 信息部(939900386)
  const isFinanceDept = parentDeptIds.includes(939900386) || parentDeptIds.includes(981619927);
  // 财务/信息部指定人员（parentByUser 缺失或部门数据不全时兜底）
  const isFinanceStaff =
    isUser('1848656573381541890') || // 方云
    isUser('1926449443739598860') || // 徐滨梅
    isUser('1926449443739598859') || // 庄严
    isUser('1874004550054621185') || // 孙舒欣
    isUser('1926449443739601515') || // 黄文豪
    isUser('1874730426438299649') || // 付阳
    isUser('1926449443739601651') || // 毛若羽
    isUser('1926449443739601710') || // 黄贞媚
    isUser('1874000106999033858'); // 翁文妍

  // 完整财务权限
  const canFinance = isFinanceDept || isFinanceStaff;

  return {
    canAdmin: currentUser && currentUser.access === 'admin',
    // 934791329在ddDeptIds就没权限，部门ID列表为空也没权限，开发环境下需要权限
    canInvoiceAudit: true, // 开放所有权限，在组件内部按钮做判断
    // 开票申请页：登录用户都能进入，页面内部再按「白名单 / 近 12 个月有单据」判断是否展示内容
    canInvoiceApply: !!currentUser,
    // 电子发票 - 发票管理（上传 / 删除 / 指定业务员）：财务部 + 信息部
    canInvoicePdfManage: isFinanceDept || isFinanceStaff,
    // canInvoiceAudit:
    //   process.env.NODE_ENV === 'development' ||
    //   (ddDeptIds.length > 0 && ddDeptIds[0] !== 934791329), // 销售综合部
    /** 前台用户只能查看 财务销售订单及发票 finance */
    // 暂时命名为通用权限，前台用户不是通用权限 后续有需要就每个组件都添加一种access
    // 前台部门id为854425488 信息部为939900386 财务部为981619927
    canGeneralPermissions:
      parentDeptIds.includes(939900386) ||
      parentDeptIds.includes(981619927) ||
      // 方云
      isUser('1848656573381541890') ||
      // 徐滨梅
      isUser('1926449443739598860') ||
      // 庄严
      isUser('1926449443739598859') ||
      // 翁文妍
      isUser('1874000106999033858'),
    canOutboundPrint: parentDeptIds.includes(939900386) || isUser('1888122836086206465'), // 孟丽丹
    canFinance,
  };
}
