import React, { useEffect, useState } from 'react';
import InvoiceAuditCard from './InvoiceAuditCard';
import { DatePicker, Input, message, Pagination, Select, Spin } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import type { InvoiceAuditItem } from './PendingReview';
import { InvoiceApi, type PageParams } from '@/services/invoiceApi';
import { useDebounceSearch } from '@/hooks/useDebounce';
import dayjs from 'dayjs';

const HistoricalRecords: React.FC<{ onlyOwnSalesman?: string }> = ({ onlyOwnSalesman }) => {
  // 数据请求中
  const [loading, setLoading] = useState(false);
  // 数据列表
  const [dataSource, setDataSource] = useState<InvoiceAuditItem[]>([]);

  //#region 时间选择逻辑
  // 默认当月
  const [dateRange, setDateRange] = useState<any>([
    dayjs().startOf('month'),
    dayjs().endOf('month'),
  ]);
  // 处理时间选择变化
  const handleDateRangeChange = (value: any) => {
    // console.log('dateRange', value);
    setDateRange(value);
  };
  // 生成时间范围查询值
  // 后端 appTime 是 datetime，若只传 YYYY-MM-DD，结束日会被当作当天 00:00:00
  // 导致"11-19 ~ 11-19"查不到 19 号当天数据，这里补全时分秒
  const getDateRangeSearchValue = () => {
    const start = dayjs(dateRange?.[0]).startOf('day').format('YYYY-MM-DD HH:mm:ss');
    // 结束取当天最后一毫秒，避免漏掉 23:59:59 之后的数据
    const end = dayjs(dateRange?.[1]).endOf('day').format('YYYY-MM-DD HH:mm:ss.SSS');
    return `${start},${end}`;
  };
  //#endregion

  //#region 筛选逻辑
  // Input搜索使用通用防抖钩子
  const [searchAppNoText, showSearchAppNoText, handleSearchAppNoText] = useDebounceSearch('');
  const [searchDocumentNumberText, showSearchDocumentNumberText, handleSearchDocumentNumberText] =
    useDebounceSearch('');
  const [searchCustomerCodeText, showSearchCustomerCodeText, handleSearchCustomerCodeText] =
    useDebounceSearch('');
  const [searchAppUserText, showSearchAppUserText, handleSearchAppUserText] = useDebounceSearch('');
  const [searchOrganizationText, showSearchOrganizationText, handleSearchOrganizationText] =
    useDebounceSearch('');

  // 处理筛选参数方法
  const getSearchStr = () => {
    const searchParams = [
      {
        searchName: 'appTime',
        searchType: 'betweenStr',
        searchValue: getDateRangeSearchValue(),
      },
    ];
    searchParams.push({
      searchName: 'status',
      searchType: 'equals',
      searchValue: '3',
    });
    // 非白名单用户只看自己的：按业务员过滤
    if (onlyOwnSalesman) {
      searchParams.push({
        searchName: 'salesman',
        searchType: 'equals',
        searchValue: `"${onlyOwnSalesman}"`,
      });
    }
    if (searchAppNoText) {
      searchParams.push({
        searchName: 'appNo',
        searchType: 'like',
        searchValue: searchAppNoText,
      });
    }
    if (searchDocumentNumberText) {
      searchParams.push({
        searchName: 'documentNumber',
        searchType: 'like',
        searchValue: searchDocumentNumberText,
      });
    }
    if (searchCustomerCodeText) {
      searchParams.push({
        searchName: 'customerCode',
        searchType: 'like',
        searchValue: searchCustomerCodeText,
      });
    }
    if (searchAppUserText) {
      searchParams.push({
        searchName: 'appUser',
        searchType: 'like',
        searchValue: searchAppUserText,
      });
    }
    if (searchOrganizationText) {
      searchParams.push({
        searchName: 'organizationName',
        searchType: 'like',
        searchValue: searchOrganizationText,
      });
    }

    return JSON.stringify(searchParams);
  };
  //#endregion

  //#region 分页逻辑
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 2,
  });
  const [total, setTotal] = useState(0);

  const handlePaginationChange = (page: number, pageSize: number) => {
    setPagination({
      current: page,
      pageSize,
    });
  };
  //#endregion

  //#region 请求逻辑
  // 筛选触发时查询
  useEffect(() => {
    refreshPagination();
  }, [
    searchAppNoText,
    searchDocumentNumberText,
    searchCustomerCodeText,
    searchAppUserText,
    searchOrganizationText,
    pagination,
    dateRange,
    onlyOwnSalesman,
  ]);
  // 分页获取开票审核
  const getInvoiceAppPage = async (params: PageParams) => {
    setLoading(true);
    const res = await InvoiceApi.getInvoiceAppPage(params);
    if (res.code === 200) {
      console.log('获取开票审核成功', res.data.records || []);
      // 如果当前页大于总页数，重置为第一页 排除总页数为0的情况
      if (res.data?.current > res.data?.pages && res.data?.total !== 0) {
        setPagination({
          current: res.data?.pages,
          pageSize: pagination.pageSize,
        });
        return;
      }
      setDataSource(res.data.records || []);
      setTotal(res.data?.total || 0);
      // FIXME: 先自己做一遍筛选，只保留status为3的
      // setDataSource(res.data.records.filter((item) => item.status === 3) || []);
    } else {
      message.error('获取开票审核失败');
    }
    setLoading(false);
  };
  // 刷新分页方法  可复用
  const refreshPagination = () => {
    getInvoiceAppPage({
      pageNo: pagination.current,
      pageSize: pagination.pageSize,
      searchStr: getSearchStr(),
      sortStr: JSON.stringify([{ sortName: 'appTime', sortType: 'desc' }]),
    });
  };
  //#endregion

  return (
    <>
      {/* 操作栏 */}
      <div
        style={{
          marginBottom: 12,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 16,
          alignItems: 'center',
        }}
      >
        {/* 数据日期范围 */}
        <div>
          <DatePicker.RangePicker
            allowClear={false}
            value={dateRange}
            onChange={handleDateRangeChange}
          />
        </div>
        <Input
          value={showSearchAppNoText}
          onChange={(e) => handleSearchAppNoText(e.target.value)}
          placeholder="搜索申请编号..."
          prefix={<SearchOutlined style={{ color: '#737373' }} />}
        />
        <Input
          value={showSearchDocumentNumberText}
          onChange={(e) => handleSearchDocumentNumberText(e.target.value)}
          placeholder="搜索单据编号..."
          prefix={<SearchOutlined style={{ color: '#737373' }} />}
        />
        <Input
          value={showSearchCustomerCodeText}
          onChange={(e) => handleSearchCustomerCodeText(e.target.value)}
          placeholder="搜索客户..."
          prefix={<SearchOutlined style={{ color: '#737373' }} />}
        />
        <Input
          value={showSearchAppUserText}
          onChange={(e) => handleSearchAppUserText(e.target.value)}
          placeholder="搜索提交人..."
          prefix={<SearchOutlined style={{ color: '#737373' }} />}
        />
        <Input
          value={showSearchOrganizationText}
          onChange={(e) => handleSearchOrganizationText(e.target.value)}
          placeholder="搜索组织..."
          prefix={<SearchOutlined style={{ color: '#737373' }} />}
        />
        {/* <Select
          defaultValue="全部状态"
          style={{ width: 150, marginRight: 16 }}
          options={[
            { value: '全部状态', label: '全部状态' },
            { value: '已通过', label: '已通过' },
            { value: '已驳回', label: '已驳回' },
          ]}
        />
        <Select
          defaultValue="全部客户"
          style={{ width: 150 }}
          options={[
            { value: '全部客户', label: '全部客户' },
            { value: '北京火星', label: '北京火星' },
            { value: '上海电商', label: '上海电商' },
            { value: '绵阳国', label: '绵阳国' },
            { value: '鲍珂坷', label: '鲍珂坷' },
          ]}
        /> */}
      </div>
      {/* 分页 */}
      <Pagination
        style={{ marginBottom: 12 }}
        align="end"
        showTotal={(total, range) => `共 ${total} 条`}
        current={pagination.current}
        pageSize={pagination.pageSize}
        total={total}
        pageSizeOptions={[2, 10, 50]}
        onChange={handlePaginationChange}
        showSizeChanger
      />
      {/* 卡片 */}
      <div>
        {loading ? (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Spin tip="数据请求中..." size="large">
              <div style={{ padding: 50, background: 'rgba(0, 0, 0, 0.05)', borderRadius: 4 }} />
            </Spin>
          </div>
        ) : (
          dataSource.map((item) => (
            <React.Fragment key={item.id}>
              <InvoiceAuditCard type="info" dataSource={item} />
              <div style={{ marginBottom: 12 }}></div>
            </React.Fragment>
          ))
        )}
      </div>
    </>
  );
};

export default HistoricalRecords;
