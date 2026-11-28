# Design

## Context

项目为绿地工程，没有既有代码或主规格。产品目标见 `proposal.md`，行为契约见 `specs/daily-orb/spec.md`、`specs/food-intake/spec.md`、`specs/exercise-session/spec.md`、`specs/daily-archive/spec.md` 和 `specs/local-data-sync/spec.md`。

目标部署环境是 Qoder Sites。已核实的平台事实：

- 前端是静态输出，入口必须包含 `index.html`；单页应用发布时使用 `spa: true`。
- 后端只有一个逻辑名为 `app` 的 Edge Function，使用 `Deno.serve`，不提供 Express、SSR 或常驻 Node 服务。
- 浏览器通过同源 `/functions/v1/app` 访问 Function。
- 新项目持久化使用 `function_backend`：受控 PostgreSQL 子集、`accessPolicies: []`，业务隔离由 Function 根据可信站点身份完成。
- Qoder Sites Free 个人版只支持静态部署；Functions 与 Database 需要具备后端资源的付费站点能力。
- 设计预览可以显示前端，但不执行已发布 Functions；后端行为只能在发布后的站点验收。
- Sites Storage 可用但不是本项目依赖；视频和证明图片不上传。

## Goals / Non-Goals

**Goals:**

- 建立本地优先、可离线恢复的单页应用。
- 在不登录、无后端时完成建档、进食、饮水、运动和本地历史闭环。
- 用确定性规则把真实营养字段映射为玻璃球成分。
- 用本地中文食物库、Open Food Facts 代理和手动兜底控制成本与数据真实性。
- 用 MediaPipe 本地姿态估计实现真实动作计数。
- 用 Three.js 实现历史球库，并提供二维等价降级。
- 用单一 Edge Function 完成条码、身份、同步和账号数据删除，并符合 Qoder Sites 发布契约。

**Non-Goals:**

- 不实现独立账号、短信登录、微信登录、第三方 OAuth 或 AI 营养师。
- 不实现精确中餐照片识别、重量视觉估算或医疗诊断。
- 不实现社交、排行榜、连续打卡惩罚或热量债务。
- 不使用 Sites Storage、SSR、常驻服务、自定义域名或一键版本回滚。
- 不保存摄像头视频帧，不把运动燃烧表述为精确抵消。

## Decisions

### 1. 采用静态 SPA 加单一 Edge Function 的部署拓扑

```text
Qoder Site
├── 静态前端 dist/
│   ├── index.html
│   ├── assets/
│   ├── vendor/mediapipe/
│   └── foods/cn-foods.v1.json
└── Edge Function app
    ├── /api/health
    ├── /api/food/barcode/:code
    ├── /api/me
    ├── /api/sync/pull
    ├── /api/sync/apply
    └── /api/account/delete-data
```

浏览器只访问同源 `/functions/v1/app/...`。Function 路由解析同时兼容平台运行时物理前缀与逻辑前缀，不把前缀写死为单一形式。

发布输入：

```text
webDirectory: dist
spa: true
functionDirectory: functions
databaseAccess: read_write
schemaRef: 来自同一 projectId 的已验证数据库结构
secretNames: []
```

不申请 Storage。Open Food Facts 只读且无需 API Key，因此没有自定义 Secret。

**替代方案：** 独立 Node 服务、SSR 或浏览器直连数据库都超出 Sites 契约，不采用。

### 2. 前端使用 React、Vite、本地状态和小型路由

采用 React + Vite + TypeScript、CSS Modules 和设计令牌，不引入大型 UI 框架。

- 路由：`/`、`/food`、`/exercise`、`/archive`、`/settings`。
- 使用 `react-router-dom` 保持刷新和直达链接可用。
- 使用 `AppStore` 与 `useSyncExternalStore`，不引入 Redux。
- 页面局部状态负责表单、向导步骤、摄像头阶段和弹层；业务写入统一经 service 和 repository。
- Three.js、MediaPipe、ZXing 和 3D 详情按路由懒加载。
- 使用 `vite-plugin-pwa` 缓存构建后的应用外壳；不缓存 Function 响应、摄像头帧或私人导出。

### 3. 以本机事件日志为事实源

IndexedDB 数据库 `zerosphere` 版本 1，六个 Object Store：

