# Agent Note: Web 框架在手机上以浮层而非挤压完成适配

Status: implemented

[English](2026-08-15-web-mobile-frame.md) | 中文

## 问题

三栏 AppFrame 此前假设桌面窗口。在 390px 的手机上：自动收起的控制栏占掉 56px 后，手动展开侧边栏会把会话栏压到约 126px；打开工具详情会把中栏挤到约 34px（或直接自动关闭）；拖动手柄与触摸滚动相互争抢；设置弹窗让 188px 的导航栏与约 150px 的内容列并排；`height: 100%` 跟踪的是最大可能视口，输入区可能落在移动浏览器工具栏后面；刘海屏没有任何安全区避让。

## 决策

适配由框架层持有、由断点驱动，与 `SIDEBAR_AUTO_COLLAPSE` 的既有方式一致：第二个契约常量 `MOBILE_VIEWPORT_MAX`（767，deepsuite MD 减一）让 AppFrame 切入移动模式。与 narrow 标志一样在组件内判定，让步求解器保持无断点。

- **两侧轨道固定为零、中栏全幅、浮层叠放。** 移动模式下网格模板恒为 `0px | 满宽中栏 | 0px`：不再挂载控制栏。侧边栏是固定定位的浮层抽屉（`.frame[data-mobile] .sidebarCol`），关闭态以 `transform` 滑出屏幕——用 transform 而非宽度承载滑动，抽屉内容在手势中绝不重排——可被遮罩关闭，并在当前会话 id 变化时自动关闭；详情栏由与宽屏模式相同的存储偏好驱动，以全屏浮层呈现（`.frame[data-mobile-details]`）。不挂载拖动手柄。各栏改为 `position: fixed` 后脱离框架的 overflow 裁剪——今天安全，因为框架到视口之间没有任何祖先带 transform（composer 的 flex 而非 transform 决策记录了同一风险）；留在流内的中栏通过显式 `grid-column: 2` 归位，避免自动布局把它塞进零宽侧轨。
- **抽屉触发按钮经会话的 `conversation.nav` 座位渲染。** ui-conversation 声明并渲染该座位（`NavTrigger` 按钮，切换动词走 `ctx.layout`）；conversation 根是 session-maybe 的，一个座位同时覆盖活跃头部的顶行（在根的移动 grid 里与居中标题并排）和空白 hero 的独立行。首版把框架自有的按钮悬浮在内容上：它遮住转录区、加入 z-index 阶梯、还迫使头部消费避让变量——触发按钮行内化后这三项成本一并消失。
- **状态复用 narrow 字段对。** 抽屉即 `narrowExpanded`——移动必然低于自动收起断点，`toggleSidebar` 本就在翻转它，没有新增切换语义。只补了一个原子动作 `setNarrowExpanded(open)`：抽屉的导航关闭需要直接写入，而 toggle 会先把抽屉强制打开。`setNarrow` 仍在每次跨断点时丢弃覆盖位，因此宽屏期间的陈旧写入无法泄漏进窄屏区间。
- **抽屉宽度只有一个来源。** AppFrame 把渲染列宽写入 `--dsh-sidebar-col-width` 自定义属性（钳制后的偏好，上限为视宽减 56px 的遮罩最小值）；CSS 读取它，而不是在样式表里重述 280。
- **视口契约的变更放在壳层。** `apps/web/index.html` 增加 `viewport-fit=cover`（安全区可被寻址）与 `interactive-widget=resizes-content`（Chromium 在软键盘下调整布局视口）；壳层 `base.css` 在 `@supports` 之后把 `html` 置于 `100dvh`，让应用跟踪可见视口。安全区 inset 在几何持有处消费：框架的固定栏与悬浮按钮、会话头部的顶部内边距（用 `max()` 保留原有 12px）、输入区座位的底部内边距（同时覆盖输入卡与接管面板）。
- **设置弹窗在 720px 以下改为近全幅**——导航栏变成内容上方的横向滚动行（内容列补 `min-height: 0`：没有它的纵向 flex 子项拒绝收缩，选项区会越过面板被裁掉而非滚动），面板内缩 12px，因为 188px 导航栏与居中弹窗无法在手机宽度共存。

## 已否决的备选

- **仅放在严格会话作用域头部里的汉堡按钮**——否决：该头部在空白 hero（冷启动选工作区的界面）下会卸载。座位最终给了 session-maybe 的 conversation 根：活跃时渲染在头部标题行旁，空白时渲染在 hero 栈上方，一份声明覆盖两种状态。
- **56px 控制栏留在流内作为抽屉触发**——先期已实现，后被放弃：控制栏在 390px 视口上花掉 14% 宽度只放六个图标控件，会话栏无法全幅；产品评审认为它在手机上不友好。抽屉里本就有控制栏重复的全部控件。
- **把移动模式做成求解器输出**——否决：让步链的契约是中栏最小值下的栏间协商；移动模式没有可协商对象（两个面板都是浮层），决策留在 AppFrame 的 narrow 标志旁。
- **`visualViewport` 驱动的键盘补偿**——暂缓：Chromium 已由 meta 标志覆盖，iOS 今天的平移可接受；JS 补偿层会为单一平台的残余偏移在框架钩子座位之外引入新的响应源。

## 后果

- 手机上无论面板处于何种状态，中栏都拥有整个视口；侧边栏与详情以浮层形式在触屏设备上始终可达。
- 布局包以下宽屏行为不变：同一求解器、同一 store 字段、同一 owner props——侧边栏占位者渲染宽抽屉内容，是因为 AppFrame 传入 `collapsed: false` 与抽屉宽度，而这正是它对窄屏再展开已渲染的形态；关闭态保持（隐藏的）控制栏姿态。
- 包测试钉住移动轨道、抽屉/遮罩生命周期、导航关闭与断点往返（`app-frame.client.spec.tsx`）；无密钥 e2e `apps/web/tests/mobile-layout.e2e.ts` 在 390px 下用真实引擎驱动几何关系与遮罩关闭。横屏规则（帧高不大于 `MOBILE_LANDSCAPE_HEIGHT_MAX`）把宽而矮的手机视口折入同一模式。
- 抽屉几何与面板 store 的其余部分一样是瞬时的；刷新后回到关闭的触发态。
