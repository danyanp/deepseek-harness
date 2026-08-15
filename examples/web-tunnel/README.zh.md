# web-tunnel 示例

中文 | [English](README.md)

为 `dsh --profile web` 提供可选的远程访问：挂载本叠加层，在机器本地 web 服务器之上拨通一条 cloudflared 快速隧道，并打印其公开 URL。叠加层加入 `host-tunnel` 插件，并重述 `connection` 行，使隧道每次启动的随机域名在组合时加入 /api 信任栅栏。

## 运行

打包（非源码）安装需先把插件加入 profile——`dsh plugin --profile web add @deepseek-ai/dsh-host-tunnel`；源码检出已能直接解析。

```sh
cloudflared --version            # binary must be on PATH (or set DSH_TUNNEL_BIN)
dsh --profile web --patch examples/web-tunnel/cordis.yml
# → dsh tunnel: https://<random>.trycloudflare.com
```

URL 即凭证：任何持有该 URL 的人都能驱动这台机器上的 agent（包括 shell 工具）；特权方法仍仅限 loopback。该 URL 每次启动都会变化；若隧道进程退出，远程访问在 dsh 重启前一直不可用。