| Store | Key | 作用 |
|---|---|---|
| `meta` | `string` | schema 版本、最后日期、同步关联、安装 ID |
| `profiles` | `'self'` | 身体档案与计算目标 |
| `events` | `id` | 摄入、饮水、运动和补充记录 |
| `days` | `YYYY-MM-DD` | 每日生命周期、重建种子、封存时间 |
| `snapshots` | `YYYY-MM-DD` | 不可变历史基础标本 |
| `outbox` | `operationId` | 待同步档案、事件和标本操作 |

核心实体：

- `Profile`：性别、年龄、身高、体重、BMR、饮水目标、糖/脂肪参考线和更新时间。
- `IntakeEvent`：食物、份量、营养快照、来源、可验证配料和确定性视觉组。
- `WaterEvent`：增加或修正的毫升数。
- `ExerciseEvent`：运动类型、摄像头次数、辅助次数、时长、估算消耗和消除物体 ID。
- `CorrectionEvent`：指向已封存日期、说明和新增补充内容；不修改原事件或快照。
- `DayMeta`：日期、种子、创建时间、封存时间。
- `DailySnapshot`：封存时的汇总、视觉基础组、事件 ID、种子和 schema 版本。

汇总由事件重算，`days` 不作为权威营养来源。每日写入事件、更新 `days` 和加入 outbox 使用一个 IndexedDB 事务。已封存快照不可直接更新；迟到补充记录按相同 `localDate` 追加，历史查询时叠加显示。

每个可视化物体 ID 由事件 ID、类别和序号确定性生成，例如 `<eventId>:sugar:1`，避免同步和重建产生重复物体。

### 4. 身体目标使用透明且可复算的公式

- 基础代谢使用 Mifflin-St Jeor。
- 饮水目标为体重 × 35 ml，四舍五入到 50 ml，限制在 1500–3500 ml。
- 以 BMR × 1.4 作为展示用每日能量估算。
- 糖参考线取能量估算的 10%，按 4 kcal/g 换算并取整到 5 g。
- 脂肪参考线取能量估算的 30%，按 9 kcal/g 换算并取整到 5 g。
- 所有值标注为参考估算，不构成医疗建议。
- 档案校验范围：年龄 13–99、身高 120–230 cm、体重 30–250 kg；非法字段分别提示。

修改档案后重新计算目标，不修改历史事件中的营养快照。

### 5. 营养可视化使用确定性规则

- 每 5 g 糖生成一个方糖。
- 每 5 g 脂肪生成一个黄油块。
- 每 5 g 蛋白质生成一个蛋白球。
- 未知字段不生成物体，也不能由热量反推。
- 添加剂只来自经过验证的配料表，每个可识别添加剂最多一个胶囊。
- 每类最多 40 个物体，总计最多 80 个。
- 超出上限时保留真实营养克数，并以聚合项显示剩余部分。
- 视觉位置由 `days.seed` 驱动，不把当前物理坐标写回快照。

### 6. 进食流程在动画完成后执行一次原子提交

进食向导状态：

```text
entry → querying → candidate → portion → anatomy → receipt → committing → success | error
```

1. 查询或手动录入，未知字段保持未知。
2. 用户确认候选和份量。
3. 解剖杯按确定性视觉组预览，点击物体显示换算依据。
4. 用户点击确认后展示热敏小票动画。
5. 小票动画完成时执行一次 IndexedDB 事务，写入事件、更新当日并加入 outbox。
6. 事务成功后播放入球反馈；失败时保留小票和草稿，允许用同一事件 ID 重试。
7. 关闭或中断小票动画不写记录；重复点击由提交锁阻止。

小票图片由本机 Canvas 生成并下载，不上传。

条码来源与扫描：

