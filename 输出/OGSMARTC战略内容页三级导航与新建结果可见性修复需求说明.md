# OGSMARTC 战略内容页三级导航与新建结果可见性修复需求说明

## 0. 元信息

| 项目 | 内容 |
| --- | --- |
| 文档状态 | 已确认，可开发 |
| 版本 | V1.1 |
| 日期 | 2026-09-16 |
| 适用产品 | OGSMARTC 战略解码工作台 |
| 适用页面 | 桌面端战略内容页、完整战略计划新建、已有计划新增一级 O |
| 需求来源 | 已确认的三级导航、单一抽屉、编码后台化和保存后可见性方案 |
| 当前代码基线 | /Users/dsz/Documents/ChatGPT/OGSM专项/ogsmartc-web |
| 本轮交付 | 需求、数据契约、状态机、验收标准、测试与发布方案 |
| 责任边界 | 不改变既有 O/S/A 编辑权限、拆解完成规则或 C 执行流程；不要求采用某一个具体后端接口名称 |

本文是可直接用于研发、测试、设计评审和发布验收的产品需求文档。接口名称、服务拆分和组件名称由实现团队沿用现有服务边界；本文件只约束可观察行为、数据一致性和安全边界。

本版本锁定以下发布语义：最终命令采用同步可见路径。只有业务对象、审计日志、正式读取投影均已完成，且按提交人的授权完成 read-after-write 读取，命令才可返回 success。服务端业务链任何一步失败都整体回滚；重试必须复用同一幂等键。客户端“提交中”只存在于当前页面内存，最长 15 秒；超时后结束该请求态并显示“结果待核验”。服务端同步命令只能返回最终 success 或失败/超时，同一幂等键重放返回原结果。`operationId` 仅用于授权审计和支持排查，不代表后台未完成，也不提供提交状态 API。

## 1. 背景与问题

### 1.1 用户问题

用户打开战略计划后，需要沿着 O → S → A 的关系快速定位行动任务。目前左侧只有“当前层目标 O”和“所选目标的策略 S”两段，无法在同一上下文中继续定位所选 S 的行动 A。已有页面还存在以下问题：

1. 左侧只有两段，S 下的 A 没有稳定入口；用户必须绕路进入内容区或任务索引。
2. 两段高度不是对等布局：顶部区域按内容收缩且最多只占 42%，内容一多就提前出现滚动条，内容较少时又会缩短；两个区域都没有稳定、均衡的可用空间。
3. 当前上下文抽屉和日志抽屉可以同时存在，遮罩、层级和宽度不一致，产生重叠与焦点混乱。
4. 上下文中出现 O1-1-1-1 这类长层级编码。它不能帮助用户理解内容，反而让层级关系和标题变得拥挤。
5. Flow A 新建完整战略计划、Flow B 在已有计划下新增一级 O 后，界面提示保存成功，但正式页面看不到新结构，也没有自动落到新对象。
6. “保存草稿”“保存 DRAFT 草稿”等文案让用户误以为保存成功后仍不可见，且实际提交结果与正式投影的可见性规则不一致。

### 1.2 Why now

战略内容页已经承担计划、O、S、A 的编辑与查阅职责。新建结果无法进入正式页面时，用户无法验证输入是否生效；三级导航缺失时，用户无法在内容页完成从目标到行动的基本路径。两者共同影响核心工作流，应在同一版本内修复，避免新建数据进入不可见状态后再由人工排查。

### 1.3 已核实的代码现状与根因

以下为当前代码基线中的事实证据。文件路径用于定位现状，不限制最终实现方式。

| 现状 | 代码证据 | 对用户问题的影响 |
| --- | --- | --- |
| 左栏只有两段 | styles.css 的 .rail-sec-top 设置 flex: 0 0 auto、max-height: 42%；.rail-sec-bottom 设置 flex: 1；当前没有第三个 A 区 | 没有 A 导航，且顶部区域会受内容和比例限制 |
| 两个抽屉可叠加 | 旧实现使用两个独立的抽屉开关，打开日志时没有替换上下文 | 打开日志时上下文仍可保持打开 |
| 抽屉宽度与层级不同 | Inspector 使用固定抽屉宽度变量 --insp-w，并使用 z-index 60；日志 drawer 使用 620px 宽度，遮罩使用 z-index 48 | 遮罩和面板不在同一视觉通道，重叠时关闭和焦点顺序不稳定 |
| Flow A 以草稿创建 | CampaignWizard 当前按钮为“保存草稿并创建计划”；createPlanDraft 将计划 status 设为 DRAFT，并将 materialized 结构 publicationStatus 设为 DRAFT | 保存成功的计划和 O/S/A 不能进入正式投影 |
| 正式投影排除草稿 | store.tsx 的 live 过滤 !isDeleted 且 publicationStatus !== DRAFT | 页面读取不到刚保存的结构 |
| Flow B 对 DRAFT 计划仍生成草稿结构 | CampaignWizard 在目标计划为 DRAFT 时显示“保存 DRAFT 草稿”；publishRootObjective 根据 plan.status === DRAFT 生成 publicationStatus DRAFT | 新增一级 O 也被正式投影排除 |
| 日志技术信息包含 ID/展示码 | LogDrawer 通过 codeOf 和日志 objectId 展示对象标识 | 日志可以保留后台排查信息，但这些信息不能继续出现在左栏、中央和上下文抽屉 |

上述事实已足以解释当前“保存成功但正式页面不可见”的主要原因。真实服务接入时，还必须通过集成测试验证事务、正式读取投影和权限重算，不得把浏览器内存状态或 `campaignDraftStorage` 快照当作正式数据源。

## 2. 目标、成功指标与非目标

### 2.1 目标

1. 在战略内容页左侧增加第三段“所选策略的任务 A”，只展示所选 S 的直接行动任务，不展示由承接关系产生的下级 O。
2. 让 O、S、A 三段在桌面端按可用左栏高度等分，标题固定、内容独立滚动，任何一段都不被其他段挤压；1440×900 和 1280×800 测试视口下三段可用高度差 ≤2px。
3. 让 O → S → A 选择关系可预测：选择 O 刷新 S，选择 S 刷新 A，上级切换清理失效的下级选择；点击 A 进入 A 详情。
4. 将上下文与日志合并为一个右侧抽屉通道，同一宽度、同一遮罩、同一滚动和关闭规则；任何时刻不允许双抽屉叠加。
5. 战略内容页前台不显示长层级编码；用 O/S/A 类型标签、缩进、连接线、标题和所属关系表达结构。稳定 ID 只用于路由、请求、后台记录和日志技术信息。
6. 新建完整战略计划与已有计划新增一级 O 均通过一个原子命令直接写入正式数据源，并在授权范围内立即可见；只有业务写入、审计日志、正式读取投影和 read-after-write 全部完成后才返回 success，成功后自动进入正式结构，不要求用户手动刷新或再次提交。后台可保留“编制中”等工作流状态，但该状态不得控制正式结构可见性。
7. 保存失败停留在当前步骤并按统一 `issues[]` 定位全部问题；命令响应超时或回读失败时只能以同一幂等键安全重试，不重复创建。客户端“提交中”不持久化、不进入业务状态机；15 秒后转为“结果待核验”。
8. 保持既有 O/S/A 编辑权限、拆解完成规则、目标导航、任务索引和 C 执行回传流程不变。

### 2.2 成功指标

| 指标 | 目标值 | 统计口径 |
| --- | --- | --- |
| 保存后可见率 | ≥99.5% | 成功提交后 2 秒内，提交人能在正式战略内容页看到并选中结果；按完整计划和新增 O 分开统计 |
| 无刷新落点成功率 | ≥99.5% | 不刷新页面即可完成跳转、对象读取和默认选中 |
| 重复创建率 | 0 | 同一租户、操作人、操作类型和幂等键最多产生一批正式对象 |
| 抽屉并存率 | 0 | 自动化测试与线上埋点均不得出现 context=OPEN 且 log=OPEN |
| 前台长编码泄漏率 | 0 | 左栏、中央、上下文及其可访问性文本中不得出现层级展示码；日志技术字段不计入此指标 |
| 三级导航路径成功率 | ≥99% | 有权用户从 O 选择到 S、从 S 选择到 A 并打开 A 详情的成功比例 |
| 回归门禁 | 100% | 现有 typecheck、lint、domain、runtime、render、production 检查通过；既有权限测试不得下降 |

### 2.3 非目标

本轮明确不包含：

- 移动端专项重排、移动端新导航模式或移动端新交互；移动端现有页面必须不崩溃、不出现不可访问的致命遮挡。
- 改变 O、S、A 的编辑权限或新增编辑角色。
- 改变 O/S/A 拆解完成状态规则、确认人或指标校验规则。
- 将 C 执行回传纳入 A 拆解完成前置条件；C 仍是执行阶段数据。
- 重做关键战役目标导航的目录树或目标导航路由。
- 在日志中删除后台排查所需的对象 ID、批次 ID、请求 ID等技术信息。
- 强制指定后端服务、数据库、RPC/REST/GraphQL 的具体接口名称。

本轮允许保留浏览器 `campaignDraftStorage` 中的自动恢复快照，但它不是业务事实，也不以“保存草稿成功”的业务动作呈现。桌面端用户点击带“保存”含义的最终主按钮时，原子命令直接创建正式计划及结构；中途离开由自动恢复机制兜底，不得与正式保存混为一谈。

## 3. 术语与对象边界

| 术语 | 定义 |
| --- | --- |
| O | 目标 Objective；战略内容左栏第一段的当前层目标 |
| S | 策略 Strategy；所选 O 的直接策略 |
| A | 行动 Action；所选 S 的直接行动任务 |
| G/M | O 的目标指标 Goal、S 的策略指标 Measure；不作为本轮左栏独立段 |
| R/T/C | A 的结果责任人、计划时间、执行结果回传；A 详情中的既有内容 |
| 正式结构 | 在一次原子命令中写入正式计划、O、G、S、M、A、R、T 等业务实体、审计记录和授权可读的正式读取投影；不是浏览器草稿或会话缓存 |
| 工作流状态 | 计划的编制、共识、确认、执行、归档等生命周期状态；产品界面将计划 `status=DRAFT` 显示为“编制中”，不作为实体发布状态或前台可见性依据 |
| publicationStatus | O/G/S/M/A 等正式实体的发布状态；新最终保存创建的实体统一为 `PUBLISHED`，正式读取投影只读取 `PUBLISHED` 实体 |
| 正式读取投影 | 按租户、计划、对象关系和权限筛选 `PUBLISHED` 实体的页面读取结果；不得由 `plan.status` 推导实体 `publicationStatus` |
| 稳定 ID | 不可变对象主键或技术引用；前台可用于内部状态和路由，但不得以自然语言标签呈现 |
| 层级展示码 | O1、S1-1、A1-1-1 等由排序或层级生成的阅读编号；本轮从业务主界面移除 |
| campaignDraftStorage | 浏览器自动恢复快照；只用于中断恢复，不能作为提交成功的事实来源。快照 schema 升级为 v2，快照自身 ID 即 `sourceDraftId`，状态为 `ACTIVE\|SUBMITTED\|ABANDONED\|ARCHIVED`；最终成功后先导航并选中正式结果，再尽力标记 `SUBMITTED` 或软删除，并写入 `submittedOperationId`、`submittedAt`。 |
| CampaignDraft | 服务端/权威 AppState 中仅供旧版兼容与迁移使用的记录；新最终保存不先创建不可见的 CampaignDraft 或 DRAFT 业务实体 |
| 正式提交 | 通过服务端/领域命令完成权限校验、原子事务写入、审计记录、`PUBLISHED` 正式读取投影和 read-after-write 的操作；未完成全部步骤不得返回 success |
| operationId | 本次同步命令的授权审计/支持排查引用；不渲染普通业务 UI，不用于后台完成态、提交状态 API 或前台成功判断 |
| 路由选择事实源 | 当前 URL 的 `planId`、`targetType`、`targetId`；页面选择必须从路由解析并同步，不能另写冲突的当前对象状态 |
| 抽屉事实源 | `drawerMode='closed'\|'context'\|'log'`、`drawerTarget` 和可选 `returnContext`；旧布尔开关只在初始化迁移适配器中读取一次 |

层级关系依然通过对象父子关系表达。稳定 ID 可以在组件状态、请求参数、URL、路由和日志中使用；“不前台呈现”针对用户可见文本、屏幕阅读器文本和业务标签。URL 和网络请求不是 DOM/ARIA 扫描范围。

## 4. 用户与权限

### 4.1 既有角色能力保持不变

