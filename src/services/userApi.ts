import pinyin from 'tiny-pinyin';
import { createRequest, ResponseData } from './axiosRequest';

// ==================== 本地/生产环境切换 ====================
// 创建用户服务的axios实例
const userRequest = createRequest(`${process.env.USER_AUTH_BASE_URL}`, {
  timeout: 15000,
});

// 统一用户中心（列表页）在 api.peidigroup.cn 根路径下
const userPageRequest = createRequest('https://api.peidigroup.cn', {
  timeout: 30000,
});
// ==================== 切换代码结束 ====================

/** 统一用户中心用户记录（/ui/user/page） */
export interface PeidiUserVo {
  id?: string;
  userId?: string;
  fullName?: string;
  email?: string;
  site?: string;
  deptId?: string;
  dingId?: string;
  [key: string]: any;
}

export interface PeidiUserPageData {
  records: PeidiUserVo[];
  total: number;
  [key: string]: any;
}

/** data_source 白名单：1&#&10&#&...（统一用户中心约定的多值等值查询） */
const USER_DATA_SOURCE_FILTER =
  '1&#&10&#&11&#&12&#&14&#&15&#&16&#&17&#&2&#&3&#&4&#&5&#&6&#&7&#&8&#&9';

/** 只保留佩蒂智创（杭州）宠物科技有限公司的人员 */
const PEIDI_SITE_KEYWORD = '佩蒂智创';

export class UserApi {
  // 根据code拿到个人信息
  static async getUserInfo(params: { code: string }): Promise<ResponseData<any>> {
    return userRequest.get('/ding/userInfo', {
      params: {
        code: params.code,
      },
    });
  }

  // 注册
  static async register(data: any): Promise<ResponseData<any>> {
    return userRequest.post('/user/email-register', data);
  }

  // 调用手机注册接口 -新版
  static async registerMobile(data: any): Promise<ResponseData<any>> {
    return userRequest.post('/user/sms-register', data);
  }

  /**
   * 获取「指定业务员」下拉候选人：统一用户中心人员，仅佩蒂智创。
   * 返回按姓名去重、按拼音字母排序后的选项（value 即 assign 接口需要的业务员姓名）。
   */
  static async getSalesmanOptions(): Promise<{ label: string; value: string }[]> {
    const searchStr = JSON.stringify([
      {
        searchName: 'data_source',
        searchType: 'equals',
        searchValue: USER_DATA_SOURCE_FILTER,
      },
    ]);
    const res: ResponseData<PeidiUserPageData> = await userPageRequest.get('/ui/user/page', {
      params: {
        pageNo: 1,
        pageSize: 10000,
        searchStr,
      },
    });
    if (res.code !== 200) throw new Error(res.msg || '获取人员列表失败');

    const seen = new Set<string>();
    const options: { label: string; value: string }[] = [];
    (res.data?.records || []).forEach((user) => {
      const name = (user.fullName || '').trim();
      if (!name || seen.has(name)) return;
      if (!(user.site || '').includes(PEIDI_SITE_KEYWORD)) return;
      seen.add(name);
      options.push({ label: name, value: name });
    });

    // 按拼音字母排序（中文名转小写无声调拼音比较）
    options.sort((a, b) => {
      const pa = pinyin.convertToPinyin(a.value, '', true);
      const pb = pinyin.convertToPinyin(b.value, '', true);
      return pa.localeCompare(pb) || a.value.localeCompare(b.value);
    });
    return options;
  }
}

// 默认导出实例
export default UserApi;

// 导出请求实例，方便其他地方使用
export { userRequest };
