# 清零球 ZeroSphere

把每天的饮食与运动，变成一颗可以触摸、可以观察、可以封存的物理玻璃球。

ZeroSphere 面向大学生：吃进去的糖、脂肪、蛋白质会以真实感的三维物体落进当天玻璃球，喝水改变液面高度，做运动时球内物质随之燃烧。每天 24:00，当天的球被封存为历史标本，随时可以拿出来旋转、回看。

> 2026 Qoder 校园创意大赛参赛作品 · 当前为本机可运行 MVP，尚未部署上线。

## 预览

| 今日玻璃球 | 饮食记录 |
| --- | --- |
| ![今日](docs/screenshots/01-today.png) | ![饮食](docs/screenshots/02-food-search.png) |

| 体感运动 | 历史球库 |
| --- | --- |
| ![运动](docs/screenshots/03-exercise.png) | ![历史](docs/screenshots/04-archive.png) |

## 核心体验

- **进食入球**：糖块、脂肪块、蛋白球、添加剂胶囊按营养量生成，真实落入球体；糖和脂肪有独立上限，超出后以"沉积"呈现。
- **喝水可视化**：每日饮水量直接反映为球内液面。
- **体感核销**：桌面端使用浏览器本地 MediaPipe Pose 识别动作并计数，提供空格键辅助模式；燃烧仅为近似游戏反馈，不宣称精确抵消热量。
- **24 点封存**：跨日后自动封存，当天球重置；历史以可旋转 3D 球库浏览，只保存成分数据与重建种子，而非精确物体坐标。
- **本地优先**：免登录即可完整使用，数据存于 IndexedDB；登录与跨设备同步是可选增强。
- **数据真实**：包装食品按条码查询 Open Food Facts，饮品与菜品按本地中文食物库的名称与份量查询，查不到的食物必须手动确认，不编造营养值。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19、React Router 6、TypeScript 5、Vite 7 |
| 3D / 物理 | Three.js r180（自建刚体模拟 + WebGL 渲染） |
| 姿态识别 | MediaPipe Tasks Vision（Pose Landmarker Lite，浏览器本地推理） |
| 条码扫描 | ZXing Browser |
| 本地存储 | IndexedDB（idb） |
| PWA | vite-plugin-pwa（离线可用、可安装） |
| 测试 | Vitest + Testing Library + fake-indexeddb、Playwright |
| 服务端 | 单个 `app` Edge Function（条码代理、账号同步），可选 Qoder Sites 数据库 |

## 快速开始

要求 Node.js ≥ 20.19（推荐 24 LTS）。

```bash
npm install
npm run dev
```

打开 `http://localhost:5173`。默认全部功能在本机运行；摄像头需要安全上下文，请使用 `localhost` 或 HTTPS。

如需体验条码查询、登录同步与云端删除，另开一个终端启动本地 fake Function：

```bash
npm run dev:api
# 监听 127.0.0.1:8000，Vite 已配置 /functions/v1/app、/__qoder_auth、/__local/ 代理
```

### 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器（5173） |
| `npm run dev:api` | 启动本地 fake Function（8000） |
| `npm run build` | 类型检查 + 生产构建（输出 `dist/`） |
| `npm run preview` | 预览生产构建（4174） |
| `npm run typecheck` | 仅运行 TypeScript 检查 |
| `npm test` | Vitest 单元测试 |
| `npm run test:function` | Function 路由测试 |
| `npm run test:e2e` | Playwright 端到端测试 |
| `npm run validate:foods` | 校验本地食物库来源与营养字段 |
| `npm run validate:migration` | 校验数据库迁移语句 |

## 项目结构

```text
├─ src/
│  ├─ domain/        # 营养、日期、档案、事件的纯函数领域逻辑
│  ├─ app/           # 全局状态与偏好设置
│  ├─ services/      # 每日、进食、运动、归档、同步、认证
│  ├─ data/          # IndexedDB 仓储与导出
│  ├─ components/    # 玻璃球舞台、历史球库、条码扫描、表单与 UI
│  ├─ pages/         # 今日、饮食、运动、历史、设置
│  └─ lib/           # 动作识别、小票渲染、音效、API 客户端
├─ functions/        # Edge Function：条码代理、同步、账号数据删除
├─ dev/              # 本地 fake Function 与内存运行时
├─ db/               # 数据库迁移与说明
├─ public/foods/     # 随应用分发的中文食物库及来源
├─ tests/e2e/        # Playwright 端到端用例
├─ openspec/         # 产品规格、设计与任务
└─ docs/             # 验收记录与截图
```

## 数据来源与许可

- **Open Food Facts**：仅按条码查询，ODbL 1.0 / DbCL 1.0，界面展示来源链接与许可。
- **本地中文食物库**：源自 USDA FoodData Central SR Legacy（CC0），逐条保留 FDC 记录与 HTTPS 来源，不使用估算值，详见 [SOURCES.txt](public/foods/SOURCES.txt)。
- **MediaPipe**：Apache 2.0，版本与模型说明见 [NOTICE](public/vendor/mediapipe/NOTICE.txt)。
- **Three.js**：MIT，见 [NOTICE](public/vendor/three/NOTICE.txt)。

## 测试与验收

当前本机结果（详见 [验收记录](docs/verification.md)）：

- 单元测试 61 项通过；Function 测试 14 项通过
- Playwright 28 通过 / 12 刻意跳过 / 0 失败（含布局、断网重开、跨日封存、同步冲突、键盘与读屏结构）
- `npm run build` 通过，PWA 预缓存 34 项

## 部署说明

- 前端为静态单页应用：`npm run build` 后将 `dist/` 发布到任意静态托管即可获得本地优先版本。
- 条码代理、Qoder 账号登录、跨设备同步与云端删除依赖具备 Functions 与 Database 能力的站点（单个 `app` Function + `function_backend` 数据库），浏览器不直连数据库。
- 摄像头功能在线上必须通过 HTTPS 访问；未部署时，本机档案、进食、饮水、运动与历史仍完全可用。

## 已知限制

- 运动燃烧是游戏化反馈，不是精确的热量抵消。
- 本地食物库为精选中文常见食物，未覆盖的条目需手动录入。
- 云端能力需付费站点资源；免费静态部署不提供同步。
- 真实手机摄像头计数、低端机 3D 帧率、线上登录与 Service Worker 行为尚待真机验收。

## License

[MIT](LICENSE) © 2026 chuzong886