| 用户 | 本轮相关能力 | 约束 |
| --- | --- | --- |
| creator（本次计划创建人） | 新计划创建成功后可查看该计划 shell 和当前完整正式结构（只读），可回读首个 O 并自动落点；可继续完成有权的新建入口 | 创建关系只授予该“自己创建的新计划”的结构读取，不自动授予编辑、确认或执行权限；若同时是 BP/O/S/A 对象负责人，按原角色权限编辑 |
| 战略 BP | 查看被授权计划的 O/S/A；按既有规则编辑；新建完整计划；在允许的计划下新增一级 O | 由可信会话、租户、计划授权和对象关系共同判定 |
| 计划管理员 | 按既有规则发起完整计划创建；自己创建的新计划按 creator 规则可读 | 对非自己创建的既有计划，不因 plan admin 角色获得结构读取或编辑；必须另有原对象授权 |
| O 负责人 | 查看授权 O 分支；按既有规则编辑本 O/G 和本 O 下 S/M；获得 root-create 授权时可新增一级 O | 不新增 A/RTC 编辑权限 |
| S 负责人 | 查看授权 S 分支；按既有规则编辑本 S/M 和本 S 下 A/R/T | 不新增其他 S 或 O 的权限 |
| A 的 R/主导人 | 查看有权 A；沿既有流程维护 C | C 流程不改 |
| 协同人员 | 查看被授予的最小祖先和自身分支 | 不因能看到左栏而获得编辑或创建权限 |
| 无关系的同租户普通用户 | 不可见新计划卡、计划结构或任何对象深链 | 不得通过搜索、日志、回读或错误提示枚举对象 |

### 4.2 权限 audience 矩阵

下表描述“可见性”，不等同于编辑能力。多个角色同时存在时取各自既有授权的并集；创建关系本身不扩大对象关系授权。

| audience | 计划列表 | 计划 shell | O 段 | S 段 | A 段 | 完整结构 |
| --- | --- | --- | --- | --- | --- | --- |
| creator | 自己创建的新计划卡；已获授权的其他计划 | 自己创建的新计划 shell；可读取该计划当前完整结构 | 自己创建的新计划中全部 `PUBLISHED` O（只读）；其他计划按既有授权 | 自己创建的新计划中全部 `PUBLISHED` S（只读）；其他计划按既有授权 | 自己创建的新计划中全部 `PUBLISHED` A（只读）；其他计划按既有授权 | 自己创建的新计划完整当前结构只读；不自动编辑/确认/执行；兼任 BP/负责人时叠加原角色权限 |
| BP | 被授权的新计划卡及其他计划卡 | 授权范围内的计划 shell | 授权的 O 及最小祖先 | 授权的 S | 授权的 A | 按既有 BP 授权编辑；不因页面入口扩权 |
| plan admin | 自己创建的新计划卡；非自己创建计划仅按其他原授权 | 自己创建的新计划 shell；非自己创建计划仅按其他原授权 | 自己创建的新计划全部 `PUBLISHED` O（只读）；非自己创建按其他原授权 | 自己创建的新计划全部 `PUBLISHED` S（只读）；非自己创建按其他原授权 | 自己创建的新计划全部 `PUBLISHED` A（只读）；非自己创建按其他原授权 | plan admin 身份本身不增加非自己创建计划的结构读取/编辑；自己创建计划沿 creator 只读规则 |
| O owner | 其关系覆盖的计划卡 | 计划 shell + 通往自身 O 的最小祖先 | 自身 O 分支 | 自身 O 下被授权的 S | 自身 S 下被授权的 A | 仅既有 O 分支权限；不自动获得全量结构 |
| S owner | 其关系覆盖的计划卡 | 计划 shell + 通往自身 S 的最小祖先 | 通往自身 S 的最小 O | 自身 S 分支 | 自身 S 下被授权的 A | 仅既有 S 分支权限；不自动获得其他 O/S |
| A R/主导人 | 其关系覆盖的计划卡 | 计划 shell + 通往自身 A 的最小祖先 | 通往自身 A 的最小 O | 通往自身 A 的最小 S | 自身 A 分支 | 仅既有 A/C 权限；不自动获得上级编辑权 |
| collaborator | 被授予的计划卡 | 计划 shell + 最小祖先 | 授权的最小 O 分支 | 授权的最小 S 分支 | 授权的最小 A 分支 | 仅协同查看/操作范围；不自动获得编辑权 |
| unrelated tenant user | 不可见 | 不可见 | 不可见 | 不可见 | 不可见 | 无权限 |

“自己创建的新计划完整当前结构只读”只对该计划 creator（包括兼任 plan admin 的 creator）生效；它不授予编辑、确认或执行权限。creator 若同时是 BP、O/S/A 对象负责人，按原角色叠加编辑权限。plan admin 对非自己创建的既有计划不因角色获得结构读取或编辑，必须另有原对象授权。具有 O/S/A 关系的角色只获得最小祖先和自身授权分支，未授权兄弟分支不得出现在列表或读取结果。所有计划、O、S、A 深链均重新执行租户、计划、对象关系和当前权限校验。

### 4.3 权限判定要求

- 所有读取和写入都必须以服务端可信租户、当前用户、计划范围和对象可见性为准；URL 中的 planId、targetId、type 不是授权依据。
- 新建完整计划结果先对 creator 提供该计划 shell 和完整当前结构只读权限；BP、plan admin 及其他用户仍按各自既有授权计算。creator 只有同时具备原有 BP/对象负责人角色时才获得对应编辑能力；新增一级 O 对目标计划授权用户和按既有 O/S/A 关系获得可见性的用户生效。
- 无权用户不能通过左栏、深链、刷新、日志或回读接口枚举新对象；对象不存在和无权访问使用安全一致的提示。
- 日志入口继续遵循既有审计查看权限；日志中显示技术 ID 不能突破租户或对象范围。

## 5. 总体信息架构

### 5.1 桌面端页面结构

1. 顶栏：当前计划、路径、全局操作。
2. 左侧战略导航栏：三个等高区域，分别为当前层目标 O、所选目标的策略 S、所选策略的任务 A。
3. 中央内容区：当前选中的 O、S 或 A 的正式内容与既有编辑/查阅入口。
4. 右侧单一抽屉通道：上下文或变更日志二选一。
5. 原有计划列表、任务索引、目标导航、管理设置入口保持原位置和权限。

### 5.2 三段布局线框图（纯文本）

    ┌──────────────────────────────────────────────────────────────────────────────┐
    │ 顶栏：计划名称 / 周期 / 既有操作                                              │
    ├─────────────────────┬─────────────────────────────────┬──────────────────────┤
    │ 当前层目标 O  [数量] │ 中央：当前选中对象                 │ 右侧单一抽屉           │
    │ ─────────────────── │ 类型标签  标题                    │ ┌──────────────────┐ │
    │ O 类型标签  标题     │ 所属关系：计划 / 目标 / 策略        │ │ 上下文 或 日志    │ │
    │ O 类型标签  标题     │ 正式内容、指标、既有编辑入口        │ │ 同宽、同遮罩      │ │
    │ （本段独立滚动）      │                                   │ │ 同滚动、同关闭    │ │
    ├─────────────────────┤                                   │ └──────────────────┘ │
    │ 所选目标的策略 S      │                                   │                      │
    │ [未选 O 时提示先选 O] │                                   │                      │
    │ S 类型标签  标题     │                                   │                      │
    │ S 类型标签  标题     │                                   │                      │
    │ （本段独立滚动）      │                                   │                      │
    ├─────────────────────┤                                   │                      │
    │ 所选策略的任务 A      │                                   │                      │
    │ [未选 S 时提示先选 S] │                                   │                      │
    │ A 类型标签  标题     │                                   │                      │
    │ A 类型标签  标题     │                                   │                      │
    │ （仅 A；不显示下级 O） │                                   │                      │
    └─────────────────────┴─────────────────────────────────┴──────────────────────┘

### 5.3 左栏布局规则

- 左栏内容区必须使用 `display: grid; grid-template-rows: repeat(3, minmax(0, 1fr));` 或等效的三等分布局。测试视口固定为 1440×900 和 1280×800；三段可用高度差不得超过 2px（仅允许边框取整误差）。
- 每段必须设置 `min-height: 0`，列表容器独立 `overflow: auto`，并分别暴露可测的 `scrollHeight`、`clientHeight`、`scrollTop` 和 bounding height。列表内容增长只能在本段滚动。
- 每段标题栏固定在本段顶部，显示名称、数量和当前依赖对象；标题不随列表滚走。
- 任何一段为空、加载或报错时，只影响该段，不改变其他段的高度。
- 选择 O 后，S 段只读取该 O 的直接策略；选择 S 后，A 段只读取该 S 的直接行动。
- A 段不显示下级 O、承接关系、未确认关系或其他策略下的 A。下级 O 仍按既有承接/目标导航路径查看。
- 视觉层级使用 O/S/A 类型标签、缩进、连接线、标题和所属关系；不使用层级展示码。
- 1280px 及以上桌面宽度不得出现横向滚动；标题过长使用两行截断并可通过详情查看完整内容。

### 5.4 中央内容区规则

- 内容区沿用既有 O/S/A 内容和编辑权限，当前选择 A 后展示 A/RTC 详情。可复用现有 ActionInspector 的字段和展示内容，但 A 详情必须迁出抽屉语义，成为中央内容区的正式页面状态。
- 点击 A 只更新 A 的深链和选中态，不自动打开上下文；右侧抽屉保持关闭。用户点击“查阅上下文”后才打开上下文抽屉。
- A 路由沿用现有 `/strategic-content/plans/{planId}?targetType=A&targetId={actionId}&navSchemaVersion=1&expandMode=target_only`，必须保留入口传入且经允许集合校验的 `entrySource`、`navigationId`；禁止新增 `/plans/:plan/...` 或其他平行 A 路由。URL 中的 opaque ID 只用于定位和鉴权输入，不渲染成业务文案。
- A 详情面包屑显示“计划 / O 标题 / S 标题 / A 标题”等业务标题；“返回所属 S”仍使用同一路由，将 `targetType=S`、`targetId={strategyId}`，并保留合法 `entrySource`、`navigationId`、`navSchemaVersion=1` 和 `expandMode=target_only`。返回不得退化为全局列表或泄露无权对象。
- 刷新或直接访问 A 深链时，按上述 URL 的 `planId`、`targetType`、`targetId` 从正式读取投影恢复计划、O、S、A 选择，重新执行权限校验；对象删除、租户切换或权限变化时安全回退到仍可见的计划 shell/列表。刷新必须恢复 A 中央详情，而不是只恢复左栏选中态。
- O、S、A 的标题区显示类型标签、标题、负责人、所属关系和既有状态；不显示 O1-1-1-1 等层级展示码。
- 业务正文、字段错误、空状态和权限提示都不得拼接层级展示码。
- 需要技术定位时，使用不可变对象 ID进入路由或日志，不把 ID转为业务标签。
- 路由导航必须沿用既有入口协议：保留入口提供且通过允许集合校验的 `entrySource`、`navigationId`；不得为 A 详情新增路径模板或将入口参数丢失。`navSchemaVersion=1`、`expandMode=target_only` 固定随 A/S 返回导航。

## 6. 详细功能需求

### FR-001 三级导航数据

战略内容页必须提供三段导航：

- O 段：当前计划中当前用户可见的根/当前层 O。
- S 段：所选 O 的直接 S，按既有 sortOrder 或服务端排序展示。
- A 段：所选 S 的直接 A，按既有 sortOrder 或服务端排序展示。

A 段不得混入下级 O、其他 S 的 A、未授权 A 或已删除/不可见对象。

### FR-002 三段均衡与独立滚动

左栏内容区采用 `repeat(3, minmax(0, 1fr))` 或等效三等分布局。桌面测试视口为 1440×900 和 1280×800；三段可用高度差 ≤2px（仅允许边框取整误差）。段标题固定，段内容独立滚动。每段分别测量 `scrollHeight`、`clientHeight`、`scrollTop` 和 bounding height；滚动一段不得改变另外两段的 `scrollTop` 或三段 bounding height。数据量从 0 增长到超过可视区时，只在本段出现滚动条。

### FR-003 O → S → A 选择联动

- 选择 O：立即把当前 O 设为该 O，清空当前 S 和 A；S 段进入加载并读取该 O 的直接 S；A 段显示“请选择策略”或等价空状态。
- 选择 S：立即把当前 S 设为该 S，清空当前 A；A 段进入加载并读取该 S 的直接 A。
- 选择 A：当前 A 设为该 A，中央内容区进入 A 详情；不改变已选 O/S。
- 上级对象切换、对象删除、对象变为不可见、租户或计划切换时，所有失效下级选择必须清理。
- 旧请求返回晚于新选择时不得覆盖新选择；必须通过请求序号、取消信号或等效机制丢弃过期结果。

