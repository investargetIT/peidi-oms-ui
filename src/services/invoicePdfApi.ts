import { createRequest, ResponseData } from './axiosRequest';
import { getOmsBaseUrl } from './apiTarget';

// 电子发票 PDF 接口：/oms/invoice/pdf/*
// 地址统一由 apiTarget.ts 管理，支持 window.__api.set('local1' | 'local2' | 'prod') 运行时切换
const invoicePdfRequest = createRequest(() => getOmsBaseUrl(), {
  timeout: 1000 * 60 * 10, // 批量上传 / 打包下载可能较慢
});

/** 发票记录（FinanceInvoicePdf） */
export interface FinanceInvoicePdf {
  id: number;
  fileName?: string;
  ossPath?: string;
  fileSize?: number;
  invoiceNo?: string;
  invoiceDate?: string;
  buyerName?: string;
  buyerTaxNo?: string;
  sellerName?: string;
  sellerTaxNo?: string;
  totalAmount?: number | string;
  salesman?: string;
  salesmanSource?: 'U9' | 'MANUAL' | string;
  matchStatus?: number;
  uploadUser?: string;
  parseMessage?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface InvoicePdfUnmatchedItem {
  fileName: string;
  buyerName?: string;
  reason?: string;
}

export interface InvoicePdfFailedItem {
  fileName: string;
  reason?: string;
}

/** 上传结果（upload / upload-zip 共用） */
export interface InvoicePdfUploadResult {
  totalCount: number;
  matchedCount: number;
  unmatchedCount: number;
  failedCount: number;
  unmatched: InvoicePdfUnmatchedItem[];
  failed: InvoicePdfFailedItem[];
  records: FinanceInvoicePdf[];
}

export interface InvoicePdfListParams {
  /** 业务员姓名，精确匹配；不传返回全部（业务员端必须传自己） */
  salesman?: string;
  /** 1=已匹配业务员，0=未匹配 */
  matchStatus?: number;
  /** 购方抬头，模糊匹配 */
  buyerName?: string;
}

class InvoicePdfApi {
  /** 批量上传 PDF（字段名 files，可多选） */
  static async upload(files: File[], uploadUser?: string) {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    if (uploadUser) fd.append('uploadUser', uploadUser);
    // 显式声明 multipart，与仓库其它上传接口保持一致；boundary 由 axios/浏览器补
    return invoicePdfRequest.post('/invoice/pdf/upload', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<ResponseData<InvoicePdfUploadResult>>;
  }

  /** ZIP 包批量上传（字段名单数 file） */
  static async uploadZip(file: File, uploadUser?: string) {
    const fd = new FormData();
    fd.append('file', file);
    if (uploadUser) fd.append('uploadUser', uploadUser);
    return invoicePdfRequest.post('/invoice/pdf/upload-zip', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }) as unknown as Promise<ResponseData<InvoicePdfUploadResult>>;
  }

  /** 发票列表（不分页，按 id 倒序全量返回） */
  static async list(params: InvoicePdfListParams = {}) {
    return invoicePdfRequest.get('/invoice/pdf/list', {
      params,
    }) as unknown as Promise<ResponseData<FinanceInvoicePdf[]>>;
  }

  /** 单张下载地址（OSS 预签名 URL，7 天有效，每次下载前重新取） */
  static async getDownloadUrl(id: number) {
    return invoicePdfRequest.get('/invoice/pdf/download-url', {
      params: { id },
    }) as unknown as Promise<ResponseData<string>>;
  }

  /**
   * 批量下载，返回二进制 ZIP。
   * 用 responseType:'blob'；出错时后端返回 JSON，页面需按 blob.type 判断后解析。
   */
  static async downloadZip(params: { ids?: number[]; salesman?: string }) {
    const query: Record<string, any> = {};
    if (params.ids && params.ids.length) query.ids = params.ids.join(',');
    else if (params.salesman) query.salesman = params.salesman;
    return invoicePdfRequest.get('/invoice/pdf/download-zip', {
      params: query,
      responseType: 'blob',
      showLoading: false,
      showErrorMessage: false,
    }) as unknown as Promise<Blob | ResponseData<any>>;
  }

  /** 手工指定业务员（query/form，非 JSON body） */
  static async assign(id: number, salesman: string) {
    return invoicePdfRequest.post('/invoice/pdf/assign', null, {
      params: { id, salesman },
    }) as unknown as Promise<ResponseData<null>>;
  }

  /**
   * 删除发票（先删 OSS 原件再删库记录，返回实际删除条数）。
   * ids 优先；不传 salesman 时只按 ids 删除，避免误删整批。
   * 传不存在的 id 不报错，按实际存在的条数返回。
   */
  static async remove(ids: number[]) {
    return invoicePdfRequest.post('/invoice/pdf/delete', null, {
      params: { ids: ids.join(',') },
    }) as unknown as Promise<ResponseData<number>>;
  }
}

export default InvoicePdfApi;
