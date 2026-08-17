# Agent Note：在 PTY 会话快照上发布后端自有的受控提示符

Status: implemented

[English](2026-08-17-publish-backend-owned-prompt-on-pty-snapshots.md) | 中文

## 问题

`tool-bash-persistent` 初始化每个 shell 时执行 `stty -echo; PS1=$'__DSH_PERSISTENT_BASH_PROMPT__ '`，而 `terminal-bash` 只有当 OSC 133;D 标记之后的可打印尾部与其自有的受控 `PS1`（`dsh> `）完全相等时，才接受精确空闲就绪路径。被改写后该相等关系永不成立，精确探测路径也救不了瞬时命令：它要求先观察到 shell 的前台进程组脱离、再回到 stdin 等待，而 `pwd`、`ls` 只运行几毫秒，50 ms 的就绪轮询从未观察到该脱离。于是每次 send——包括 `stty`/`PS1` 初始化——都经静默回退 `idleSilenceMs + handoffGraceMs`（默认 3.5 秒）结算；`executeCommand` 在检查标记之前先等待 send 结算，因此每次持久 `bash` 调用至少 3.5 秒，首次调用约 7 秒。没有任何测试观察到这一点：基于 stub 的单测完全替换了后端就绪机制，Loader 组合测试又把 `idleSilenceMs` 调低到 100 ms，把同一缺陷变成 200 ms 的回退。

## 决策

受控提示符是由 seam 承载的后端自有事实，而不是消费方可以安装或假定的值。`TerminalBackendSession` 增加可选的 `prompt`；`TerminalSessionService` 在每个会话快照（spawn 结果与 `list`）上发布它；`terminal-bash` 将其设为 `CONTROLLED_PROMPT`。`tool-bash-persistent` 绝不改写 `PS1`——初始化 send 只关闭回显——提示符剥离与提示符完成兜底使用 spawn 发布的提示符；没有提示符的后端仅保留标记检测。一个使用默认静默时序的 Loader 组合测试把初始化加两条命令的上限设为 2.5 秒，每 send 3.5 秒的回归会使其失败。

## 备选方案

**让工具从 `terminal-bash` 导入 `CONTROLLED_PROMPT`。** 否决：Consumer 从某个 provider 取值导入跨越了能力 seam，并且仍会把其他所有后端钉死在 `terminal-bash` 的提示符上。

**增加由后端安装的 spawn 请求 `prompt` 参数。** 否决：静默忽略该字段的后端会复现同样的漂移，而要求 fail-loud 的能力声明的代价高于发布后端已经拥有的这一个事实。

**放宽 `terminal-bash` 就绪判定，接受标记之后的任意提示符文本。** 否决：尾部完全相等正是防止继承 `PROMPT_COMMAND` 的交互式子进程伪造就绪的守卫；为修复一个消费方而放宽已定型的就绪语义会颠倒所有权。

**修改构建产物 `dsh-terminal-bash/lib` 中的 `CONTROLLED_PROMPT` 使其等于工具的提示符（社区补丁，上游讨论 #2656）。** 否决：它修改的是下一次构建就会覆盖的产物，为所有 PTY 消费方改名可见提示符，并保留两个可以再次漂移的定义；缺陷在于存在两个定义，而不在它们的取值。

## 结果

持久 `bash` 经后端的精确空闲路径结算；默认时序组合测试在 2.5 秒上限内完成初始化加两条命令。快照消费方看到一个新增的可选字段——纯增量，并已在 `tool-terminal` 的模型边界快照 schema 中声明。不拥有提示符的后端只失去提示符剥离与提示符完成兜底；结束标记仍然是权威判定。