### FR-004 A 详情落点

点击 A 的标题或明确的“查看详情”操作更新现有 A 路由 `/strategic-content/plans/{planId}?targetType=A&targetId={actionId}&navSchemaVersion=1&expandMode=target_only` 和选中态，在中央内容区进入 A/RTC 详情；必须保留并校验合法 `entrySource`、`navigationId`，不自动打开上下文，右侧抽屉保持关闭。详情使用不可变对象 ID 定位并重新执行权限检查，用户不得因为从左栏进入而获得额外编辑权限。面包屑显示所属计划、O、S 和 A 的业务标题；返回所属 S 时仍使用同一路由，将 `targetType=S&targetId={strategyId}`，并保留合法入口参数。刷新或直接访问深链时重新读取正式投影并恢复 A 中央详情和选中态，权限撤销、对象删除或租户不一致时安全回退到仍可见的计划 shell/列表。

### FR-005 三级导航状态

每段支持以下状态：

- 加载：显示本段专属加载占位，不阻塞其他段。
- 空状态：给出与依赖关系对应的操作提示。
- 无权/不可见：使用安全提示，不泄露对象是否存在。
- 读取失败：显示可重试操作；重试只刷新本段，不清空仍有效的上级选择。
- 正常：显示数量、类型标签和标题。

### FR-006 前台编码展示

所有用户可见前台均禁止显示 O1、S1-1、A1-1-1、O1-1-1-1 及同类层级展示码，范围包括 TopBar、搜索结果、左栏、中央内容区、上下文抽屉、任务索引、目标导航、创建向导、弹窗、toast、错误、tooltip、title、`aria-label`、`aria-describedby`、`aria-live` 和其他屏幕阅读器文本。唯一例外是对有权限用户开放的日志技术区、后台管理页和技术排查页。以下信息允许保留：

- 请求、路由、状态管理和数据关联中的不可变对象 ID；
- 后台审计、变更日志、错误追踪和技术排查中的 objectId、batchId、requestId；
- 日志技术信息中的稳定 ID或原有技术标识，但必须受日志查看权限、租户范围和最小权限保护。

稳定 opaque ID 可以出现在 URL、请求和内部状态中，但不得渲染成业务标签或错误文案；URL 地址栏、网络请求和服务端日志不属于 DOM/ARIA 扫描范围。屏幕阅读器可读取“目标、策略、行动”的类型和标题，但不得在可访问性属性或 live region 中补回长层级码。验收对已知 fixture 代码 `O1`、`S1-1`、`A1-1-1`、`O1-1-1-1` 扫描正文、`title`、`aria-label`、`aria-describedby`、`aria-live`、`placeholder`、tooltip、toast、dialog 和可访问性树；如 fixture 代码不在固定列表，测试先将代码注入展示字段再扫描。禁止使用会误伤自然文本的泛正则作为唯一判据；日志技术区单独验证权限和脱敏。

### FR-007 单一右侧抽屉通道

右侧抽屉只能处于以下一种状态：关闭、上下文、日志。上下文和日志必须共用同一容器宽度、遮罩、滚动区域、层级、焦点管理、Escape 关闭和点击遮罩关闭规则。

唯一业务事实源为 `drawerMode='closed'|'context'|'log'`、`drawerTarget` 和可选 `returnContext`。旧版本的上下文/日志布尔开关只允许在初始化迁移适配器中读取一次，映射完成后弃用，不得继续参与业务判断；若初始化时两个旧开关同时为 true，映射为 `drawerMode='context'` 并记录一次诊断事件。

- 从上下文打开日志：上下文被替换，日志成为当前抽屉内容。
- 日志顶部显示“返回上下文”，仅在日志由上下文进入，且 `logReturnContext` 仍绑定同一 tenant、plan 和 target、对象仍可见并通过新一轮权限检查时显示；点击后恢复同一个当前对象的上下文。
- 从全局日志入口直接打开时不记录返回上下文，也不显示“返回上下文”。
- 当前目标、计划或租户发生变化时立即关闭 context/log；权限被撤销时立即关闭抽屉并安全回退到仍可见的页面。无效的 `logReturnContext` 不显示返回按钮；日志安全关闭或回退后不得把旧对象内容留在抽屉中。
- 任意时刻不得渲染两个右侧面板或两个遮罩。
- 打开抽屉时焦点进入抽屉，关闭或替换后焦点按既有可访问性规则回到触发控件。

### FR-008 上下文内容

上下文抽屉继续展示当前 O/S/A 所需的上级信息、承接快照、关系、RTC 等既有内容，但展示结构改为：

- 类型标签 + 标题；
- 所属关系和视觉缩进；
- 必要的负责人、状态、计划时间和关系说明；
- 既有的“打开完整日志”入口。

上下文不显示层级展示码，不因为展示隐藏编码而删除业务关系或降低权限过滤。

### FR-009 日志内容

日志抽屉保留既有筛选、按对象查看和审计字段。对有日志权限的用户，授权审计日志可以展示业务字段前后值（包括标题、正文）以及对象类型、不可变 ID、批次、操作人、操作时间、来源和请求关联信息；沿用现有对象日志投影、最小权限和敏感字段脱敏规则。日志必须按当前租户、计划和日志查看权限过滤。

日志抽屉不得通过单独的第二遮罩或第二面板叠加上下文；日志是同一抽屉通道的一种内容模式。

### FR-010 完整计划正式保存

Flow A 最终提交必须：

1. 对表单字段和至少一个有效一级 O进行校验；
2. 在一个原子命令中直接创建正式计划和表单中的 O/G/S/M/A/R/T 结构，不先创建不可见的 DRAFT 计划或 CampaignDraft 业务实体；
3. 将新建的 O/G/S/M/A 及相关正式实体的 `publicationStatus` 设为 `PUBLISHED`；计划 `status` 可以保持现有 `DRAFT`，产品文案显示为“编制中”，但不得由计划工作流状态推导实体发布状态；
4. 在同一事务中写入审计/变更记录，并更新只读取 `PUBLISHED` 实体的正式读取投影；
5. 在服务端完成授权正式读取的 read-after-write；若提交人为新计划 creator，确认其可读取该计划 shell、完整当前 `PUBLISHED` 结构和首个一级 O（只读），同时不授予编辑/确认权限；只有以上业务对象、审计日志、正式读取投影和回读全部成功时才返回 success；
6. 返回统一成功字段 `planId`、`objectiveIds`、`firstObjectiveId`、`revisionNo`、创建实体 ID 集合、工作流状态和审计 `operationId`；success 响应不携带独立的可见性完成标志。

`campaignDraftStorage` 只能在提交前保存 schema v2 自动恢复快照。正式提交成功后，客户端先依据正式响应导航并选中结果，再尽力将快照标记为 `SUBMITTED` 或软删除，并写入 `submittedOperationId`、`submittedAt`；快照退休失败不阻止导航、不触发重新创建，页面提示本地清理失败并保留安全清理动作。

### FR-011 已有计划新增一级 O正式保存

Flow B 最终提交必须：

1. 校验当前用户对目标计划具有既有的 root-create 能力；
2. 在目标计划的正式数据源中直接创建一级 O及其表单中允许的 G/S/M/A/R/T；新建实体 `publicationStatus=PUBLISHED`；
3. 计划 `status` 仍可为 `DRAFT`（产品显示“编制中”），但正式读取投影按 `publicationStatus=PUBLISHED` 和权限读取，不从计划工作流状态推导实体不可见；
4. 在同一事务中写入审计日志、计划修订号和正式读取投影，并完成提交人的 read-after-write；
5. 只有全部步骤成功时才返回 success，返回统一字段 `planId`、`objectiveIds`、`firstObjectiveId`、`revisionNo`、创建实体 ID 集合和审计 `operationId`；success 响应不携带独立的可见性完成标志。

本轮不修改输入数量或既有目标创建权限。当前表单支持一次提交一个或多个一级 O；统一将 `objectiveIds` 中的第一个新 O作为默认落点。

### FR-012 保存成功后的去向

- 完整计划保存成功：自动进入新计划战略内容页，并默认选中第一个一级 O；左栏 O段立即包含该 O，S段按该 O刷新，A段处于等待选择 S的状态。
- 已有计划新增一级 O保存成功：回到原计划战略内容页，并自动选中新 O；左栏不要求用户手动刷新。
- 页面状态更新必须来自正式提交结果和授权回读，不得只在前端临时插入一个与服务端无关的对象；导航和默认选中必须先完成，快照退休属于后续尽力操作。
- 命令只有在正式回读完成后才会进入前端 success 分支并显示“已保存并已进入计划”；未达到回读门槛的命令不会进入 success。

### FR-013 按钮和提示文案

桌面端最终提交按钮固定为：

- Flow A：“保存并创建计划”
- Flow B：“保存并新增目标”

不再使用“保存草稿并创建计划”“保存 DRAFT 草稿”作为最终提交按钮。桌面端中途离开入口改为“退出，稍后继续”，由自动恢复快照保存输入；该入口不得使用“保存成功”文案，也不得创建正式对象。这样，用户界面中凡明确写有“保存并创建/保存并新增”的主操作，都对应正式结构写入。

### FR-014 保存失败与字段定位

- 每次失败响应必须使用 `issues[]`；每项为 `{code,message,details:{path,step,focusTarget?}}`。`details.path` 统一使用 JavaScript bracket form，例如 `objectives[0].ownerId`、`steps[2]`、`steps`，禁止另设同义路径字段。
- UI 必须显示全部 `issues[]`，按 `details.step`、`details.path` 稳定排序；第一个能映射到控件的 issue 才获得焦点。未挂载的步骤先切换到该步骤，再在下一帧执行聚焦。
- 字段或步骤错误必须停留当前流程并保留输入；无法映射的 issue 仍显示在顶部错误区，不跳转、不猜测控件。只有非字段错误才允许使用单一顶层 `error`，且不得与字段 issue 混用来隐藏错误。
- 权限失败、修订冲突、事务失败、审计日志写入失败、正式读取投影写入失败或 read-after-write 失败：不显示成功、不进入新计划/目标页面；服务端原子回滚，用户可用同一幂等键重试。
- 错误 UI 只显示安全 `requestReference`（若现有产品需要）；不得渲染 `operationId`。`operationId` 仅写入授权审计和支持排查记录。

### FR-015 幂等与重复提交

- 最终提交必须携带客户端生成且服务端验证的幂等键。
- 提交幂等键必须在第一次最终提交前写入浏览器恢复快照 v2 的 `submissionIdempotencyKey`，同时写入规范化请求的 `submissionRequestFingerprint`。页面刷新、15 秒超时、网络断开或应用重启后，必须从同一快照恢复原键；不得为同一快照生成第二个提交键。
- 旧 v1 快照没有提交键时，以 `tenantId + ownerId + flow + draftId + targetPlanId` 生成一次确定性键，先持久化升级为 v2，再允许发出最终命令。升级写入失败时禁止提交，避免产生无法安全重放的结果。
- 相同租户、操作人、操作类型、目标计划和幂等键的重试只能返回第一次提交结果，不得创建第二个计划、O、S 或 A。
- 同一幂等键的请求内容、目标计划、授权上下文或负责人集合不一致时，必须拒绝并提示上下文冲突。
- 用户在按钮禁用前快速双击、网络超时后重试、刷新后恢复重试，都必须命中同一幂等结果。

### FR-016 事务、租户和唯一 ID

- 计划、O/S/A、指标、承接关系、日志和正式读取投影必须在同一业务事务或等效的可证明一致性机制中完成；成功响应前必须完成 read-after-write。
- 所有对象 ID在租户边界内唯一且不可变；父子对象的 tenantId 和 planId必须一致。
- 失败事务不得留下可被正式页面读取的半批次对象。
- 归档计划仍按既有规则拒绝新增；跨租户 planId、objectId 或 grantId 必须 fail-closed。
- 结构可见性以权限和实体 `publicationStatus=PUBLISHED` 为准，不以 `plan.status` 过滤。计划卡、计划 shell、O/S/A/G/M 详情、左栏、计划内导航和计数都必须包含有权可读的 `PUBLISHED` 实体，即使计划 `status=DRAFT`。共识/确认/执行状态机、企业级已确认汇总、指标是否计入正式聚合仍可按 `plan.status` 或 metric validation 控制，但不得据此隐藏结构。

### FR-017 既有编辑权限回归

三级导航只是新的查找入口，不增加权限。通过 O/S/A 左栏、上下文、日志或保存后跳转进入编辑区域时，沿用既有权限计算；按钮可见性不能替代服务端鉴权。

