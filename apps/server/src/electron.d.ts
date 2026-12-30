/** 主机在应用里运行时才有，直接用 Node 运行时没有。只写用到的这一样。 */
declare module 'electron' {
  /** 按系统的网络设置上网，电脑上开着代理软件时跟着走。 */
  export const net: { fetch(url: string, init?: RequestInit): Promise<Response> }
}
