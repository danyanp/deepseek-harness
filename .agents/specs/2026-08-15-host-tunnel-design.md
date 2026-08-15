# Host Tunnel：远程访问插件设计规格

日期：2026-08-15 · 状态：已与用户逐节确认，待审阅

## 问题

`dsh --profile web` 只在部署网络内可达（CLI 有意拒绝 `--host 0.0.0.0`），在其他网络（外网、手机）无法使用。用户要一个 **deepseek-harness 插件** 解决：功能全部收进 dsh 进程内，插件包不附带任何要单独部署的服务端。

物理约束：纯内网桌面无法被公网直达，汇合点必须存在——但它应是**别人的基础设施**，不是插件自带的服务。

## 需求（已澄清）

1. **形态**：单包纯插件，运行在桌面 dsh 进程内。
2. **隧道后端**：v1 只实现 cloudflared 快速隧道（零注册零账号，spawn 子进程即得随机 https 域名）；frp（自己服务器）作为后续 PR，Config 预留判别 union 形状。
3. **守门模型**：URL 即凭证。随机域名不可猜性（约 2⁶⁴）是唯一防线，零额外认证组件；URL 泄露等同交出本机 agent 会话（含 shell 工具），接受此取舍。
4. **远程表面**：完整 Web UI（`--profile web` 的浏览器界面）。ACP/JSON-RPC 等 stdio 表面不在范围。

## 方案取舍（已否决项）

- **自建 relay 中继插件**（上一版设计）：被否——插件包附带需单独部署的服务端，违背「纯正插件形态」。
- **tunnel capability seam（Service Definition + provider registry + 多 provider 包）**：被否——registry 没有当前第三方消费者（仓库规则 Require a current owner and need）；两个已知 backend 均由本仓库实现、同步演进，正是「不拆包」的判据。
- **无插件手工流程**（`cloudflared tunnel --url` + `dsh --profile web --trusted-host <域名>`）：不可行——快速隧道域名每次启动随机，而 `--trusted-host` 在启动时就要解析，鸡生蛋死锁。「解析动态域名并接入信任栅栏」正是本插件的唯一核心增值。

## 架构

**包**：`packages/host/tunnel/` → `@deepseek-ai/dsh-host-tunnel`，host 组（webserver 同层的宿主服务面）。

**插件**：函数插件（`name`/`inject`/`Config`/`apply`，无默认导出类）。`name = 'host-tunnel'`，`inject = ['webServer']`（读 `host`/`port` 作为本地目标）。

**Config**：

```ts
interface TunnelConfig {
  backend: 'cloudflared'      // v1 唯一合法值，其他值 fail-loud；frpc PR 在此扩展为判别 union
  binary?: string             // 可执行文件，默认从 PATH 查 'cloudflared'
  startupTimeoutMs?: number   // 默认 30_000
  printUrl?: boolean          // 默认 true
}
```

**服务契约**：`ctx.provide('tunnel', facts)` 一次性事实服务（同 `webStartup` 的 ordinary-service 先例）：

```ts
interface TunnelFacts {
  backend: 'cloudflared'
  host: string    // 无端口 hostname（trycloudflare 走 443）；利用栅栏「无端口条目匹配任意端口」语义
  url: string     // 完整公共 URL，打印给用户
  target: string  // 本地目标 `http://<webServer.host>:<port>`
}
```

## 建立流程

1. spawn 子进程：`cloudflared tunnel --url http://<target-host>:<port> --no-autoupdate`（`node:child_process` 直接拉起——宿主自身基础设施进程，同 webserver 私有，不经过 subprocess capability）。`target-host` 派生自 `webServer.host`：绑 `0.0.0.0` 时用 `127.0.0.1`（部分平台拨号 0.0.0.0 是未定义/错误行为），否则原样。
2. 泵 stderr，`src/parse.ts` 纯函数以正则提取第一个 `https://<random>.trycloudflare.com`。
3. 成功 → provide `tunnel` 服务；`printUrl` 为 true 时打印 `dsh tunnel: <url>`（对齐 web-runtime 的 `dsh web:` URL 行先例——本插件的产品面就是这一行，允许打印）。
4. 全程受 `startupTimeoutMs` 约束。

## 组合接线（消费端）

`examples/web-tunnel/cordis.yml` 叠加层，用法 `dsh --profile web --patch examples/web-tunnel/cordis.yml`：

```yaml
- insert:
    - id: tunnel
      name: '@deepseek-ai/dsh-host-tunnel'
      config:
        backend: cloudflared
        # 测试/部署可用 env 换掉二进制（e2e 用假 fixture 替身）
        binary: !!js process.env.DSH_TUNNEL_BIN ?? 'cloudflared'

- id: connection                    # 重述：追加隧道域名进信任栅栏
  inject: [webRuntime, tunnel]
  config:
    trustedHosts: !!js [...ctx.webRuntime.trustedHosts, ctx.tunnel.host]
```