### FR-018 移动端兼容

本轮只验收桌面端布局与交互。移动端不采用三段等高布局，但现有移动端不得因为统一状态或抽屉改造出现白屏、死循环、不可关闭遮罩或无法返回；移动端继续沿用当前仅保存恢复草稿并退出的规则，不在本轮开放桌面端正式提交按钮。

### FR-019 可观测性

产品埋点和技术 telemetry 只记录操作元数据，不记录正文或 PII。所有读取、切换、抽屉替换、提交、重试、回读和权限拒绝都必须能够关联到：

- tenantId、actorId的脱敏引用；
- planId和对象类型/不可变 ID；
- requestId、idempotencyKey 和 `operationId` 的单向安全摘要；`operationId` 原值只进入授权审计日志和支持排查，不渲染普通业务 UI；telemetry 只记录不可逆关联摘要；
- 页面入口、结果码、耗时、是否回放；
- 不记录目标标题、正文、负责人联系方式、个人敏感信息或未授权对象内容。

授权审计日志单独遵循现有对象日志投影、最小权限和敏感字段脱敏规则；具备日志权限的用户可以查看业务字段前后值（包括标题、正文）及必要技术 ID。审计日志内容不得回填到产品埋点、技术 telemetry 或普通业务界面。

### FR-020 历史“已保存但不可见”结果修复

上线前必须处理本问题已经产生的不可见结果，历史扫描只读取权威服务端/AppState，绝不扫描浏览器 `localStorage`、`sessionStorage` 或 `campaignDraftStorage`：

1. Flow A 候选唯一依据为权威 `CampaignDraft(type=PLAN,status=ACTIVE,lastIdempotencyKey,idempotencyActorId,idempotencyFingerprint,planId,ownerId,tenantId,lastSavedAt)`，且该记录只能由旧版最终 `createPlanDraft` 领域命令产生；浏览器快照不参与候选判定。
2. 候选必须能关联唯一的 `DRAFT` plan 和对应 `DRAFT` entities，且 plan、tenant、createdBy 一致；每个 entity 的 `effectiveVersionId`、`planId`、`createdBy` 必须与 CampaignDraft 的草稿 payload 指纹一一匹配；所有相关时间必须早于 `releaseCutoff`。任何关联不唯一、字段缺失、指纹不一致或时间越界都进入 `needs-review`。
3. Flow B 候选的领域事件字段统一为 `consensusInclusion=NOT_APPLICABLE`。该 `RevisionEvent.id` 就是 `sourceBatchId`；候选 ID 固定为 `tenantId:planId:RevisionEvent.id`，事件 `objectIds` 必须与 `batchId=RevisionEvent.id` 的权威 DRAFT entities 和日志一一对应。字段缺失、对象集合不一致、批次不唯一、跨租户或当前权限失效进入 `needs-review`。
4. Flow A 的 `sourceBatchId` 固定为权威 `CampaignDraft.id`，候选 ID 固定为 `tenantId:planId:CampaignDraft.id`。dry-run 必须输出 `dryRunId`、候选 `candidateHash`（候选 ID + `revisionNo` + `updatedAt`）、`releaseCutoff`、`migrationVersion`、`configVersion`、`expiresAt`、counts 和 reasons。执行请求必须携带这些绑定值，服务端重新计算 `candidateHash`；不一致、过期或配置变化时拒绝执行并要求重新 dry-run。
5. 迁移 ledger 唯一键固定为 `tenantId:planId:sourceBatchId:migrationVersion`。校验通过的完整计划及一级 O 保留原对象 ID、创建时间和历史日志；把正式实体 `publicationStatus` 幂等转换为 `PUBLISHED`，计划工作流 `status` 仍由原业务状态表示，不复制第二份计划或 O。
6. 后续修改判定为 `revisionNo` 或 `updatedAt` 超过 ledger 已提交的 `committedRevisionNo`/`committedAt`，或内容 hash 发生变化。只有未变化的记录可使用 `before` 快照反向恢复；已变化的记录只能采用保留审计的 forward fix（修正 publication/引用并追加审计），不得覆盖后续字段。
7. 迁移按 tenant + plan + sourceBatch 加锁；迁移负责人为发布运维与战略 BP，战略 BP 核对 dry-run 后才允许执行。每次转换、拒绝和 needs-review 结果都写入授权审计。

## 7. 选择联动状态机

### 7.1 状态

选择事实源只有当前路由的 `planId`、`targetType`、`targetId`。`targetType` 只能是 `O`、`S`、`A`；完整计划入口可暂时无 target，进入后按正式读取结果落到首个 O。页面从路由解析出 `currentObjectiveId`、`currentStrategyId`、`currentActionId` 并同步组件状态；这三个字段是派生值，禁止被业务动作独立写入，也禁止与路由形成冲突状态。

- `planId`：当前路由计划 ID
- `targetType`/`targetId`：当前 URL 目标事实；缺少 target 时为入口态
- `currentObjectiveId`、`currentStrategyId`、`currentActionId`：由路由和父子关系派生，只能通过导航更新 URL 后再同步
- `strategyLoadState`：idle、loading、ready、empty、forbidden、error
- `actionLoadState`：idle、loading、ready、empty、forbidden、error
- objectiveRequestSeq、strategyRequestSeq、actionRequestSeq 或等效过期请求标识

### 7.2 状态转移

    INIT
      ├─ 计划可见且 O 可读 ──> OBJECTIVE_READY
      └─ 计划不可见/无权 ──> SAFE_FORBIDDEN

    OBJECTIVE_READY
      ├─ SELECT_O(o) ──> O_SELECTED / S_LOADING / A_IDLE
      ├─ SELECT_O(不可见) ──> SAFE_FORBIDDEN
      └─ 切换计划 ──> INIT

    S_LOADING
      ├─ 响应仍匹配当前请求 ──> S_READY 或 S_EMPTY/S_FORBIDDEN/S_ERROR
      └─ 选择了新的 O ──> 丢弃旧响应，回到 S_LOADING

    S_READY
      ├─ SELECT_S(s) ──> S_SELECTED / A_LOADING
      ├─ 选择新的 O ──> O_SELECTED / S_LOADING / A_IDLE
      └─ S 被删除或不可见 ──> 清空 S/A，回到 O_SELECTED

    A_LOADING
      ├─ 响应仍匹配当前请求 ──> A_READY 或 A_EMPTY/A_FORBIDDEN/A_ERROR
      └─ 选择了新的 S ──> 丢弃旧响应，回到 A_LOADING

    A_READY
      ├─ SELECT_A(a) ──> ACTION_SELECTED / CENTRAL_A_DETAIL
      ├─ 选择新的 S ──> S_SELECTED / A_LOADING
      └─ 选择新的 O ──> O_SELECTED / S_LOADING / A_IDLE

### 7.3 联动不变量

1. `targetType`/`targetId` 是选择唯一事实；派生的 `currentObjectiveId`、`currentStrategyId`、`currentActionId` 必须可由当前 URL 和正式父子关系重算，不能独立写成冲突状态。
2. `currentStrategyId` 非空时必须属于 `currentObjectiveId` 的可见直接 S 集合；`currentActionId` 非空时必须属于 `currentStrategyId` 的可见直接 A 集合。
3. `planId`、`targetId` 和派生选择不能跨计划或跨租户；目标与 URL 不一致时以 URL 为准并重新读取。
4. 任何上级失效都必须先清理下级，再更新下一级列表。
5. 读取失败不得把旧计划或旧对象的 A 显示在新选择下。

## 8. 抽屉状态机

### 8.1 状态

    DRAWER_CLOSED
    DRAWER_CONTEXT
    DRAWER_LOG

业务状态唯一使用 `drawerMode='closed'|'context'|'log'`、`drawerTarget` 和可选 `returnContext`。快照至少包含 tenantId、planId、targetType、targetId 和打开来源；这些值只用于重新鉴权，不在业务界面渲染。

### 8.2 状态转移

    DRAWER_CLOSED
      ├─ OPEN_CONTEXT(target) ──> DRAWER_CONTEXT
      └─ OPEN_LOG(filter) ──> DRAWER_LOG（无返回上下文）

    DRAWER_CONTEXT
      ├─ OPEN_LOG(filter) ──> DRAWER_LOG（记录当前 tenant/plan/target 为返回上下文）
      ├─ CLOSE / ESC / MASK ──> DRAWER_CLOSED
      └─ 当前目标、计划或租户变化/权限撤销 ──> DRAWER_CLOSED（安全清理内容）

    DRAWER_LOG
      ├─ BACK_CONTEXT ──> DRAWER_CONTEXT（仅同 tenant/plan/target 且重新鉴权可见时）
      ├─ CLOSE / ESC / MASK ──> DRAWER_CLOSED
      ├─ 当前目标、计划或租户变化/权限撤销 ──> DRAWER_CLOSED（安全清理内容）
      └─ 切换日志筛选 ──> DRAWER_LOG（同一容器内更新，不改变返回快照）

返回快照失效、对象不可见或权限重查失败时，日志不显示“返回上下文”，并安全关闭或回退到当前仍可见的计划 shell。全局日志入口直接进入 `DRAWER_LOG`，没有返回快照和返回按钮。

### 8.3 抽屉不变量

- `drawerMode` 只能是 `closed`、`context` 或 `log`；不能同时表达两个模式。
- `drawerMode='context'` 或 `drawerMode='log'` 时必须存在同一容器的 `drawerTarget`；`drawerMode='closed'` 时必须清理目标内容。
- 屏幕上只能有一个 drawer panel 和一个 drawer mask。
- 上下文与日志使用同一宽度设计令牌；不得各自写死不同宽度。
- 点击 A 只更新中央详情和深链，右侧抽屉保持关闭；只有点击“查阅上下文”才可进入 `DRAWER_CONTEXT`。
- 目标、计划、租户变化或权限撤销必须关闭抽屉并清理旧内容。
- “返回上下文”只在同 tenant、同 plan、同 target 且通过最新可见性检查时显示；全局日志永不显示该按钮。
- 所有关闭动作都恢复触发控件焦点或页面安全焦点。

初始化迁移适配器只读取旧版本的 inspector/log drawer 组合一次：单一旧模式映射为相应 `drawerMode`，两个旧开关同时为 true 时安全映射为 `context` 并记录诊断；映射后旧字段弃用，不再参与业务判断。

## 9. 编码展示规则

| 场景 | 允许内容 | 禁止内容 |
| --- | --- | --- |
| TopBar、搜索结果 | 类型标签、标题、可见关系 | O1、S1-1、A1-1-1 等层级码或稳定技术 ID |
| 左栏 O/S/A | 类型标签、标题、负责人、状态、计数、所属关系 | O1、S1-1、A1-1-1 等长层级码 |
| 中央内容、任务索引、目标导航 | 类型标签、标题、面包屑关系、正文、字段状态 | 用层级码替代标题或把层级码拼入正文 |
| 上下文抽屉 | 类型标签、标题、视觉缩进、关系说明 | 层级码、技术 ID、未授权对象标识 |
| 创建向导、弹窗、toast、错误、tooltip、title、ARIA/live region | 安全说明、标题、类型和可操作动作 | 层级码、稳定技术 ID或由 ID 派生的业务文案 |
| URL/请求/内部状态 | 不可变对象 ID、计划 ID、请求参数 | 将 ID 当作用户标签或授权依据 |
| 授权日志技术区、后台管理/排查页 | objectId、batchId、requestId、不可变版本和必要的原有技术标识 | 向无日志权限用户展示，或把日志技术字段回填到业务 UI |
| 错误/无权/空状态 | 安全通用说明和可操作动作 | 通过错误文案泄露对象 ID、跨租户层级或隐藏结构 |

编码移除是展示层规则，不要求删除历史日志、技术字段或内部数据；所有用户可见面均必须执行该规则，日志技术区和后台页按权限单独隔离。

## 10. 创建保存数据流与时序

### 10.1 Flow A：完整战略计划

    用户填写表单
        │
        ├─ 自动恢复：编辑过程中写入 campaignDraftStorage 快照（非正式事实，不提示业务保存成功）
        │
        └─ 点击“保存并创建计划”
              │
              ├─ 前端校验步骤与至少一个有效一级 O
              ├─ 生成 idempotencyKey，携带当前版本/基线信息
              ├─ 服务端重新鉴权：租户、角色、组织、人员、周期、关系
              ├─ 一个原子命令直接创建正式计划和 O/G/S/M/A/R/T
              ├─ 新建 O/G/S/M/A 等实体 publicationStatus=PUBLISHED；plan.status 可为 DRAFT，产品显示“编制中”
              ├─ 同一事务写入审计日志、事件/版本和正式读取投影
              ├─ 在提交人的授权上下文完成 read-after-write
              │
              ├─ 任一步失败：整体回滚；停留当前步骤；以同一幂等键重试
              │
              └─ 成功：
                    ├─ 返回 planId、objectiveIds、firstObjectiveId、revisionNo、createdEntityIds、workflowStatus、operationId
                    ├─ 以 planId 和 targetType=O、targetId=firstObjectiveId 导航到现有战略内容路由
                    ├─ 先选中正式回读的 firstObjectiveId，再尽力将 v2 campaignDraftStorage 快照标记 SUBMITTED/软删除，写入 submittedOperationId、submittedAt
                    └─ 显示“已创建并进入计划”

