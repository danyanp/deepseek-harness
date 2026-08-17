# Agent Note: 浏览器可达的 UUID 从 getRandomValues 铸造

Status: implemented

[English](2026-08-17-insecure-origin-uuid.md) | 中文

## Problem

浏览器只在安全上下文暴露 `crypto.randomUUID`:非安全源上该方法不存在。明文 HTTP 部署是被支持的形态——frpc 隧道后端发布的正是这样一种权威——在那里 web 客户端发出的每一个 RPC 都在到达 host 之前抛出 `TypeError: crypto.randomUUID is not a function`:`AbstractApiClient.mintRpcId` 用裸 `crypto.randomUUID()` 铸关联 id,于是整个主 API 面失败(设置页显示"加载提供方目录失败",会话列表保持为空),会话编辑器的草稿附件 id 也以同样方式失败。`ede278d0c7` 已为 connection 插件的通用 RPC 通道修过同一形态,但那份修复作为私有副本留在 `client/connection` 内,另外两个调用点被漏掉了。

## Decision

`@deepseek-ai/dsh-random-uuid`(`packages/util/random-uuid`)拥有唯一的 `randomUuid()`:基于 `crypto.getRandomValues` 构造的 RFC 4122 v4 UUID——该方法在两类源上的浏览器都暴露,Node ≥ 19 以 `globalThis.crypto` 暴露。三个浏览器可达的铸造点统一使用它:api proxy 的 `mintRpcId`、connection 插件的通用通道与 fixture、会话编辑器的草稿附件。该包加入 client bundle purity 门禁的 `INLINE_SAFE` 列表(`packages/client/tsdown.client.ts`):纯函数不共享运行时身份,正是该类别为之存在的性质。长期约束:铸造浏览器可达 id 的代码不得直接调用 `crypto.randomUUID`;只跑在 host 上的代码继续用 `node:crypto` 的 `randomUUID`,那里它永远存在。

## Alternatives considered

**把私有副本留在 `client/connection`,再复制进另外两个包。** 拒绝:一个函数三份拷贝违反对称性,拷贝会漂移——原始修复没能传播开,正是漂移的样子。

**把共享助手放进 `dsh-host-apiproxy`。** 拒绝:`client/connection` 已依赖 `apiproxy`,而 `ui-conversation` 不能把插件间值导入拖进自己的 bundle;零依赖的 `packages/util/` 组是三个消费方都能到达的唯一无环位置。

**在每个调用点内联 `crypto.randomUUID?.() ?? fallback`。** 拒绝:它把同一个 fallback 散布到三个包而不是一次测试,而且可选调用形式对类型检查掩盖了"非安全源上 fallback 才是承重路径"这一事实。

**转而要求 frpc 前面必须有 TLS 终结。** 拒绝:明文转发是隧道后端的支持模式,浏览器平台兼容是客户端的责任;tunnel README 中的传输机密性建议独立成立,不受影响。

## Consequences

frpc 后端的明文 HTTP 部署重新提供可用的 web UI。非安全源铸造由工具函数和两个此前损坏的调用点的单元测试强制(把 `crypto` stub 到只剩 `getRandomValues`),误导性的 "browser + Node ≥19" 注释招来的回归无法悄然返回。新的浏览器可达 id 铸造有唯一的家和一套测试。
