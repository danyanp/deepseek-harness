# web-tunnel 示例

中文 | [English](README.md)

为 `dsh --profile web` 提供可选的远程访问：挂载叠加层，把机器本地的 web 服务器发布到一个公开 URL。附带两个叠加层：`cordis.yml` 拨通 cloudflared 快速隧道（每次启动随机域名）；`frp.cordis.yml` 解析已运行的 frp 映射（固定权威）。两者都加入 `host-tunnel` 插件并重述 `connection` 行，使隧道权威在组合时加入 /api 信任栅栏。

## 运行（cloudflared）

打包（非源码）安装需先把插件加入 profile——`dsh plugin --profile web add @deepseek-ai/dsh-host-tunnel`；源码检出已能直接解析。

```sh
cloudflared --version            # binary must be on PATH (or set DSH_TUNNEL_BIN)
dsh --profile web --patch examples/web-tunnel/cordis.yml
# → dsh tunnel: https://<random>.trycloudflare.com
```

URL 即凭证：任何持有该 URL 的人都能驱动这台机器上的 agent（包括 shell 工具）；特权方法仍仅限 loopback。该 URL 每次启动都会变化；若隧道进程退出，远程访问在 dsh 重启前一直不可用。

## 运行（自有 frp）

要求 frp 已在运行：frpc 连着 frps，一条 TCP 代理把公网端口转发到本机。`--port` 必须等于代理的本地端口；公网权威默认取 `DSH_TUNNEL_FRP_HOST ?? '<your-server>:38523'`——修改或导出它。

```sh
dsh --profile web --patch examples/web-tunnel/frp.cordis.yml --port 8523
# → dsh tunnel: http://<your-server>:38523
```

权威跨启动稳定，且不可达时启动会响亮失败。链路为明文 HTTP（frps 转发裸 TCP）：为保密需在其前面加 TLS 终结代理。