- 优先使用浏览器 `BarcodeDetector`，启动前用 `getSupportedFormats()` 过滤可用格式；不支持或构造失败时切换到 ZXing。
- 两条识别路径都通过约束请求后置摄像头（`facingMode: environment`），桌面端回退默认设备。
- 检测器逐帧异常或切换失败时立即进入备用路径，不静默重试到无限“扫描中”。
- 连续约 10 秒无有效条码时停止等待，提示未识别，并提供重试、键盘输入、图片识别和手动录入。
- 图片识别由 ZXing 在浏览器内解码用户选择的本地图片，图片不上传。
- 扫描失败始终保留手输条码、名称搜索和手动录入。
- 查询前通过 `/api/health` 或错误码判断后端是否可用；不可用时提示“当前站点未启用条码查询”，不把网络失败展示为扫码失败。
- 生产查询通过 Function 请求固定 Open Food Facts 地址，设置可识别 User-Agent、超时和响应大小上限。
- 成功结果缓存 7 天，未命中缓存 1 小时；缺失字段保持未知。
- 前端不保存第三方凭据，也不把第三方原始错误直接展示给用户。

本地食物库扩容：

- 数据源一为台湾卫福部食药署《食品营养成分资料集》，采用政府资料开放授权条款第 1 版，免费且每季更新；数据集地址为 `https://data.gov.tw/dataset/8543`。
- 数据源二为 Wang et al., Scientific Data《A dataset of 1,000 Sichuan and Cantonese cuisines with nutrition and cooking information》，仅使用 Figshare 数据集记录，许可为 CC BY 4.0（论文正文的 CC BY-NC-ND 不适用于数据集）；DOI 为 `https://doi.org/10.6084/m9.figshare.28457018`。
- 川粤菜导入读取川菜、粤菜各 500 行，按原表人份把整菜总热量、蛋白质和脂肪换算为每份值，`servingUnit` 为 `portion`、`servingAmount` 为 1；原表没有糖和整菜重量，因此糖与每 100 g 值保持 `null`，不推导、不补零。
- 台湾数据生成脚本把长表按食品 ID 透视，剥离“含皮、取样月份、品种”等样本限定词，用 OpenCC 做繁体到简体转换，按简化后的名称去重并合并别名。
- 原有 USDA 精编条目优先保留，不被同名台湾条目覆盖；每条新增条目都写入数据集地址、原始样品名或英文名、分类和来源类型。
- 本地库当前 2,883 条（67 USDA + 1,816 台湾 + 1,000 川粤菜）；每条提供热量、糖、脂肪和蛋白质字段，源数据缺失的值保持 `null`，`npm run validate:foods` 记录 1,808 个未知字段。
- 935 道川粤菜有可靠中文名，其余 65 道保留数据集英文名并追加中英文食材/做法关键词与拼音；构建前校验阈值提升到 1,000，并检查三类来源的域名与 DOI。
- 台湾和四川/广东数据都扩大参考覆盖，但不等于某所大陆高校食堂的实测值；无可靠来源的大陆菜名仍以精编条目和手动录入兜底。

本地关键词搜索：

- 查询先做 NFKC 归一化、去空白和大小写折叠，再按空格拆为多个词；多个词必须同时命中（AND），避免“豆腐 咖啡”把两类食物混在一起。
- 每个词依次匹配名称、别名、关键词（含中文食材/做法标签）、拼音全拼和拼音首字母；精确命中优先于前缀、子串、尾部多余字符和编辑距离容错。
- 例如“宫保鸡丁饭”通过尾部容错返回“宫保鸡丁”候选并标记为需确认，不自动当作精确结果；结果按匹配等级、匹配分、名称长度和中文排序，最多 12 条。
- 食物数组使用 `WeakMap` 缓存归一化索引，输入防抖 220 ms；在 2,883 条数据上单次查询约 6–16 ms。

### 7. 运动使用本地 MediaPipe 与独立动作状态机

- 使用 `@mediapipe/tasks-vision` 的 Pose Landmarker Lite。
- 模型和 WASM 放在 `public/vendor/mediapipe/`，不依赖运行时 CDN。
- 首次进入运动页再加载模型。
- 视频帧最多约 30 次/秒送入检测器，不上传。
- 关键点 visibility 低于 0.5 的帧不参与判定。
- 动作需要连续 2–3 帧稳定，且满足最短完成时间。
- 视频和骨架画布同时镜像显示，命中坐标一致。

三种状态机：

| 运动 | 进入动作 | 回到起点 | 最短一次 |
|---|---|---|---|
| 坐姿双手上举 | 双腕高于双肩，连续 3 帧 | 双腕回到肩线以下，连续 3 帧 | 500 ms |
| 原地深蹲 | 左右膝平均角度低于 110°，连续 2 帧 | 平均角度高于 160°，连续 2 帧 | 700 ms |
| 开合跳 | 双踝距离大于肩宽 1.35 倍且双腕高于双肩 | 双踝距离小于肩宽 0.9 倍 | 500 ms |