**时序**（关键设计，复用仓库惰性配置先例）：connection 行 inject `tunnel`，Loader 的表达式解析等隧道服务就绪才重述该行——动态随机域名在启动时自然进栅栏。代价：隧道失败 = `/api` 行不解析，composition 以清晰诊断失败（叠加层本身就是「我要隧道」的声明，fail-loud 正确）；webserver 仍先绑定，本地访问不受影响。

## 安全语义

按上游代码语义（非本工作区未提交的 connection 本地修改）：

- 普通会话操作（含 agent 的 bash 工具，即 shell 能力）对隧道开放——「URL 即凭证」的含义即此。
- `PRIVILEGED_METHODS`（settings/credentials/agentPreset 管理面）上游钉死 loopback，**经隧道不可调**——比旧 relay 设计（全部 loopback 化）多保留一层保护。
- README 如实写明这条边界与 URL 泄露的后果。

## 失败处理与生命周期

| 情形 | 行为 |
|---|---|
| 二进制缺失（spawn ENOENT） | 报错、不 provide 服务；等待服务的行不解析，boot 以诊断终止 |
| 启动超时 | 杀子进程树，同上，诊断注明超时 |
| URL 解析前子进程退出 | 同超时路径，诊断带退出码与 stderr 尾部摘要 |
| 建立后子进程死亡 | **不重拉**：快速隧道 URL 随进程死亡失效，重拉必得新随机域名，而 `trustedHosts` 已在 connection 加载时采样、无法追加。记 error 日志，远程不可用直到重启 dsh；本地不受影响。README 限制章节写明；frpc backend（域名固定）未来不受此限——union 扩展的动机 |

dispose：`ctx.effect` 杀整棵子进程树并收尾 stderr 泵，遵循仓库防御模式文档的 teardown 要求。

## 文件拆分

```
packages/host/tunnel/
  src/index.ts       # 插件（apply 约 100 行）
  src/parse.ts       # stderr → 公共地址纯函数（独立可测）
  src/invariant.ts   # 包内不变量伴生
  tests/…
```

## 测试策略

1. **单元**：`parse.ts` 对真实 cloudflared 日志样例与边界输入；Config 校验（非法 `backend` 拒绝）。
2. **假二进制集成**：shebang node 的可执行 fixture 脚本替代真 cloudflared（打印固定 trycloudflare 域名到 stderr 后挂起；另有「早退」「永不输出」两个变体），真 webserver + 插件组合断言服务提供与 URL 行；macOS/Linux 均可回放。
3. **栅栏集成**（核心证明）：mini 组合 webserver + connection + tunnel(fake binary)，带 `Host: <fakehost>` 请求 `/api` 通过、未知 Host 被拒——证明动态域名真的进了 trustedHosts。
4. **keyless e2e**（REAL-composition 政策）：`examples/web-tunnel` 经 loader-smoke 启动（env 设 `DSH_TUNNEL_BIN` 指向 fixture），断言打印行形状与干净退出。打印行是 product-user-visible 输出，满足「keyless snapshot 走真实可运行 example」的测试政策。
5. 真实 cloudflared 手工烟测（依赖外网）文档化为手工步骤，不进 CI。
6. per-file 100% 覆盖率门禁照常。

## 交付物与注册

- `packages/host/tunnel/` 全套：源码、测试、README.md + README.zh.md + README.i18n.yaml（Model Experience 用 "None, as…" 句式；Known Limitations 见下）、invariant。
- `examples/web-tunnel/`：cordis.yml + 双语 README + i18n + 冒烟测试。
- 注册：`tsconfig.host.json` references、`examples/package.json`、根 `tsconfig.json`、host 分组表行。
- Agent Note：`.agents/notes/implemented/architecture/`（EN+zh），记录 URL 即凭证取舍、动态域名时序设计、fail-loud 语义、frpc 预留动机。
- 门禁：doc-sync / typecheck / lint / constraints / build / hygiene / test:coverage。

## 已知限制（进 README）

- **URL 即凭证**：无认证层，URL 泄露等同交出 agent 会话（含 shell）。
- **域名每次启动随机**：书签不稳定，重启即换 URL。
- **进程死亡不重拉**：远程不可用直到重启 dsh（结构性，见失败处理）。
- **特权方法锁定 loopback**：远程不可调设置/凭据管理面。
- **依赖 Cloudflare**：快速隧道的服务条款与可用性；商用域名需账户（named tunnel，不在 v1）。
- **v1 无 frpc**：固定域名场景等后续 PR。

## 明确非目标

自建中继/认证组件；ACP/stdio 表面隧道；QR 码（URL 行足够）；named tunnel/账户集成；隧道进程死亡自动重拉。