### 10.2 Flow B：已有计划新增一级 O

    用户在已有计划填写一级 O
        │
        └─ 点击“保存并新增目标”
              │
              ├─ 前端校验并生成幂等键
              ├─ 服务端重新验证目标计划、租户、root-create权限和修订号
              ├─ 一个原子命令直接创建新 O及表单中允许的 G/S/M/A/R/T，publicationStatus=PUBLISHED
              ├─ 写入版本、审计和正式读取投影；plan.status 只保留工作流含义
              ├─ 在提交人的授权上下文完成 read-after-write
              │
              ├─ 任一步失败：原子回滚；停留当前步骤；保留输入并以同一幂等键重试
              │
              └─ 成功：
                    ├─ 返回 planId、objectiveIds、firstObjectiveId、revisionNo、createdEntityIds、operationId
                    ├─ 以 planId 和 targetType=O、targetId=firstObjectiveId 导航回原计划战略内容路由
                    ├─ 先选中正式回读的 firstObjectiveId，再尽力将 v2 campaignDraftStorage 快照标记 SUBMITTED/软删除，写入 submittedOperationId、submittedAt
                    └─ 显示“已新增目标并进入原计划”

### 10.3 提交失败、网络超时与本地快照退休

- 表单校验、权限校验、业务写入、审计写入、正式读取投影或 read-after-write 任一步失败：事务整体回滚，不返回 success；用户停留当前步骤，沿用同一幂等键安全重试。
- 客户端“提交中”只是内存请求态，不持久化、不进入业务状态机；最多持续 15 秒。超过 15 秒即结束该状态并显示“结果待核验”，用户重试必须复用原幂等键。
- 命令响应超时：客户端不得生成新的幂等键，不调用提交状态 API；再次提交原命令并复用同一幂等键，服务端返回原始最终 success 或原始失败/超时结果，最多产生一批正式对象。
- `operationId` 原值只允许存在于授权审计、支持排查以及浏览器快照的受控退休元数据 `submittedOperationId` 中，不渲染普通业务 UI；产品埋点/技术 telemetry 只记录单向安全摘要，错误 UI 只显示安全 `requestReference`（如产品已有该字段）。快照中的原值只用于证明该快照已对应正式结果，不得作为授权依据或发送到普通埋点。
- 正式读取因权限变化或对象不可见导致 read-after-write 失败：按事务失败处理，不向用户显示正文或跨租户信息；同一幂等键重试前必须重新鉴权。
- 正式提交已成功而 `campaignDraftStorage` 退休失败：先完成正式结果导航和默认选中，不得回到表单重新创建；页面保留正式结果并提示“正式结果已保存，本地恢复快照清理失败”，提供一次安全清理动作；后续重放仍返回原结果。

## 11. 数据与接口契约

以下是字段级契约，不规定服务端接口名称；字段语义和成功/失败边界是上线硬要求。

### 11.1 提交命令公共字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| tenantId | 服务端取得 | 不接受页面自由传入作为授权依据 |
| actorId | 服务端取得 | 来自可信会话 |
| operationType | 是 | CREATE_PLAN 或 ADD_ROOT_OBJECTIVE 等固定操作类型 |
| planId | Flow B必填；Flow A留空，由原子命令生成 | Flow B目标计划的不可变 ID；Flow A不接受预先创建的不可见计划 ID |
| idempotencyKey | 是 | 客户端生成，服务端绑定租户/操作者/目标/请求指纹 |
| expectedRevision | Flow B必填；Flow A为0或等效基线 | 乐观锁版本 |
| payload | 是 | 规范化的计划、O/G/S/M/A/R/T输入 |
| consensusInclusion | Flow B必填 | 固定为 `NOT_APPLICABLE`；不得使用其他字段或枚举 |
| requestId | 是 | 链路追踪 ID |
| source | 是 | 页面入口和操作来源，供审计使用；A 导航继续传递并校验合法 `entrySource`、`navigationId` |

### 11.2 成功结果公共字段

| 字段 | 说明 |
| --- | --- |
| operationId | 本次事务或提交操作的稳定引用；仅供受控客户端写入快照退休元数据及授权审计/支持排查，普通业务 UI 不渲染原值 |
| replayed | 是否返回已有幂等结果 |
| planId | 正式计划 ID |
| objectiveIds | 本次新建 O ID集合 |
| firstObjectiveId | 前端默认选中的第一个新 O |
| createdEntityIds | O/G/S/M/A及相关正式实体 ID集合，按类型分组 |
| revisionNo | 提交后的目标计划修订号 |
| workflowStatus | 计划内部工作流状态 |
| committedAt | 服务端提交时间 |

成功响应本身保证：业务对象、审计日志、正式读取投影均已完成，且提交人的 read-after-write 已成功。契约不定义独立的可见性完成标志或后台完成状态。

### 11.3 错误结果

错误结果契约固定为：

```ts
{
  issues: Array<{
    code: string;
    message: string;
    details: { path: string; step: number | string; focusTarget?: string };
  }>;
  error?: { code: string; message: string; requestReference?: string };
  retryable?: boolean;
  currentRevision?: number;
}
```

`issues[]` 每项必须包含 `{code,message,details:{path,step,focusTarget?}}`；`details.path` 统一使用 JavaScript bracket form，例如 `objectives[0].ownerId`、`steps[2]` 或 `steps`。所有 issue 都显示并按 step/path 排序，第一个可映射 issue 获得焦点；未挂载步骤先切 step，再在下一帧聚焦。没有任何可映射 issue 时仍在顶部显示全部错误，不跳错字段。单一顶层 `error` 只用于非字段错误。`operationId` 不进入错误 UI；如需支持排查只在授权审计记录中保存，UI 只显示安全 `requestReference`。

### 11.4 正式读取投影

正式战略内容投影必须能够按路由 `planId`、`targetType`、`targetId` 读取，并派生当前 O/S/A：

- 当前授权的计划和 O列表；
- 所选 O 的直接 S列表；
- 所选 S 的直接 A列表；
- 当前授权的 G/M 详情、计划卡、计划内导航和计数；
- 所属关系、排序、状态、负责人和正式版本；
- 读取时再次进行租户和对象权限过滤，且结构读取只返回有权可读的 `publicationStatus=PUBLISHED` 实体；不因 `plan.status=DRAFT` 隐藏计划卡、shell、O/S/A/G/M 详情、左栏、计划内导航或计数。

服务端返回给 A段的集合必须已限定为所选 S 的直接 A；前端不得从全量数组中自行拼出跨范围对象。

### 11.5 一致性与约束

- 幂等记录唯一键至少包含租户、操作人、操作类型和幂等键；请求指纹覆盖目标计划和规范化 payload。
- 审计日志、业务对象和正式读取投影写入同一事务或等效的可证明一致性机制；read-after-write 是 success 的提交门槛。
- 新对象 ID不可复用；父子对象的 tenantId、planId必须一致。
- `plan.status` 只表达计划工作流，产品显示 `DRAFT` 为“编制中”；O/G/S/M/A 等正式实体的 `publicationStatus` 单独表达发布状态，新最终保存统一为 `PUBLISHED`。共识/确认/执行状态机、企业级已确认汇总和指标正式聚合可按计划状态或 metric validation 过滤，但不得改变结构读取边界。
- 不新增持久化可见性状态字段；任何读取过滤都不得由 `plan.status===DRAFT` 推导实体不可见。

## 12. 空、加载、错误和无权状态

### 12.1 左栏分段状态文案

| 场景 | O段 | S段 | A段 |
| --- | --- | --- | --- |
| 未选择计划 | “请选择一个可见的战略计划” | “请先选择计划” | “请先选择计划” |
| 有计划未选 O | 显示 O列表 | “请先选择目标” | “请先选择策略” |
| 已选 O 无 S | 显示 O列表 | “该目标暂无可见策略” | “请先选择策略” |
| 已选 S 无 A | 显示 O列表 | 显示 S列表 | “该策略暂无行动任务” |
| 加载 | O列表骨架 | S列表骨架 | A列表骨架 |
| 无权/失效 | “当前范围不可见” | “当前目标不可见” | “当前策略不可见” |
| 读取失败 | “加载失败，重试” | “加载失败，重试” | “加载失败，重试” |

文案不包含对象 ID或层级展示码。

### 12.2 保存状态

- 校验中：按钮显示“正在校验”，禁止重复点击。
- 提交中：仅保留在客户端内存请求态，显示正在保存；不持久化、不进入业务状态机，15 秒后结束该状态并显示“结果待核验”。
- 结果待核验：保留表单输入和原幂等键；用户重试必须复用同一幂等键，不调用独立状态查询。
- 成功：仅在原子事务、审计、正式读取投影和 read-after-write 全部完成后进入正式结构。
- 失败：整体回滚，停留当前步骤，按 `issues[]` 定位全部问题；重试复用同一幂等键。
- 幂等回放：显示原始 success 或原始失败/超时结果，不创建新对象；`operationId` 只用于授权审计和支持排查，不显示普通业务 UI。
- 修订冲突：保留输入，要求用户重新读取或合并。

本地快照 schema v2 的字段至少为 `{id, status, payload, updatedAt, submissionIdempotencyKey, submissionRequestFingerprint, submittedOperationId?, submittedAt?}`，其中 `status` 只能是 `ACTIVE|SUBMITTED|ABANDONED|ARCHIVED`，`id` 即 `sourceDraftId`。`submissionIdempotencyKey` 在首次最终提交前持久化并在刷新/超时后原样复用；`submissionRequestFingerprint` 防止同键携带不同内容。旧 v1 快照迁移为 `ACTIVE`，按 FR-015 先生成并持久化确定性键后才可提交；快照退休失败不阻止成功后的导航和默认选中，成功后的重放仍复用同一幂等结果。

## 13. 埋点与日志

### 13.1 前端事件

事件名沿用现有埋点规范，至少覆盖：

- nav_section_view：属性 section=O/S/A、planScope、itemCount、loadState；
- nav_selection_change：属性 fromType、toType、hasValidParent、latencyMs；
- drawer_mode_change：属性 fromMode、toMode、returnContext；
- create_submit_start：属性 flow、step、requestId摘要；
- create_submit_result：属性 flow、resultCode、replayed、latencyMs、readAfterWriteVerified；其中只有值为 true 的 success 才能上报成功；
- create_readback_result：属性 flow、readbackCode、selectedTargetType、latencyMs；仅记录同步命令的回读结果，不表示后台任务；
- create_retry：属性 retryStage、operationId安全摘要、sameIdempotencyKey、safeToRetry；
- permission_denied：属性 operation、scopeType、safeCode。

事件不得记录标题、正文、手机号、邮箱、负责人联系方式、跨租户对象名称、层级展示码或未授权内容。技术 telemetry 同样遵守该限制；稳定 opaque ID只允许以安全摘要或请求关联值存在。

### 13.2 服务端/审计日志

授权审计日志正式写入至少记录：

- 对象类型与不可变 ID；
- 计划、租户、操作人和当时角色；
- 操作类型、操作批次、operationId、requestId；
- 修改前后允许审计的业务字段差异（包括标题、正文），按现有对象日志投影、最小权限和敏感字段脱敏规则处理；
- 幂等键安全摘要、是否回放；
- 服务端时间、版本和 `publicationStatus` 结果；
- 来源页面和失败原因。

审计日志与产品埋点/技术 telemetry 分开存储和授权；审计日志中的业务前后值和技术 ID不得回填普通用户界面或 telemetry。

## 14. 非功能需求

### 14.1 性能

性能验收记录浏览器版本、操作系统、硬件、网络条件和服务端版本；固定样本为 20 个 O、每个 O 20 个 S、每个 S 20 个 A，并在 1440×900 与 1280×800 视口分别执行。冷启动清空页面缓存后完整打开至少 100 次，暖启动同页切换 O/S 至少 100 次，报告持续窗口内 p95；任何实验单次验收至少 30 次：

