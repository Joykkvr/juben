import { divertFeishu } from '../../server/test/fake-feishu.ts'

// 主机程序启动时先跑这个：发往飞书的请求都转给假的。主机自己的代码里，飞书的地址是写死的，没有给测试留开关。
divertFeishu(process.env.FAKE_FEISHU!)
