# dsh-random-uuid

[English](README.md) | 中文

一个零依赖、单函数的库,基于 `crypto.getRandomValues` 铸造 RFC 4122 版本 4 UUID。它存在的原因是 `crypto.randomUUID` 在浏览器里是安全上下文专属 API:在非安全源上(明文 HTTP 部署,例如 frpc 隧道后端)该方法不存在,web 客户端发出的每一个 RPC——api proxy 的请求关联 id、connection 插件的通用通道、会话编辑器的草稿附件 id——都会在到达 host 之前抛出 `TypeError: crypto.randomUUID is not a function`。而 `crypto.getRandomValues` 在任何存在 `crypto` 对象的地方都可用:两类源上的浏览器,以及 Node ≥ 19(`globalThis.crypto`)。[Agent Note](../../../.agents/notes/implemented/bug-fix/2026-08-17-insecure-origin-uuid.md)。

它是一个**库,不是服务或插件**:没有 `ctx`,不注册任何东西,不持有状态。任何铸造浏览器可达 id 的代码都用它,而不是裸调 `crypto.randomUUID`。

## API

```ts
import { randomUuid } from '@deepseek-ai/dsh-random-uuid'
```

| 导出 | 职责 |
|---|---|
| `randomUuid()` | 基于 `globalThis.crypto.getRandomValues` 的 RFC 4122 v4 UUID;在随机字节上设置版本与变体位。 |

只跑在 host 上、不触及浏览器的代码继续用 `node:crypto` 的 `randomUUID`,那里它永远存在。

## 模型体验

无。本包不会出现在任何模型请求中,也不塑造其内容。

#### KV Cache 影响

无;不改变任何请求前缀。

## 已知限制与暂缓事项

- **只有随机性** —— id 不携带顺序或单调性;需要排序键的场景在别处派生。
- **要求存在 `crypto` 全局** —— 没有它的环境(旧浏览器、特殊运行时)会在调用时抛错;本仓库支持的每个运行时都暴露它。