- 冷启动首屏 O 列表可交互时间 ≤2 秒；
- 暖启动 S/A 段加载完成时间 ≤500 毫秒；网络读取场景 ≤1.5 秒；
- 最终同步提交到正式 read-after-write 完成时间 ≤2 秒；超过 15 秒客户端结束内存提交态并显示“结果待核验”，只有服务端最终完成后才能返回 success；
- 单段列表超过 200 项时使用分页、窗口化或等效渲染，不能因渲染全部节点阻塞中央内容区。

### 14.2 安全

- 所有服务端读写重新验证租户、计划、对象关系和权限。
- 正式可见性按授权投影计算；不通过前端隐藏或 CSS 作为安全措施。
- 日志技术字段只向有权用户提供。
- 错误、URL、埋点和浏览器存储不得泄露跨租户对象正文。
- 幂等和事务必须防止重复创建、半批次可见和跨租户污染。

### 14.3 可访问性

- O/S/A段和抽屉使用语义标题、列表、按钮和对话框角色。
- 选择状态可由键盘完成，焦点样式清晰，不能只依赖颜色。
- 抽屉打开后焦点进入抽屉；Escape、关闭按钮和遮罩均可关闭；日志返回上下文后焦点回到日志入口。
- 加载、错误、保存状态通过 aria-live 或等效方式通知；不把隐藏层级码放进可访问性文本。
- 长标题可读且不因截断失去完整信息，使用详情或标题提示补充。

### 14.4 兼容性

- 桌面端优先支持当前正式浏览器版本及前两个大版本，至少覆盖 Chromium、Safari 和 Edge 的现有桌面版本。
- 不引入新的横向滚动；1280px桌面宽度下左栏、中央、抽屉均可操作。
- 移动端现有路由、返回、遮罩关闭和草稿恢复保持可用。

## 15. 详细验收标准（Given / When / Then）

### 15.1 正常路径

**AC-001 三段可见**

- Given 用户打开一个有权访问且包含 O、S、A 的计划
- When 战略内容页完成加载
- Then 左侧依次显示“当前层目标 O”“所选目标的策略 S”“所选策略的任务 A”，三段标题固定且各自可滚动

**AC-002 O 选择刷新 S**

- Given 当前计划有两个 O，且两个 O下的 S集合不同
- When 用户选择 O甲
- Then S段只显示 O甲的直接 S，A段清空并提示先选择策略

**AC-003 S 选择刷新 A**

- Given O甲下有 S甲，S甲下有两个 A
- When 用户选择 S甲
- Then A段只显示 S甲的两个直接 A，中央内容仍显示 O/S关系，未自动混入下级 O

**AC-004 A 进入详情**

- Given A段显示行动 A甲且用户有该 A的查看权限
- When 用户点击 A甲标题或“查看详情”
- Then 中央内容区进入 A甲/RTC详情并更新现有路由 `/strategic-content/plans/{planId}?targetType=A&targetId={actionId}&navSchemaVersion=1&expandMode=target_only`，保留合法 `entrySource`/`navigationId`，使用正式对象数据，不刷新浏览器，右侧抽屉保持关闭，不改变既有编辑权限；用户点击“查阅上下文”后才打开上下文抽屉

**AC-004a A 刷新与返回 S**

- Given 用户当前 URL 的 `targetType=A`、`targetId=actionId` 与 `planId` 均仍可见
- When 用户刷新页面或点击面包屑返回所属 S
- Then 刷新恢复 A 中央详情；返回仍使用同一路由，将 `targetType=S`、`targetId=strategyId`，保留 `navSchemaVersion=1`、`expandMode=target_only` 及合法 `entrySource`/`navigationId`，不创建平行 `/plans/:plan/...` 路由

**AC-005 默认进入新完整计划**

- Given 用户有新建完整计划权限，且表单包含至少一个有效一级 O
- When 用户点击“保存并创建计划”且服务端完成业务对象、审计、正式读取投影和 read-after-write
- Then 服务端才返回 success，页面先按正式结果直接进入新计划战略内容页，O段出现新 O，自动选中第一个 O，S段和中央内容按该 O加载；该 creator 可读取新计划 shell 和完整当前结构但仅只读，计划可显示“编制中”，新建 O/G/S/M/A 的 `publicationStatus` 为 `PUBLISHED`

**AC-006 默认选中新一级 O**

- Given 用户对已有计划有新增一级 O权限
- When 用户点击“保存并新增目标”且服务端完成业务对象、审计、正式读取投影和 read-after-write
- Then 服务端才返回 success，页面回到原计划战略内容页，O段出现新 O并自动选中新 O，无需刷新；计划工作流状态不改变实体的 `PUBLISHED` 发布状态

### 15.2 布局与边界

**AC-007 三段独立滚动**

- Given 视口为 1440×900 或 1280×800，O段、S段、A段分别超过自己的可视高度
- When 用户测量三段 bounding height、`scrollHeight`、`clientHeight`、`scrollTop`，再滚动 A段
- Then 三段可用高度差 ≤2px（边框取整除外）；标题固定；只有 A段 `scrollTop` 变化，O段/S段 `scrollTop`、三段 bounding height 均不变

**AC-008 A段不展示下级 O**

- Given 所选 S存在本级 A和通过承接关系产生的下级 O
- When A段加载完成
- Then A段只显示本级 A；下级 O不出现在 A段，用户仍可通过既有关系或目标导航查看下级 O

**AC-009 空状态**

- Given 所选 S没有直接 A
- When A段读取成功
- Then A段显示“该策略暂无行动任务”或同义明确提示，不显示过期 A、不自动选择其他 S的 A

**AC-010 过期请求**

- Given 用户先选 O甲后快速选 O乙
- When O甲的 S响应晚于 O乙的 S响应返回
- Then 页面只显示 O乙的 S；O甲响应被丢弃，不覆盖当前选择

### 15.3 编码与抽屉

**AC-011 前台无长层级码**

- Given TopBar、搜索结果、左栏、中央、上下文、任务索引、目标导航、创建向导、弹窗、toast、错误、tooltip、title、ARIA/live region 显示 O/S/A内容
- When 测试读取正文、`title`、`aria-label`、`aria-describedby`、`aria-live`、`placeholder`、tooltip、toast、dialog 和可访问性树，并扫描已知 fixture 样本 O1、S1-1、A1-1-1、O1-1-1-1；URL 地址栏、网络请求和日志不纳入 DOM/ARIA 扫描
- Then 所有用户可见面均不出现层级展示码或稳定技术 ID；如需扫描其他代码，先将其注入已知展示字段，不使用会误伤自然文本的泛正则作为唯一判据；只有有权限的日志技术区、后台管理页和技术排查页可以显示必要技术字段

**AC-012 日志保留技术定位**

- Given 有日志查看权限的用户打开变更日志
- When 查看一条对象变更记录
- Then 日志可按现有对象日志投影显示授权业务字段前后值（包括标题、正文）、对象类型、不可变 ID和批次等技术字段；这些字段不回填左栏、中央或上下文，产品埋点和技术 telemetry 同批数据不含正文或 PII；无日志权限用户看不到上述日志内容

**AC-013 上下文到日志替换**

- Given 上下文抽屉已经打开
- When 用户点击“打开完整日志”
- Then 上下文面板关闭并由同一宽度的日志面板替换，屏幕只存在一个面板和一个遮罩

**AC-014 日志返回上下文**

- Given 日志由当前对象上下文打开
- When 当前 tenant、plan、target 仍一致且对象通过最新可见性检查，用户点击“返回上下文”
- Then 日志内容被同一抽屉内的上下文内容替换，当前对象不变，焦点返回日志入口；条件不满足时不显示返回按钮并安全关闭或回退

**AC-015 Escape和遮罩**

- Given 上下文或日志抽屉打开
- When 用户按 Escape、点击遮罩、切换当前目标/计划/租户或权限被撤销
- Then 抽屉关闭，页面不残留第二遮罩，旧内容被清理，焦点按可访问性规则恢复；目标变化不会在旧抽屉中继续显示新对象

### 15.4 错误、权限与一致性

**AC-016 字段校验失败**

- Given Flow A缺少 O标题或必填负责人
- When 用户点击“保存并创建计划”
- Then 返回 `issues[]` 中全部 `{code,message,details:{path,step,focusTarget?}}`，按 step/path 显示；第一个可映射字段获得焦点，未挂载步骤先切步再下一帧聚焦；无法映射的 issue 仍显示在顶部，不跳错字段，不创建计划，不显示成功提示

**AC-017 新建权限失败**

- Given 用户没有完整计划创建权限
- When 用户直接调用提交路径或访问新建深链
- Then 服务端拒绝，页面显示安全权限提示，不创建任何正式对象或日志批次

**AC-018 root-create权限失败**

- Given 用户只能查看已有计划，不能新增一级 O
- When 用户提交新增 O
- Then 服务端拒绝，原计划修订号不变，输入保留，页面不跳转

**AC-019 跨租户拒绝**

- Given 请求中的 planId属于其他租户
- When 用户提交或读取结果
- Then 服务端返回统一安全失败，不泄露目标计划名称、对象 ID或存在性

**AC-020 事务失败**

- Given 创建 O后业务对象、审计日志、正式读取投影或 read-after-write 任一步失败
- When 服务端完成原子命令处理
- Then 业务对象、日志批次和正式读取投影整体回滚，不返回 success，不持久化或进入业务状态机的“提交中”；页面停留当前步骤并允许使用同一幂等键重试，不出现半批次可见数据；非字段错误最多显示安全 `requestReference`，不显示 operationId

**AC-021 修订冲突**

- Given Flow B的目标计划在用户填写期间被其他人修改
- When 用户用旧 expectedRevision提交
- Then 返回修订冲突，保留用户输入，计划中不重复新增 O，页面提供重新读取/合并动作

### 15.5 刷新、重复提交和回读

**AC-022 保存后刷新**

- Given Flow A或 Flow B已收到正式成功结果并自动进入战略内容页
- When 用户刷新浏览器或通过深链再次进入
- Then 新计划/新 O仍在正式读取投影中可见，默认落点可根据 URL/会话恢复，不能依赖本地临时对象；计划 `status=DRAFT` 仅显示“编制中”，不把 `PUBLISHED` 实体过滤掉

**AC-023 快速双击**

- Given 用户在网络延迟下快速双击最终提交按钮
- When 两个请求到达服务端
- Then 只有一个正式对象批次和一个对应审计批次；第二次返回第一次的幂等结果

**AC-024 超时安全重试**

- Given 首次提交前，v2 恢复快照已持久化 `submissionIdempotencyKey` 和 `submissionRequestFingerprint`，随后响应超时且服务端可能已经完成
- When 用户直接重试，或刷新页面后从同一快照恢复并重试
- Then 客户端内存“提交中”最多持续 15 秒，随后显示“结果待核验”；客户端从快照复用原幂等键和相同请求指纹重放同步命令，不调用提交状态 API；服务端返回原最终 success 或原失败/超时结果，绝不生成新的提交批次。缺少或无法持久化提交键时禁止发出最终命令

**AC-025 本地恢复快照退休失败**

- Given 服务端已返回正式 success，但 `campaignDraftStorage` 快照标记 submitted/软删除失败
- When 页面处理成功结果
- Then 该提交仍判定为完成：页面先保持正式结果可见并完成导航和默认选中，不回到表单重新创建；提示本地恢复快照清理失败并提供一次安全清理动作，快照可保持 `ACTIVE` 以待清理，后续以同一幂等键重放仍返回原结果

### 15.6 回归与移动端

**AC-026 既有编辑权限**

- Given creator、BP、plan admin、O owner、S owner、A R、collaborator 和 unrelated tenant user 分别访问计划列表、计划 shell、O/S/A 分段、完整结构和各类深链
- When 页面加载、搜索、刷新或直接访问路由
- Then 新计划 creator 可读该自己创建计划的 shell 和完整当前结构但不自动编辑/确认；creator 若同时为 BP/对象负责人按原角色编辑；plan admin 对非自己创建的既有计划不因角色获得结构读取或编辑，只有其他原授权才可见；具有 O/S/A 关系者看到计划 shell 与最小祖先/自身分支；无关系普通用户不可见；所有深链重新鉴权，且进入详情后各角色仍只能编辑既有允许字段

**AC-027 C流程不变**

- Given A已有 C执行回传记录或审核中的记录
- When 用户通过 A详情进入 C流程
- Then C提交、确认、退回和重新打开行为与本轮前一致，C不成为 A拆解确认的新前置

**AC-028 移动端冒烟**

- Given 用户在移动端打开既有战略内容或新建向导
- When 打开、关闭、返回和保存草稿
- Then 不出现白屏、无法关闭的遮罩、路由死循环或输入丢失；桌面三级布局规则不强行压缩到移动端