计数分别保存为 `camera` 和 `auxiliary`。空格键只增加辅助次数，不冒充摄像头识别。每次有效动作尝试消除一个可视物体；空球允许记录运动但不生成虚假消除。

展示消耗使用 MET × 体重 × 有效时长估算，明确标为近似值，不修改真实营养汇总。

页面隐藏、切换运动和结束会话都必须停止帧循环并释放视频轨道。

### 8. 历史使用一个 Three.js 场景与可降级球库

- 历史页面按月查询日期与快照。
- 使用一个 Three.js renderer 和 Canvas，避免每天创建独立 WebGL 上下文。
- 球库只同时渲染当前视窗内最多 7 颗球，其余日期通过滚动或分页复用渲染槽位。
- 选中日期后在同一场景显示详情球，成分使用 `InstancedMesh`。
- 支持拖动旋转、滚轮或双指缩放、raycast 选择和当前日期高亮。
- 使用快照种子和视觉基础组重建近似相同布局。
- 日期列表和完整时间线始终存在，作为读屏与无 WebGL 的等价内容。
- WebGL 初始化失败或上下文丢失时切换为静态球图和二维列表。
- 已封存日期只提供“新增补充记录”，不提供直接修改。

跨日时中间日期写入轻量 `days` 空记录，不生成空快照。空日期详情明确显示没有记录。

### 9. 每日封存由定时器和生命周期校验共同保证

应用启动、页面重新可见、窗口聚焦和本地日期变化时执行日期对账。

单个事务内：

1. 找出 `lastSeenLocalDate` 之后到当前日期的全部日期。
2. 对存在事件且尚未封存的旧日期生成不可变快照。
3. 为中间无记录日期写入轻量空日记录，不生成虚假食物或运动数据。
4. 创建当前日期元数据并更新 `lastSeenLocalDate`。

日期使用设备本地时区。定时器只负责即时触发，浏览器休眠或断网后的补封存由生命周期校验完成。封存事务失败时保留原状态并允许重试。

### 10. 后端使用一个 Function、显式路由和安全错误信封

成功响应：

```json
{ "ok": true, "data": {} }
```

错误响应：

```json
{
  "ok": false,
  "error": {
    "code": "safe_machine_code",
    "message": "用户可理解说明",
    "requestId": "uuid"
  }
}
```

接口：

| 方法与路径 | 登录 | 行为 |
|---|---|---|
| `GET /api/health` | 否 | 服务版本和依赖状态，不返回连接信息 |
| `GET /api/food/barcode/:code` | 否 | 查询 Open Food Facts，读缓存并标准化字段 |
| `GET /api/me` | 是 | 返回可信 Qoder 用户公开资料 |
| `GET /api/sync/pull` | 是 | 按日期窗口读取当前用户档案、事件和快照 |
| `POST /api/sync/apply` | 是 | 批量幂等写入档案、事件和快照 |
| `POST /api/account/delete-data` | 是 | 删除当前用户档案、事件和快照 |

规则：

- 只接受允许的 HTTP 方法；未知路由返回 404，错误方法返回 405。
- 请求体设置大小上限；JSON 类型、ID、日期、枚举、营养值和文本长度逐项校验。
- `POST` 批量最多 50 个操作，并按请求总大小提前切批。
- 条码必须是 8–14 位数字。
- 上游 Open Food Facts 只使用固定地址和字段白名单。
- 日志不记录饮食内容、视频信息、凭据、完整第三方响应或数据库原始错误。
- Function 使用相对导入和显式扩展名，不依赖 npm 安装、路径别名或项目 `src/`。

### 11. 云端数据只存四张业务表

迁移使用 `accessPolicies: []`，所有表仅由 Function 通过可信身份访问。

