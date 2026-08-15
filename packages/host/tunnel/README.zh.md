# @deepseek-ai/dsh-host-tunnel

[English](README.md) | 中文

远程访问隧道编排器（函数插件）。`backend` 配置判别字段在两个后端中选择，确立的隧道以 `ctx.tunnel`（`{backend, host, url, target}`）一次性发布——两种后端共享同一事实形状。`cloudflared` 成员（`{binary, startupTimeoutMs, printUrl}`，`binary` 默认 `cloudflared`，`startupTimeoutMs` 默认 30 秒，`printUrl` 默认开启）：注入 `webServer`，经 `node:child_process` 直接向外 spawn `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate`——这是宿主自身的基础设施进程，而不是面向模型的 subprocess 能力——并在子进程的合并输出中竞速解析公开域名，对手是 spawn 失败（二进制缺失）、提前退出和启动超时。每个输出块都会重新探测，跨管道写入被拆开的 URL 仍能匹配；客户端自身的注册端点 `api.trycloudflare.com` 会被跳过，绝不作为结果返回。第一个确立的域名成为 `ctx.tunnel`（`{backend, host, url, target}`）：`host` 是不带端口的裸域名（边缘侧服务 443），`url` 是 `https://<host>`，`target` 是本地源站，`0.0.0.0` 绑定按 `127.0.0.1` 转发。竞速任何一方告负都会拒绝该插件的 fiber——挂载本行的组合已经声明它需要隧道。域名不带端口，因此由它构造的 `trustedHosts` 条目可匹配任意端口。`dsh tunnel: <url>` 行按 web-app 的 settle 纪律打印——在 Loader 组合树就绪之后，且当 webServer 行已消失或启动失败时绝不打印；该打印是本插件唯一的产品面。确立之后，URL 随进程消亡且不重新拉起：栅栏在组合时采样了该域名，重启只会铸造一个不可达的新域名；子进程退出会记录 error，远程访问在 dsh 重启前一直不可用。资源释放先向子进程发 SIGTERM，5 秒宽限后升级为 SIGKILL。

`frpc` 成员（`{publicHost, probeTimeoutMs, printUrl}`）面向已自建 frp 的部署——frpc 连着 frps，一条 TCP 代理把公网端口转发到本机的 webServer 端口。插件绝不 spawn frpc（第二个客户端会在公网端口上与存活的那个冲突）；它把 `publicHost` 规范化为裸 `host[:port]` 权威——任何 WHATWG 解析会静默改写的写法都按笔误拒绝，语义对齐 connection 栅栏的权威规则——并用一次 TCP 连接探活（`probeTimeoutMs`，默认 5 秒），让不可达的权威在启动期失败，而不是公布一个死 URL。事实中的 `host` 即规范权威，`url` 为 `http://<authority>`；省略 `backend` 时手挂树默认 `cloudflared`。

与 connection 行的 `trustedHosts` 组合使用（cloudflared 见 `examples/web-tunnel/cordis.yml`，frpc 见 `examples/web-tunnel/frp.cordis.yml`）：该行以 `inject: [webRuntime, tunnel]` 重述，Loader 因此只在隧道事实就绪后才解析其表达式，`[...ctx.webRuntime.trustedHosts, ctx.tunnel.host]` 就是每次启动的随机域名加入栅栏的方式。打包（非源码）安装需先把插件加入 profile——`dsh plugin --profile web add @deepseek-ai/dsh-host-tunnel`；源码检出已能直接解析。

## 模型体验

无。该包只是 web 服务器周边的网络路径编排器，其中没有任何内容会进入模型请求。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与暂缓事项

- **URL 即凭证**——两个后端都不带认证；泄漏的打印 URL 能驱动这台机器上的 agent（包括 shell 工具）。特权方法仍锁定 loopback，因此设置/凭据面无法经由隧道触达。
- **cloudflared 域名每次启动随机**——重启后书签失效；固定权威需要具名隧道（绑定账号，超出范围）或 frpc 后端（自有服务器、固定权威）。
- **frpc 走明文 HTTP**——frps 转发裸 TCP；不在前面加 TLS 终结代理（nginx/caddy）时，会话内容明文穿越公网。
- **frpc 仅启动期验证**——权威只在启动时探活一次；之后 frp 挂掉不被监控，远程访问在 dsh 重启前一直不可用。
- **子进程死亡后不重新拉起**——远程访问在 dsh 重启前一直不可用；这是栅栏组合期采样带来的结构性结果。
- **cloudflared 依赖 Cloudflare**——快速隧道运行在 Cloudflare 的边缘网络及其服务条款之上；可用性由他们决定。