### 15.7 历史不可见结果修复

**AC-029 历史完整计划恢复可见**

- Given 权威记录存在 `CampaignDraft(type=PLAN,status=ACTIVE,lastIdempotencyKey,idempotencyActorId,idempotencyFingerprint,planId,ownerId,tenantId,lastSavedAt)`，且只能追溯到旧版最终 `createPlanDraft` 领域命令；存在唯一同批次 DRAFT plan/entities，plan/tenant/createdBy 一致，entity `effectiveVersionId`/`planId`/`createdBy` 与草稿 payload 指纹一一匹配，且早于 `releaseCutoff`
- When migration dry-run 生成并绑定 `dryRunId`、`candidateHash`、`releaseCutoff`、`migrationVersion`、`configVersion`、`expiresAt`、counts/reasons，执行时携带且重算 hash 一致，并通过完整性、租户、权限、组织/人员和重复检查
- Then 原计划和对象保留原 ID、创建时间和历史日志，正式实体 `publicationStatus` 幂等转换为 `PUBLISHED`，首页出现该计划，进入后 creator 可只读看到完整当前结构和第一个 O，刷新后仍存在，且不生成第二份计划

**AC-030 历史一级 O 恢复可见**

- Given 权威 Flow B 记录的字段为 `consensusInclusion=NOT_APPLICABLE`，同批次 DRAFT 实体和日志存在且租户/计划关系一致，记录和对象时间早于 `releaseCutoff`
- When migration dry-run 通过目标计划、权限、组织/人员和重复检查后执行
- Then 原 O 保留原 ID并出现在对应计划的 O 段，关联 G/S/M/A 保持原关系，正式实体幂等转换为 `PUBLISHED`，刷新后仍存在，且计划修订与修复日志各只增加一次

**AC-031 仅恢复快照不被误发布**

- Given 用户只在浏览器 `campaignDraftStorage` 填写到中途，从未点击旧版最终主按钮，权威 AppState/服务端没有对应旧命令证据
- When 一次性修复任务只扫描权威 AppState/服务端记录
- Then 该恢复快照不进入候选，不进入正式结构，不出现在计划列表或 O 段，也不产生正式创建日志

**AC-032 历史记录不满足修复条件**

- Given Flow A/Flow B缺少任一规定权威证据，关联不唯一、字段缺失、payload 指纹不一致，或存在无效组织、失效负责人、跨租户引用、重复对象、当前权限失效、hash 不一致或 dry-run 过期
- When migration dry-run 或执行任务处理该记录
- Then 系统不发布、不删除原数据，输出 `needs-review` 和明确 reasons；执行拒绝并要求重新 dry-run，向原创建人或战略 BP提供可操作入口，且不泄露其他租户内容

**AC-033 迁移后续修改保护**

- Given ledger 已提交 `committedRevisionNo`/`committedAt`，候选之后的 `revisionNo`/`updatedAt` 已变化或内容 hash 已变化
- When 需要撤销误迁移
- Then 不使用 before 快照覆盖后续字段，只能执行带审计的 forward fix 修正 publication/引用；仅完全未变化的候选允许依据 before 快照反向恢复

**AC-034 Flow A 关键失败路径**

- Given Flow A 依次注入业务写入失败、审计写入失败、正式读取投影失败、read-after-write 失败、提交响应超时和提交前权限撤销
- When 用户提交或以原幂等键重试
- Then 每个失败场景都不产生可见半批次或孤立审计记录；服务端返回最终失败/超时，提交前权限撤销重新鉴权并拒绝；响应超时后 15 秒内存请求态结束为“结果待核验”，重试复用同一幂等键，若服务端已有结果则只返回原结果

**AC-035 幂等并发与持久化门禁**

- Given 同一 Flow A 命令被并发提交，且生产后端已写入正式数据
- When 两个请求同时到达并在服务端重启后再次读取
- Then 只产生一批正式对象和一批审计，重放返回相同 `objectiveIds`/`firstObjectiveId`/`revisionNo`；重启后仍可按正式查询回读计划、完整结构和首个 O。仅内存原型的单测不能替代该上线门禁

**AC-036 计划状态与结构读取边界**

- Given 计划 `status=DRAFT`，其中存在有权用户可见的 `PUBLISHED` O/G/S/M/A
- When 用户打开计划列表、计划 shell、左栏、详情、计划内导航、计数、共识/确认/执行汇总和指标聚合
- Then 列表、shell、左栏、详情、导航和计数包含这些实体；共识/确认/执行状态机、企业级已确认汇总和指标正式聚合可按既有计划状态/metric validation 继续控制，但不得隐藏结构

**AC-037 Flow B 关键失败路径**

- Given Flow B 依次注入业务写入失败、审计写入失败、正式读取投影失败、read-after-write 失败、提交响应超时和提交前 root-create 权限撤销
- When 用户提交或刷新后从 v2 快照恢复并使用原幂等键重试
- Then 每个失败场景都不产生可见半批次、孤立审计或重复 O；权限撤销重新鉴权并拒绝；超时重试返回原结果，并继续返回原 `objectiveIds`、`firstObjectiveId` 和 `revisionNo`

## 16. 测试矩阵

| 层级 | 场景 | 核心数据/角色 | 验证点 |
| --- | --- | --- | --- |
| 领域单元 | O/S/A直接子集计算 | 多 O、多 S、多 A、下级 O | A段只包含所选 S的直接 A |
| 领域单元 | 联动失效清理 | 删除、撤权、切计划、切租户 | 下级选择清空，无跨计划/跨租户残留 |
| 领域单元 | 同步创建事务 | 正常、业务写入失败、审计写入失败、正式读取投影失败、read-after-write失败 | 全部步骤原子回滚；未完成全链路不得返回 success；Flow A 每种失败均有断言 |
| 领域单元 | 状态模型 | plan.status=DRAFT；O/G/S/M/A/G/M publicationStatus=PUBLISHED | 结构列表、shell、详情、左栏、导航和计数只按权限+PUBLISHED；共识/确认/执行和正式聚合可按计划状态控制 |
| 领域单元 | 幂等 | 相同键、不同 payload、不同租户、重复请求 | 回放原结果、冲突拒绝、无重复对象或日志批次 |
| 领域单元 | 权限 | creator、BP、plan admin、O owner、S owner、A R、collaborator、unrelated tenant user | creator 对自己新计划完整当前结构只读；兼任 BP/负责人按原角色编辑；plan admin 对非自己创建既有计划不因角色获得结构读取/编辑 |
| 组件测试 | 三段布局 | 1440×900、1280×800；空、1项、超长列表 | `repeat(3,minmax(0,1fr))` 或等效；三段高度差 ≤2px；标题固定；各自 `scrollHeight/clientHeight/scrollTop` 独立 |
| 组件测试 | 加载与过期响应 | 快速 O/S切换 | 旧响应不覆盖新选择，失效下级清理 |
| 组件测试 | A详情落点 | 有权 A、无权 A、现有 A 路由、刷新、返回 S | A进入中央 A/RTC详情；刷新恢复 A；返回使用 targetType=S/strategyId；不自动打开上下文，每次重新鉴权 |
| 组件测试 | 单抽屉 | 上下文→日志→上下文、目标/计划/租户变化、撤权、ESC、旧组合迁移 | 仅 `drawerMode` 驱动一个面板/遮罩；双旧开关初始化映射为 context 并记诊断，之后弃用旧字段 |
| 组件测试 | 错误定位 | `details.path=objectives[0].ownerId`、`steps[2]`、`steps`、无法映射、多 issue | 全部 issue 按 step/path 展示；未挂载步骤先切步再下一帧聚焦；无法映射只显示顶部；无替代 path |
| 组件测试 | 前台禁码 | 已知 fixture `O1`、`S1-1`、`A1-1-1`、`O1-1-1-1`；正文/title/ARIA/placeholder/tooltip/toast/dialog | DOM/ARIA 全量无码；URL/请求不扫描；泛正则不能作为唯一判据；只有授权日志技术区/后台页允许必要技术字段 |
| 组件测试 | 日志与 telemetry | 有/无日志权限；标题/正文前后值；产品埋点和技术 telemetry | 授权审计日志按最小权限/脱敏显示业务前后值和技术 ID；telemetry 不含正文、标题、PII |
| 组件测试 | 本地快照语义 | v1/v2、ACTIVE/SUBMITTED/ABANDONED/ARCHIVED、退休成功/失败、刷新/超时 | v1先升级并持久化确定性提交键；v2保存 submissionIdempotencyKey/requestFingerprint；刷新/超时复用原键；id即sourceDraftId；成功先导航/选中再尽力退休；退休失败不阻止导航、不重建 |
| 集成测试 | Flow A 正常与失败 | 至少一个有效 O；业务/审计/投影/read-after-write失败；权限提交前撤销 | 原子创建正式计划和结构，实体 PUBLISHED；每类失败回滚且不 success，权限重查拒绝 |
| 集成测试 | Flow B 正常与失败 | 有 root-create 授权；目标计划可为 DRAFT 工作流；`consensusInclusion=NOT_APPLICABLE`；业务/审计/投影/read-after-write失败；权限提交前撤销 | 正常时创建 PUBLISHED 新 O并自动落点；失败整体回滚；撤权重新鉴权；字段无其他 inclusion 枚举 |
| 集成测试 | 刷新、深链与重启 | 正式对象已提交；现有 A路由；真实持久化后端重启 | 刷新/深链/重启仍可见，按正式读取投影恢复，不依赖浏览器临时对象；内存原型仅单测不算门禁 |
| 集成测试 | 网络超时重试 | 首次命令响应超时、服务端已完成/未完成、15秒客户端超时 | 复用同一幂等键重放；不调用提交状态 API、不生成新批次；结果待核验可重试 |
| 集成测试 | 幂等并发 | 同一命令并发、快速双击、同 key 不同 payload | 最多一批正式对象/审计；重放原 `objectiveIds`、`firstObjectiveId`、`revisionNo` |
| 集成测试 | 历史证据 dry-run | 真实 CampaignDraft 字段+唯一 DRAFT 批次+payload指纹；Flow B consensusInclusion；仅浏览器快照 | 输出 dryRunId/candidateHash/releaseCutoff/migrationVersion/configVersion/expiresAt/counts/reasons；缺失/不唯一进入 needs-review；执行重算 hash |
| 集成测试 | 迁移并发与 ledger | 同租户/计划/sourceBatch/migrationVersion 并发、重复执行 | ledger 唯一键 `tenantId:planId:sourceBatchId:migrationVersion`；最多一次转换和审计 |
| 集成测试 | 迁移回滚 | 无后续修改、已有后续正式修改、before快照 | 前者依据 before 快照反向恢复；后者 forward fix 不覆盖后续修改；全程幂等可追溯 |
| E2E桌面 | 1280/1440宽度 | 长标题、长列表、抽屉和 A详情 | 无横向滚动，三段等高，导航、A详情和抽屉可用 |
| E2E权限 | 跨租户/撤权/深链 | 同 ID、不可见对象、角色矩阵 | 不枚举、不泄露；撤权立即关闭抽屉并安全回退 |
| 可访问性 | 键盘与读屏 | Tab、Enter、Escape、ARIA/live region | 焦点闭环；无隐藏编码；标题和类型可读 |
| 性能 | 冷/暖启动固定样本 | 20×20×20；记录浏览器、OS、硬件、网络、服务端版本 | 每个固定实验窗口至少100次；p95持续窗口达标；单次验收至少30次 |
| 回归 | 现有命令和页面 | 任务索引、目标导航、C流程、日志权限 | 既有测试和生产门禁全通过，C流程语义不变 |
| 移动冒烟 | 既有移动路由 | 抽屉、返回、自动恢复快照 | 不白屏、不死循环、不丢输入；移动端不开放本轮桌面正式保存 |

自动化门禁至少执行：

    npm run typecheck
    npm run lint
    npm run test:domain
    npm run test:render
    npm run test:runtime
    npm run test:production

执行 npm run ci，并将失败用例关联到本文件的 FR/AC 编号。

## 17. 发布、迁移与回滚

### 17.1 发布前

1. 完成三级导航、统一抽屉和正式保存契约的单元、组件、集成及 E2E测试。
2. 按 FR-020 只从权威 AppState/服务端记录执行历史 dry-run；发布运维与战略 BP核对候选、证据和阻塞原因后，才建立迁移批次。
3. 在部署配置中设定 `releaseCutoff`，将值、配置版本和操作者写入审计；所有候选必须早于该时间点。
4. 验证 `campaignDraftStorage` v2 可恢复；v1 自动迁移为 `ACTIVE`；正式提交成功后先完成导航和默认选中，再尽力标记 `SUBMITTED`/软删除，并覆盖本地退休失败仍完成导航的路径。
5. 开启产品埋点、技术 telemetry 和授权审计日志，准备保存 success、read-after-write失败、幂等回放、重复创建、抽屉并存、权限拒绝和前台禁码检测仪表板；telemetry 不含正文或 PII。
6. 检查现有桌面、移动冒烟、A 深链、面包屑回退和权限撤销规则。

