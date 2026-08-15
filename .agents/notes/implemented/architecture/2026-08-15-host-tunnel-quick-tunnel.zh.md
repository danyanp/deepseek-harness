# Agent Note: 远程 Web 访问经 cloudflared 快速隧道接入信任栅栏

Status: implemented

[English](2026-08-15-host-tunnel-quick-tunnel.md) | 中文

## 问题

`dsh --profile web` 只在机器所处的网络内可达：`/api` 信任栅栏只放行 loopback 加上部署声明的授权，向该网络之外提供服务意味着多数部署拿不到的入站端口。cloudflared 快速隧道消除了入站要求——机器向外拨号并获得一个公开的 `*.trycloudflare.com` 域名——但该域名在客户端进程启动数秒后才铸出，且每次启动都会变化。手工配置与它互锁：启动时解析的标志（`--trusted-host`）命名一个尚不存在的域名，而任何提前写下的配置命名的都是不再解析的域名。

## 决策

一个可安装的函数插件 `@deepseek-ai/dsh-host-tunnel` 把「spawn 并解析」收敛为一次可失败的 `apply`：注入 `webServer`，经 `node:child_process`（宿主自身的基础设施进程，而非面向模型的 subprocess 能力）spawn `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate`，在子进程输出中竞速解析域名，对手是 spawn 失败、提前退出和启动超时——任何一方告负都拒绝该插件的 fiber，因为挂载本行的组合已经声明它需要隧道——成功则提供一次性的 `ctx.tunnel` 事实（`{backend, host, url, target}`）。

时序缺口由组合机制而非代码顺序闭合：消费端 `connection` 行以 `inject: [webRuntime, tunnel]` 重述，`trustedHosts` 表达式拼接 `ctx.tunnel.host`，Loader 因此把表达式解析推迟到隧道事实就绪之后——与 `webStartup`／`webRuntime` 已有的惰性配置先例相同。发布的域名不带端口，栅栏的无端口条目形式因此可匹配任意端口。

URL 即凭证（用户的明确选择）：快速隧道不带任何认证，因此该插件唯一的产品面是 `dsh tunnel: <url>` 行，按 web-app 的 settle 纪律打印——在 Loader 组合树就绪之后，且当 webServer 行已消失或启动失败时绝不打印。确立之后，URL 随进程消亡且不重新拉起：栅栏在组合时采样了该域名，重启只会铸造一个栅栏未放行的新域名；子进程退出会记录 error，远程访问在 dsh 重启前一直不可用。特权方法保持 loopback 锁定，因此设置面与凭据面无法经由隧道触达。资源释放先向子进程发 SIGTERM，5 秒宽限后升级为 SIGKILL。

第二个 union 成员以「外部 frp」形态落地：部署已自建 frp——frpc 连着 frps，一条 TCP 代理把公网端口转发到本机的 webServer 端口——插件绝不 spawn frpc（第二个客户端会在公网端口上与存活的那个冲突）。它把配置的 `publicHost` 规范化为裸 `host[:port]` 权威（WHATWG 往返规则对齐 connection 栅栏，刻意不从 client 包导入），并用一次 TCP 连接探活——不可达即启动失败，笔误或死掉的 frp 不可能公布死 URL。探活是一次性的：之后 frp 挂掉不被监控；且链路是明文 HTTP（frps 转发裸 TCP），TLS 终结由部署自行前置。后端代码拆分为 `src/cloudflared.ts` 与 `src/frpc.ts`，经一个以 `assertNever` 收尾的判别 `switch` 分派。

随决策一并记录三条由门禁持有的交付约束。以 YAML 流指示符开头的 `!!js` 表达式（`trustedHosts` 拼接以 `[` 开头）必须是带引号的标量，因为 include 方言把 `!!js` 注册为仅标量的 YAML 类型；不带引号的形式无法解析为单个表达式。REAL 组合冒烟的 fixture 声明了 `@deepseek-ai/dsh-client-connection`，因此根构建图必须覆盖它：`tsconfig.host.json` 引用 `packages/client/connection/tsconfig.host.json`，`verify-cordis-config` 的引用 BFS 记录 `.json` 引用自身所在目录，使面拆分引用也计入覆盖叶子，门禁的覆盖集合与根构建图一致。包测试文件在 `tsc -b tsconfig.host.json` 下编译（该聚合包含 `packages/*/*/tests/**/*.ts`）；vitest 不做类型检查，栅栏 spec 中的严格模式断言与 `ctx` 守卫正是为该聚合准备的。

## 曾考虑的替代方案

- **自建 relay 插件**（harness 把 `/api` 中继到用户部署的服务器）——否决：它携带一个必须被部署且可达的服务端组件，可安装行无法做出这种假设；快速隧道只需要一条出站连接和 PATH 上的一个二进制。
- **隧道提供方注册表**（Service Definition 加 cloudflared 与 frpc 提供方）——否决：当前没有消费方需要运行时选择或第二个后端；在真正的第二成员落地之前，`backend` 一直是单插件上的配置字段。
- **文档化的手工流程**（自行运行 `cloudflared`，再把域名粘贴进配置）——否决：域名每次启动随机，且在启动数秒后才存在，任何静态配置都无法让它通过栅栏；该互锁正是本插件要解决的问题。

## 结果

- 桌面机获得远程 Web 访问不需要任何入站端口；挂载 [`examples/web-tunnel`](../../../../examples/web-tunnel/README.md) 叠加层即是完整的 opt-in。
- 特权方法保持 loopback 锁定，隧道无法触达设置面或凭据面——比带自身认证的 relay 少一层隔离，代价是 URL 即凭证：任何持有已打印 URL 的人都能驱动这台机器上的 agent（包括 shell 工具）。
- 隧道子进程死亡后，远程访问在 dsh 重启前一直不可用；不存在重新拉起，因为栅栏的组合期采样就是被放行的权威。
- frpc 后端（外部 frp、固定权威、fail-loud 探活、默认明文 HTTP 除非前置 TLS）按预留方式扩展了 `backend` union：该成员上「域名每次启动随机」的限制消失，而「URL 即凭证」的取舍保持不变。
- 覆盖：REAL 组合冒烟以伪造的 cloudflared 二进制经 Loader 启动 fixture 组合树，断言打印的 URL 行以及栅栏放行隧道域名、拒绝外来域名；包测试固定解析规则与 spawn 失败、提前退出、超时、确立后死亡各路径。