```sql
CREATE TABLE app.profiles (
  owner_id text PRIMARY KEY,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  last_operation_id text NOT NULL
);

CREATE TABLE app.events (
  owner_id text NOT NULL,
  id uuid NOT NULL,
  local_date text NOT NULL,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX events_owner_date_idx ON app.events (owner_id, local_date);

CREATE TABLE app.snapshots (
  owner_id text NOT NULL,
  local_date text NOT NULL,
  seed text NOT NULL,
  archived_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id, local_date)
);

CREATE TABLE app.food_barcode_cache (
  barcode text PRIMARY KEY,
  status text NOT NULL,
  payload jsonb,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX food_barcode_cache_expiry_idx ON app.food_barcode_cache (expires_at);
```

遵守平台限制：

- 日期使用 `text` 保存 `YYYY-MM-DD`。
- 不使用 `numeric`、数组、`varchar(n)`、CHECK、触发器或自定义函数。
- 每次迁移不超过 20 条语句。
- schema 变更采用 expand-and-contract，不同时破坏线上 Function。
- 浏览器不直连数据库。

### 12. 身份、拉取、推送和删除遵循 Sites 契约

身份：

- 浏览器使用同源 `GET /__qoder_auth/me` 获取当前账号公开信息。
- 需要登录时触发站点登录流程，并在成功后返回原页面。
- Function 使用 Worker 注入的站点上下文和 `requireUser` 获取可信用户 ID。
- 数据库查询一律附加服务端推导的 `owner_id`。
- 忽略浏览器提供的 owner ID、用户 ID、站点 ID 或租户头。

拉取：

- `GET /api/sync/pull` 首次返回当前用户档案、数据最早/最晚日期和最近一个日期窗口。
- 后续使用 `before=YYYY-MM-DD` 向过去翻页，每页覆盖最多 14 个本地日期。
- 事件和快照分别按 `owner_id` 与日期范围查询，单页有行数上限。
- 客户端按 `nextBefore` 循环到最早日期，并显示真实进度。
- 账号数据为空时返回合法空状态，不报故障。

推送：

- 每个 outbox 操作有稳定 `operationId`，每个事件与快照有稳定实体 ID 和内容哈希。
- 事件和快照相同 ID 相同哈希返回已应用；相同 ID 不同哈希返回冲突。
- 档案以 `updatedAt` 拒绝旧写入；相同更新时间和相同哈希为幂等，相同时间不同哈希为冲突。
- 一次请求可部分成功，逐项返回 `applied`、`already_applied`、`conflict`、`rejected`。
- 客户端按逐项结果更新 outbox，不把整批响应简单视为全成功。
- 网络结果未知时不自动重放；用户显式“检查并重试”后使用相同操作 ID 和完全相同内容对账。
- 云端写入已确认但后续拉取失败时，保留已确认状态，只重试读取。

合并：

- 事件按稳定 ID 并集合并，同日期不同事件全部保留。
- 快照按日期不可变合并；迟到补充事件叠加显示。
- 本地访客数据只有用户明确确认后才上传。
- 初次同步显示上传、重复、冲突和待重试数量。

删除：

- 需要登录和显式确认。
- 分别删除当前用户的 profile、events 和 snapshots。
- 不删除共享条码缓存。
- 部分失败返回已完成范围，不显示全部删除成功。
- 停用同步只解除本机与账号的同步关联，不宣称注销 Qoder 会话。

### 13. 条码缓存与上游保护

- 固定目标为 Open Food Facts 产品接口，不接受用户提供的上游 URL。
- 条码作为缓存键；成功 7 天，未命中 1 小时。
- 缓存跨用户共享，但不包含用户身份或私人饮食记录。
- 上游超时、限流、非 JSON、响应过大和字段异常均映射为安全错误码。
- 仅映射名称、品牌、每 100 g/ml 营养字段、配料文本、图片地址和来源 URL。
- 缺失营养字段返回 `unknown`，不填 0。
- 数据来源与 ODbL/数据库内容许可在食物详情和隐私/来源页面标注。
- 不在 MVP 中缓存或展示第三方大图，避免额外图片许可和体积问题。

### 14. 隐私、安全、离线与可访问性

- 摄像头只在 HTTPS 或 localhost 请求权限，退出一律停止轨道。
- 视频和关键点不上传；运动证明只包含会话摘要。
- 所有外部 JSON 在边界校验，用户文本由 React 转义。
- PWA 只缓存应用静态资源；Function、条码响应和私人导出不进入 Service Worker 缓存。
- IndexedDB 不可用时显示临时会话警告，不假装已持久化。
- 关键画布提供文本列表和键盘等价操作；焦点可见，状态消息使用礼貌播报。
- 遵循 `prefers-reduced-motion`，减少粒子、液体和火焰动画。
- 小票图片和运动证明由本机生成并下载。