### 17.2 数据迁移

- 迁移只读权威 AppState 或服务端记录，不扫描浏览器 `localStorage`、`sessionStorage` 或 `campaignDraftStorage`；不重生成、不改写既有对象 ID和历史日志。
- 现有已发布/已确认正式对象按原投影读取；仅用于中断恢复且没有权威旧命令证据的快照继续作为恢复快照，不自动变成正式结果。
- Flow A 只接受权威 `CampaignDraft(type=PLAN,status=ACTIVE,lastIdempotencyKey,idempotencyActorId,idempotencyFingerprint,planId,ownerId,tenantId,lastSavedAt)`，且来源必须是旧版 `createPlanDraft` 领域命令；必须关联唯一 DRAFT plan/entities，plan/tenant/createdBy 一致，entity `effectiveVersionId`/`planId`/`createdBy` 与 payload 指纹一一匹配并早于 cutoff。
- Flow B 领域字段统一为 `consensusInclusion=NOT_APPLICABLE`；缺失、重复、跨租户、指纹不一致或当前权限失效均进入 `needs-review`。
- dry-run 输出并绑定 `dryRunId`、`candidateHash`（候选 ID+revisionNo+updatedAt）、`releaseCutoff`、`migrationVersion`、`configVersion`、`expiresAt`、counts/reasons；执行必须携带并重算 hash，一致性失败、过期或配置变化时拒绝并重跑。
- ledger 唯一键为 `tenantId:planId:sourceBatchId:migrationVersion`；执行按 tenant + plan + sourceBatch 加锁，保留完整 before 快照，valid record 幂等转为 `PUBLISHED`，不复制对象。
- 仅未超过 ledger `committedRevisionNo`/`committedAt` 且 hash 未变的记录允许 before 反向恢复；已变化记录只能 forward fix 修正 publication/引用并追加审计，不覆盖后续字段。
- 迁移负责人为发布运维与战略 BP；战略 BP核对 dry-run 后才允许执行。每次转换和 needs-review 结果都写入审计。
- 统一抽屉上线时，初始化适配器只读取旧的 inspector/log 开关一次并映射为 `drawerMode`；两个旧开关同时为 true 时映射为 `context` 并记录诊断，之后旧字段弃用，不能恢复双面板。

### 17.3 灰度与全量

1. 先对内部战略 BP和测试租户开启功能开关。
2. 性能 p95 必须在至少 100 次的持续窗口内达标；任一实验单次验收至少 30 次。
3. 任一以下暂停阈值命中即暂停灰度并回滚新增流量：重复创建 >0、跨租户/越权 >0、保存后不可见率 >0.5%、抽屉并存 >0、前台编码泄漏 >0。
4. 观察 24 小时：同步保存 success 率、read-after-write 失败、幂等回放、权限撤销、结构读取、快照退休失败和前台禁码检测。
5. 通过验收后扩大到所有桌面端用户。
6. 发布说明明确新按钮文案、保存后自动落点、15 秒“结果待核验”和日志返回上下文行为。

### 17.4 回滚

- UI 功能开关可回退到旧导航/抽屉界面，但不得删除已经成功写入的正式计划或 O。
- 发现数据一致性问题时，暂停相关新建写入，授权支持人员使用 operationId 原值、幂等记录和审计日志定位；普通 UI 只显示安全 request reference。修复后复用原幂等键重放原子命令，不重复创建。回退界面仍不得恢复双抽屉、前台层级码或 DRAFT 可见性过滤。
- 回滚不得使用物理删除或重置历史版本；所有修复保留可追溯记录。
- 统一抽屉回滚时，继续保证单面板/单遮罩，不能恢复可叠加状态。

## 18. 风险与依赖

| 风险/依赖 | 影响 | 控制措施 |
| --- | --- | --- |
| 当前 AppState 是内存原型 | 重启或刷新无法证明正式结果持久存在 | 生产交付前建立持久化命令、查询、事务、幂等、审计和正式读取投影能力 |
| 计划工作流 `DRAFT` 与实体发布状态混淆 | 编制中计划下的正式 O/S/A 被错误过滤 | 计划 `status` 只显示“编制中”；正式实体 `publicationStatus=PUBLISHED`，读取不使用 `plan.status` 推导 |
| 同步投影或 read-after-write 失败 | 不能安全返回 success | 业务对象、审计、正式读取投影和回读处于同一原子提交门；失败整体回滚，使用原幂等键重试 |
| 前端内存状态与真实服务不一致 | 本地成功但刷新丢失 | 提交必须写正式数据源，页面必须按正式读取投影恢复，不能把浏览器快照当事实 |
| 抽屉状态迁移不完整 | 旧状态造成双面板 | 单一 drawerMode初始化映射与自动化断言 |
| 长列表渲染开销 | 左栏卡顿 | 分页、窗口化或分批读取，监测 p95 |
| 权限撤销发生在页面停留期间 | 越权显示或保存 | 每次读取/写入重新鉴权，撤权后清空失效选择 |
| 日志技术 ID误回填业务 UI | 用户体验与泄漏风险 | 展示模型与审计模型分离，增加无长编码断言 |
| 本地快照退休失败 | 下次恢复可能重复提交 | 成功结果保持正式可见；快照标记失败并提供清理动作；后续重放复用原幂等键 |
| 历史迁移证据缺失或并发执行 | 误发布或重复转换 | dry-run 绑定候选 hash/版本/过期时间；tenant+plan+sourceBatch 加锁；ledger 唯一键 `tenantId:planId:sourceBatchId:migrationVersion`；缺证据进入 needs-review |
| 既有移动端共享状态被改坏 | 移动端回归 | 保留移动端分支，执行打开/关闭/返回/草稿冒烟 |
| 真实后端接口契约未对齐 | 集成失败 | 先锁字段级命令/结果/错误契约，再映射现有服务边界 |

### 18.1 上线硬依赖

当前代码基线的 AppState 是内存原型。生产上线必须具备以下持久化能力，并在集成测试中证明：

1. 持久化命令和正式查询，支持 plan、O/G/S/M/A/R/T、审计日志和正式读取投影；
2. 业务对象、审计日志、正式读取投影和 read-after-write 的原子事务或等效一致性机制；
3. 绑定租户、操作者、操作类型、目标和请求指纹的幂等记录，支持同键重放原结果；
4. 稳定 operationId 审计追踪、请求关联和安全摘要；前台提交中仅为不持久化的客户端内存请求态，15 秒后显示“结果待核验”；
5. 历史迁移 dry-run 绑定、tenant+plan+sourceBatch 锁、migration ledger 唯一键、before 快照、回滚/forward fix 和审计能力；
6. 面向角色矩阵的服务端授权查询与写入，所有深链重新鉴权。

仅完成前端模拟时，只能宣称交互和展示原型；不得宣称刷新后可见、正式发布、事务成功或历史迁移完成。

## 19. 已决策清单

以下决定已经确认，研发和测试按此执行：

1. 左侧使用三段：当前层 O、所选目标的策略 S、所选策略的任务 A。
2. A段只展示所选 S的直接行动任务，不展示下级 O。
3. 三段使用 `repeat(3,minmax(0,1fr))` 或等效等高布局；在 1440×900 和 1280×800 视口三段可用高度差 ≤2px，标题固定、内容独立滚动，互不挤压。
4. 选择 O刷新 S，选择 S刷新 A；上级切换清理失效下级；点击 A进入 A详情。
5. A点击只更新现有 `/strategic-content/plans/{planId}?targetType=A&targetId={actionId}&navSchemaVersion=1&expandMode=target_only` 深链、选中态和中央 A/RTC详情，保留合法 `entrySource`/`navigationId`，不新增平行 `/plans/:plan/...` 路由；不自动打开上下文，右侧抽屉仅在点击“查阅上下文”后打开；回 S 使用同一路由 `targetType=S&targetId={strategyId}`。
6. 上下文与日志使用同一个右侧抽屉通道，唯一事实源为 `drawerMode`、`drawerTarget`、可选 `returnContext`；日志替换上下文，不允许双抽屉叠加；旧布尔组合只在初始化映射一次，双 true 映射 context 并记诊断；返回上下文仅在同 tenant/plan/target 且仍可见时显示，全局日志不带返回按钮；目标、计划、租户变化或权限撤销立即关闭。
7. 左栏、中央、上下文、TopBar、搜索、任务索引、目标导航、创建向导、弹窗、toast、错误、tooltip、title、ARIA/live region 均不展示长层级编码；视觉层级用缩进、连接线、O/S/A类型标签、标题和所属关系表达。
8. 稳定 opaque ID只用于内部状态、URL/路由、请求、后台记录和授权日志技术区，不作为任何业务前台标签；URL/请求不属于 DOM/ARIA 扫描；已知 fixture 编码或注入展示字段后必须扫描正文、title、ARIA、placeholder、tooltip、toast、dialog；禁止泛正则误伤自然文本。
9. Flow A最终按钮文案为“保存并创建计划”；原子命令直接创建正式计划和结构，成功后进入新计划并默认选中第一个 O。
10. Flow B最终按钮文案为“保存并新增目标”；原子命令直接创建正式 O及结构，成功后返回原计划并自动选中新 O。
11. 最终命令只有在业务对象、审计日志、正式读取投影和 read-after-write 全部完成后才返回 success；失败整体回滚，重试复用同一幂等键；客户端提交中仅内存、最多15秒，之后显示“结果待核验”；不提供提交状态 API。
12. 计划 `status` 与实体 `publicationStatus` 解耦；计划 `DRAFT` 只显示“编制中”，结构可见性按权限+`PUBLISHED` 覆盖计划卡、shell、O/S/A/G/M详情、左栏、导航和计数；共识/确认/执行状态机与正式聚合可继续按计划状态/指标校验控制。
13. `campaignDraftStorage` 是浏览器自动恢复快照，schema v2 状态为 `ACTIVE|SUBMITTED|ABANDONED|ARCHIVED`，快照 id 即 `sourceDraftId`；首次最终提交前必须持久化 `submissionIdempotencyKey` 与 `submissionRequestFingerprint`，刷新和超时后原样复用；成功先导航和默认选中，再尽力退休并写 `submittedOperationId`/`submittedAt`，退休失败不触发重建且不阻止导航。
14. `operationId` 原值只允许进入授权审计、支持排查和受控快照退休元数据 `submittedOperationId`；普通 UI 不渲染，快照值不作为授权依据；产品埋点/技术 telemetry 只记录单向安全摘要，不记录正文、标题、PII；错误 UI 只显示安全 request reference（如需要）。
15. 错误协议固定为 `issues[]`，项为 `{code,message,details:{path,step,focusTarget?}}`，路径使用 JS bracket form；全部显示并按 step/path 排序，未挂载步骤先切步再下一帧聚焦，映射失败只显示顶部错误。
16. audience 矩阵固定覆盖 creator、BP、plan admin、O owner、S owner、A R、collaborator、unrelated tenant user；creator 对自己创建新计划完整当前结构只读；兼任 BP/负责人按原角色编辑；plan admin 对非自己创建既有计划不因角色获得结构读取/编辑；所有深链重新鉴权。
17. 历史迁移只扫描权威 AppState/服务端证据；Flow A须具备指定 CampaignDraft 字段、唯一 DRAFT plan/entities、payload 指纹及 cutoff，来源仅为旧 `createPlanDraft` 领域命令；Flow B统一 `consensusInclusion=NOT_APPLICABLE`；缺失/不唯一进入 needs-review。dry-run 绑定 hash/版本/过期时间，执行重算；ledger 唯一键、before 快照、幂等、反向恢复/forward fix 和负责人核对均为硬要求。
18. 当前 AppState 是内存原型；生产交付必须具备真实持久化命令/查询、事务、幂等、审计、正式读取投影和迁移 ledger，并通过重启 read-after-write 门禁。只做前端模拟不得宣称刷新后可见、正式发布、事务成功或迁移完成。
19. 不改变既有 O/S/A 编辑权限、拆解完成规则、C执行回传；移动端仍非本轮正式保存范围，只验收路由、抽屉关闭和自动恢复快照可用性。

本需求的产品选择均已确定，研发、测试、设计和发布以文中的行为、数据结果、安全边界和硬依赖为准。
