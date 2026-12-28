import React, { useState, useEffect } from 'react';
import { CloudSyncOutlined, InboxOutlined } from '@ant-design/icons';
import type { UploadFile, UploadProps, TabsProps } from 'antd';
import {
  Button,
  message,
  Upload,
  Progress,
  Card,
  Row,
  Col,
  Typography,
  Tabs,
  Modal,
  Form,
  DatePicker,
  Alert,
} from 'antd';
import { PageContainer } from '@ant-design/pro-components';
import axios from 'axios';
import { getFinanceBaseUrl } from '@/services/financeApi';
import { getAuthToken } from '@/utils/auth';
import Reprocess from './reprocess';
import ReprocessForShop from './reprocessForShop';
import AuxiliaryOperation from './auxiliaryOperation';
import dayjs from 'dayjs';

const { Dragger } = Upload;
const { Title } = Typography;

const UploadComponent: React.FC<{
  title: string;
  action: string;
  fileList: UploadFile[];
  setFileList: (fileList: UploadFile[]) => void;
  percent: number;
  setPercent: (percent: number) => void;
  isUploading: boolean;
  setIsUploading: (isUploading: boolean) => void;
  onUploadSuccess: () => void; // 新增的属性
}> = ({
  title,
  action,
  fileList,
  setFileList,
  percent,
  setPercent,
  isUploading,
  setIsUploading,
  onUploadSuccess,
}) => {
  const props: UploadProps = {
    name: 'file',
    multiple: false,
    accept: '.xlsx',
    showUploadList: false,
    maxCount: 1,
    headers: {
      Authorization: getAuthToken() || '',
    },
    action,
    customRequest(options) {
      const { file, onProgress, onSuccess, onError } = options;

      // 确保 file 是 File 类型
      const originalFile = file as File;

      // 为文件名添加时间戳
      const timestamp = dayjs().format('YYYYMMDDHHmm');
      const name = originalFile.name;
      const lastDotIndex = name.lastIndexOf('.');
      const fileNameWithoutExt = lastDotIndex !== -1 ? name.substring(0, lastDotIndex) : name;
      const fileExt = lastDotIndex !== -1 ? name.substring(lastDotIndex) : '';

      // 创建新的 File 对象，带有时间戳
      const newFileName = `${fileNameWithoutExt}_${timestamp}${fileExt}`;
      const newFile = new File([originalFile], newFileName, { type: originalFile.type });

      // 创建 FormData 并上传文件
      const formData = new FormData();
      formData.append('file', newFile);

      axios
        .post(action, formData, {
          headers: {
            Authorization: getAuthToken() || '',
          },
          onUploadProgress: (evt) => {
            if (evt.total && onProgress) {
              const percent = Math.floor((evt.loaded / evt.total) * 100);
              onProgress({ percent }, originalFile as any);
            }
          },
        })
        .then((response) => {
          if (response.data.success) {
            onSuccess?.(response.data, originalFile as any);
          } else {
            onError?.(new Error(response.data.msg || '上传失败'), originalFile as any);
          }
        })
        .catch((error) => {
          onError?.(error, originalFile as any);
        });
    },
    onChange(info) {
      const { status, response } = info.file;
      if (status === 'uploading') {
        setIsUploading(true);
        setPercent(50); // 上传过程中设置为 50%
      } else if (status === 'done') {
        if (response.success) {
          setPercent(100); // 上传完成时设置为 100%
          setIsUploading(false);
          message.success(`${info.file.name} 上传成功.`);
          onUploadSuccess(); // 调用成功后更新数据
        } else {
          setIsUploading(false);
          message.error(`${info.file.name} 上传失败  ${response.msg}`);
          setPercent(0); // 上传失败时重置进度
        }
      } else if (status === 'error') {
        setIsUploading(false);
        setPercent(0);
        const errorMsg =
          info.file.error?.response?.data?.msg ||
          info.file.error?.response?.data?.message ||
          info.file.error?.message ||
          '服务器内部错误(500)，请稍后重试';
        message.error(`${info.file.name} 上传失败: ${errorMsg}`);
      }

      // 更新文件列表
      const newFileList = info.fileList.map((file) => ({
        ...file,
        url: response?.downloadUrl || '', // 假设接口返回 downloadUrl 字段
      }));
      setFileList(newFileList);
    },
  };

  return (
    <div style={{ marginBottom: 32 }}>
      <Dragger {...props}>
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">{title}文件上传</p>
        <p className="ant-upload-hint">单击或拖动文件到此区域进行上传，仅支持xlsx文件</p>
      </Dragger>

      {isUploading && (
        <div style={{ marginTop: 16 }}>
          <Progress percent={percent} />
        </div>
      )}
    </div>
  );
};