## Architecture Overview

```text
React SPA
├── Today
│   ├── Profile onboarding
│   ├── Three.js orb scene (WebGL 3D physics)
│   ├── Liquid and component list
│   └── Water controls
├── Food
│   ├── Barcode / local search / manual
│   ├── Portion and anatomy
│   ├── Receipt and atomic commit
│   └── Food source details
├── Exercise
│   ├── Camera and MediaPipe
│   ├── Three rep state machines
│   ├── Burn feedback
│   └── Proof image
├── Archive
│   ├── Three.js orb gallery
│   ├── Timeline and corrections
│   └── Static 2D fallback
└── Settings
    ├── Profile and preferences
    ├── Optional Qoder sync
    ├── Export and delete
    └── Privacy and sources

Local repositories
├── IndexedDB stores
├── event-derived summaries
├── immutable snapshots
└── sync outbox

Qoder Sites backend
├── trusted site identity
├── barcode proxy and shared cache
├── owner-scoped pull/apply
└── owner data deletion
```

## Risks / Trade-offs

- **Open Food Facts 数据缺失或维护延迟** → 显示来源与未知字段，提供手动补充和短缓存。
- **条码识别存在跨浏览器差异** → 后置摄像头约束、格式能力探测、ZXing 自动降级、约 10 秒无进展提示、图片识别兜底，并在 Android/iOS 真机验收。
- **中文菜名覆盖仍有限** → 随应用发布台湾官方营养成分与 Scientific Data 川粤菜各 1,000 道，逐项保留来源与许可；数据集不含糖或整菜重量时保持未知，无来源条目不得进入正式库；大陆食堂菜仍以精编条目、关键词搜索和手动兜底。
- **MediaPipe 在弱光、远距离或遮挡下不稳定** → 置信度阈值、状态机、清晰取景提示、辅助计数和可退出路径。
- **Three.js 在低端手机性能不足** → 历史路由懒加载、单场景、可见球数限制、低像素比和二维降级。
- **浏览器休眠导致午夜未触发** → 定时器只负责即时触发，启动、可见性和聚焦时补对账。
- **同步增加复杂度** → 核心完全本地可用；同步只在用户显式启用后工作，并采用显式重试。
- **套餐无后端资源** → 静态版本仍可发布和使用核心能力；条码、同步和账号删除显示不可用。
- **Qoder 账号不是所有学生都有** → 跨设备同步作为可选增强；本机使用不要求账号。
- **可视化被误解为健康判决** → 明确成分可视化、参考估算和运动近似消耗，不使用羞辱性表达。

## Migration Plan

项目为绿地工程，无需迁移既有用户数据。

1. 建立静态工程、路由、设计系统和测试基线。
2. 建立领域模型、IndexedDB、每日生命周期和今日玻璃球。
3. 完成本地食物库、进食向导、条码代理和远程查询。
4. 完成 MediaPipe 运动、燃烧、证明和历史球库。
5. 完成设置、本地导出删除和隐私说明。
6. 准备静态 bootstrap 站点，确认后端资源后申请 Functions/Database。
7. 应用数据库迁移，发布完整 Function 与前端。
8. 用真实站点验收条码、登录、同步、隔离、删除和摄像头。
9. 确认访问范围后交付；公开访问需单独确认。

运行时回滚策略：

- 保留当前线上版本和数据库兼容结构。
- 前端或 Function 问题修复源后重新发布。
- 严重不可用时暂停站点；不承诺旧版本一键回滚。
- 关闭同步或条码服务不影响已加载本机核心功能。

## Open Questions

没有会影响规格、架构或任务拆分的未决问题。

以下事项不影响 MVP 行为：

- 最终中文品牌名和插图风格。
- Qoder 站点自动分配的最终地址。
- 本地食物库已确定采用 USDA 精编条目加台湾官方开放数据，具体条目以生成脚本和 `public/foods/SOURCES.txt` 为准。
- 当前账号的实际后端额度在发布阶段由站点资源状态确认。