const App: React.FC = () => {
  // 对话框控制
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  // 表单实例
  const [form] = Form.useForm();

  // 抖音仅退款
  const [dyFileList, setDYFileList] = useState<UploadFile[]>([]);
  const [dyPercent, setDYPercent] = useState<number>(0);
  const [isDYUploading, setIsDYUploading] = useState<boolean>(false);

  // 阿里发票
  const [aliFileList, setAliFileList] = useState<UploadFile[]>([]);
  const [aliPercent, setAliPercent] = useState<number>(0);
  const [isAliUploading, setIsAliUploading] = useState<boolean>(false);

  // 财务手工调整的发票
  const [manualFileList, setManualFileList] = useState<UploadFile[]>([]);
  const [manualPercent, setManualPercent] = useState<number>(0);
  const [isManualUploading, setIsManualUploading] = useState<boolean>(false);

  // 拼多多仅退款
  const [pddFileList, setPddFileList] = useState<UploadFile[]>([]);
  const [pddPercent, setPddPercent] = useState<number>(0);
  const [isPddUploading, setIsPddUploading] = useState<boolean>(false);

  // 京东仅退款
  const [jdFileList, setJdFileList] = useState<UploadFile[]>([]);
  const [jdPercent, setJdPercent] = useState<number>(0);
  const [isJdUploading, setIsJdUploading] = useState<boolean>(false);

  // 天猫仅退款
  const [tmFileList, setTmFileList] = useState<UploadFile[]>([]);
  const [tmPercent, setTmPercent] = useState<number>(0);
  const [isTmUploading, setIsTmUploading] = useState<boolean>(false);

  // 用于保存接口返回的数据
  const [uploadFileNames, setUploadFileNames] = useState<string[]>([]);
  const [executeFileNames, setExecuteFileNames] = useState<string[]>([]);
  const [executeStatus, setExecuteStatus] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  // 处理过程中的预警信息（商品不存在、未找到销售出库明细等）
  const [warningMessages, setWarningMessages] = useState<string[]>([]);
  // 新增：控制是否正在处理中（用于点击后立即触发轮询）
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const fetchExecuteStatus = async (): Promise<string[]> => {
    try {
      const response = await axios.get(`${getFinanceBaseUrl()}/finance/date/execute`, {
        headers: { Authorization: getAuthToken() },
      });
      const { executeFileNames, uploadFileNames, executeStatus, uploadStatus, warningMessages } =
        response.data.data;
      setUploadFileNames(uploadFileNames);
      setExecuteFileNames(executeFileNames);
      setExecuteStatus(executeStatus);
      setUploadStatus(uploadStatus);
      setWarningMessages(warningMessages ?? []);
      console.log(executeStatus);
      return warningMessages ?? [];
    } catch (error) {
      console.error('Failed to fetch execute status:', error);
      return [];
    }
  };

  // 获取状态信息并实现轮询
  useEffect(() => {
    fetchExecuteStatus();

    const pollInterval = setInterval(() => {
      if (uploadStatus == 'false' || executeStatus == 'false' || isProcessing) {
        fetchExecuteStatus();
      }
    }, 1000 * 60); // 每 60 秒轮询一次

    return () => {
      clearInterval(pollInterval);
    };
  }, [executeStatus, uploadStatus, isProcessing]);

  // 上传成功后调用的函数
  const handleUploadSuccess = async () => {
    try {
      const response = await axios.get(`${getFinanceBaseUrl()}/finance/date/execute`, {
        headers: { Authorization: getAuthToken() },
      });
      const { uploadFileNames, executeStatus } = response.data.data;
      setUploadFileNames(uploadFileNames);
      setExecuteStatus(executeStatus);
      // message.success('状态信息已更新');
    } catch (error) {
      console.error('Failed to refresh execute status:', error);
      // message.error('更新状态信息失败');
    }
  };

  const execute = async () => {
    setIsModalOpen(true);
  };

  // 新增：处理对话框确认
  const handleModalOk = async () => {
    try {
      const values = await form.validateFields();
      const startDate = values.dateRange[0].format('YYYY-MM-DD');
      const endDate = values.dateRange[1].format('YYYY-MM-DD');

      // 点击后立即设置为处理中状态，触发轮询
      setConfirmLoading(true);
      setIsProcessing(true);

      // return;
      await axios.post(
        `${getFinanceBaseUrl()}/finance/date/execute`,
        { startDate, endDate },
        {
          headers: { Authorization: getAuthToken() },
        },
      );

      message.success('财务数据处理成功');
      setIsModalOpen(false);
      setConfirmLoading(false);
      form.resetFields();
      // 长链接返回后清除处理中状态，并刷新状态
      setIsProcessing(false);
      const warnings = await fetchExecuteStatus();
      // 处理完成后若存在预警信息，弹窗提醒
      if (warnings && warnings.length > 0) {
        message.warning(`本次处理存在 ${warnings.length} 条预警信息，请查看页面预警列表`);
      }
    } catch (error) {
      console.error('Failed to execute finance processing:', error);
      message.error('处理失败');
      // 如果出错也清除处理中状态，并刷新状态
      setConfirmLoading(false);
      setIsProcessing(false);
      await fetchExecuteStatus();
    }
  };

  // 新增：处理对话框取消
  const handleModalCancel = () => {
    setIsModalOpen(false);
    form.resetFields();
  };

  const tabItems: TabsProps['items'] = [
    {
      key: '1',
      label: '发票及退款文件上传',
      children: (
        <Card>
          <Row gutter={16}>
            <Col span={12}>
              {/* 显示已上传文件和计算状态 */}
              <div style={{ marginBottom: 16 }}>
                <h3>已上传文件:</h3>
                <ul>
                  {uploadFileNames.length > 0 ? (
                    uploadFileNames.map((fileName, index) => (
                      <li key={index}>
                        <a
                          href={`${getFinanceBaseUrl()}/finance/download?objectName=${fileName}&authorization=${getAuthToken()}`}
                        >
                          {fileName} - 点击下载
                        </a>
                      </li>
                    ))
                  ) : (
                    <li>暂无已上传文件</li>
                  )}
                </ul>
                <Button
                  disabled={uploadStatus == 'false' || executeStatus == 'false'}
                  type="primary"
                  onClick={execute}
                  htmlType="submit"
                  icon={<CloudSyncOutlined />}
                >
                  点击开始财务数据处理
                </Button>
                {/* 处理过程中的预警信息 */}
                {warningMessages && warningMessages.length > 0 && (
                  <Alert
                    style={{ marginTop: 16 }}
                    type="warning"
                    showIcon
                    message="数据处理预警"
                    description={
                      <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 260, overflowY: 'auto' }}>
                        {warningMessages.map((msg, index) => (
                          <li key={index}>{msg}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
                {/* 增加执行文件列表 */}
                <h3 style={{ marginTop: 16 }}>执行文件:</h3>
                <ul>
                  {executeFileNames && executeFileNames.length > 0 ? (
                    executeFileNames.map((fileName, index) => (
                      <li key={index}>
                        <a
                          href={`${getFinanceBaseUrl()}/finance/download?objectName=${fileName}&authorization=${getAuthToken()}`}
                        >
                          {fileName} - 点击下载
                        </a>
                      </li>
                    ))
                  ) : (
                    <li>暂无执行文件</li>
                  )}
                </ul>
              </div>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <UploadComponent
                title="财务手工调整的发票"
                action={`${getFinanceBaseUrl()}/finance/upload/invoiceManual`}
                fileList={manualFileList}
                setFileList={setManualFileList}
                percent={manualPercent}
                setPercent={setManualPercent}
                isUploading={isManualUploading}
                setIsUploading={setIsManualUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
            <Col span={12}>
              <UploadComponent
                title="阿里发票"
                action={`${getFinanceBaseUrl()}/finance/upload/invoice`}
                fileList={aliFileList}
                setFileList={setAliFileList}
                percent={aliPercent}
                setPercent={setAliPercent}
                isUploading={isAliUploading}
                setIsUploading={setIsAliUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <UploadComponent
                title="抖音仅退款"
                action={`${getFinanceBaseUrl()}/finance/upload/douyinRefund`}
                fileList={dyFileList}
                setFileList={setDYFileList}
                percent={dyPercent}
                setPercent={setDYPercent}
                isUploading={isDYUploading}
                setIsUploading={setIsDYUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
            <Col span={12}>
              <UploadComponent
                title="拼多多仅退款"
                action={`${getFinanceBaseUrl()}/finance/upload/pddrefund`}
                fileList={pddFileList}
                setFileList={setPddFileList}
                percent={pddPercent}
                setPercent={setPddPercent}
                isUploading={isPddUploading}
                setIsUploading={setIsPddUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <UploadComponent
                title="京东仅退款"
                action={`${getFinanceBaseUrl()}/finance/upload/jdRefund`}
                fileList={jdFileList}
                setFileList={setJdFileList}
                percent={jdPercent}
                setPercent={setJdPercent}
                isUploading={isJdUploading}
                setIsUploading={setIsJdUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
            <Col span={12}>
              <UploadComponent
                title="天猫仅退款"
                action={`${getFinanceBaseUrl()}/finance/upload/tmallRefund`}
                fileList={tmFileList}
                setFileList={setTmFileList}
                percent={tmPercent}
                setPercent={setTmPercent}
                isUploading={isTmUploading}
                setIsUploading={setIsTmUploading}
                onUploadSuccess={handleUploadSuccess} // 传递上传成功的处理函数
              />
            </Col>
          </Row>
        </Card>
      ),
    },
    {
      key: '2',
      label: '销售单文件上传',
      children: <ReprocessForShop />,
    },
    {
      key: '3',
      label: '数据维护',
      children: <AuxiliaryOperation />,
    },
  ];

  return (
    <PageContainer>
      <Tabs defaultActiveKey="1" items={tabItems} size="large" type="card" />

      <Modal
        title="财务数据处理"
        open={isModalOpen}
        onOk={handleModalOk}
        onCancel={handleModalCancel}
        width={500}
        centered
        confirmLoading={confirmLoading}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            //  默认上个月的26号到这个月的25
            dateRange: [
              dayjs().subtract(1, 'month').date(26), // 上个月 26 号
              dayjs().date(25), // 这个月 25 号
            ],
          }}
        >
          <Form.Item
            name="dateRange"
            label="时间范围"
            rules={[{ required: true, message: '请选择开始时间和结束时间' }]}
          >
            <DatePicker.RangePicker style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
};

export default App;
