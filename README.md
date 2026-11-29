# 清零球 ZeroSphere

把每天的饮食与运动，变成一颗可以触摸、可以观察、可以封存的物理玻璃球。

ZeroSphere 面向大学生：吃进去的糖、脂肪、蛋白质会以真实感的三维物体落进当天玻璃球，喝水改变液面高度，做运动时球内物质随之燃烧。每天 24:00，当天的球被封存为历史标本，随时可以拿出来旋转、回看。

> 2026 Qoder 校园创意大赛参赛作品 · 已发布至 Qoder Sites 公开站点：https://zerosphere-z7x8y574swz.qoder.zone

## 预览

| 今日玻璃球 | 饮食记录 |
| --- | --- |
| ![今日](docs/screenshots/15-today-current.png) | ![饮食](docs/screenshots/16-food-search-current.png) |

| 体感运动 | 历史时间线 |
| --- | --- |
| ![运动](docs/screenshots/17-exercise-camera-current.png) | ![历史](docs/screenshots/21-archive-timeline.png) |

| 红色燃烧球 |
| --- |
| ![燃烧球](docs/screenshots/11-exercise-burning.png) |

## 核心体验

- **进食入球**：糖块、脂肪块、蛋白球、添加剂胶囊按营养量生成，真实落入球体；糖和脂肪有独立上限，超出后以"沉积"呈现。
- **喝水可视化**：每日饮水量直接反映为球内液面。
- **体感核销**：桌面端使用浏览器本地 MediaPipe Pose 识别动作并计数，也支持空格键辅助模式。运动开始后，普通玻璃球在 1.35 秒内切换为红色燃烧球；每次动作按运动类型、体重、身高和动作节奏估算能量，再按糖 4、脂肪 9、蛋白质 4 kcal/g 换算成克数。成分连续缩小，不会动一下就消失整颗；添加剂不供能。部分燃烧克数会保存，跨次运动继续累计。结束运动时等待视觉缩小追上实际扣除，再动画恢复普通球；液面、成分位置与物理状态在切换中保持连续。燃烧是游戏化反馈，不宣称精确抵消热量。
- **24 点封存**：跨日后自动封存，当天球重置；历史以可旋转 3D 球库浏览，只保存成分数据与重建种子，而非精确物体坐标。
- **本地优先**：免登录即可完整使用，数据存于 IndexedDB；登录与跨设备同步是可选增强。
- **数据真实**：包装食品按条码查询 Open Food Facts，饮品与菜品按本地中文食物库的名称与份量查询，查不到的食物必须手动确认，不编造营养值。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19、React Router 6、TypeScript 5、Vite 7 |
| 3D / 物理 | Three.js r180（GLB 容器、自建刚体模拟、运行时材质与粒子特效） |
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
│  ├─ components/    # 条码扫描、回执、表单与通用 UI
│  ├─ pages/         # 今日、饮食、运动、历史、设置
│  ├─ scene/         # Three.js 全局画布、状态与响应式镜头
│  ├─ web3d/         # 球体物理、液体、连续燃烧、形态切换与后期
│  └─ lib/           # 动作识别、小票渲染、音效、API 客户端
├─ functions/        # Edge Function：条码代理、同步、账号数据删除
├─ dev/              # 本地 fake Function 与内存运行时
├─ db/               # 数据库迁移与说明
├─ public/foods/     # 随应用分发的中文食物库及来源
├─ public/models/    # 球体与成分 GLB
├─ public/vendor/    # MediaPipe、Three.js 运行时与许可
├─ tests/e2e/        # Playwright 端到端用例
├─ tests/functions/  # Edge Function 路由测试（不进入部署包）
├─ 资产/             # 早期 3D 原型与参考资产
├─ openspec/         # 产品规格、设计与任务
└─ docs/             # 验收记录与截图
```

## 3D 球体与燃烧

普通球和红色燃烧球共用同一个 GLB 容器，不重新加载或重建球内状态。燃烧形态由 `src/web3d/` 中的运行时材质、液体配色、环轨、粒子、辉光与动画共同组成：

- 形态切换持续 1.35 秒，在进度 84% 时切换为燃烧材质，避免动画结束后才突然变红。
- 每次动作能量按 `MET × 3.5 × 体重 ÷ 200 × 动作秒数 ÷ 60 × 身高 ÷ 170` 估算；坐姿上举、深蹲、开合跳分别按 4、3、1.6 秒/次计算。
- 能量按糖 4、脂肪 9、蛋白质 4 kcal/g 分配；添加剂为 0 kcal/g，不参与燃烧。
- 成分按能量顺序分配，视觉以 1.5 kcal/s 连续追赶；5 g 糖或蛋白球完全缩完约 13.3 秒，5 g 脂肪约 30 秒。
- 部分燃烧克数写入运动事件并参与当天汇总；刷新、切页或再次运动后按剩余克数重建，不会恢复成整颗。
- 火焰、余烬、沸腾气泡、液面波动与环轨加速同时响应当前燃烧强度。
- 运动结束或离开页面后，待视觉缩小追上实际扣除，再切回普通球；启动后立即取消也会保持普通球。
- 桌面端球体与运动面板左右分屏；手机端球体在上、控制区在下，页面不依赖滚动。

## 数据来源与许可

- **Open Food Facts**：仅按条码查询，ODbL 1.0 / DbCL 1.0，界面展示来源链接与许可。
- **本地中文食物库**：2,883 条，来自 USDA FoodData Central SR Legacy（CC0，67 条精编）、台湾卫福部食药署《食品营养成分资料集》（政府资料开放授权条款第 1 版，1,816 条）与 Scientific Data《1,000 Sichuan and Cantonese cuisines》（CC BY 4.0，1,000 条川粤菜）。台湾名已转简体并按名称去重；川粤菜按原表人份换算为每份营养，数据集没有糖和整菜重量时保持未知。逐条保留来源，详见 [SOURCES.txt](public/foods/SOURCES.txt)。
- **搜索**：支持名称、别名、中文食材/做法关键词、拼音全拼与首字母；多词按 AND 匹配，精确结果优先，并能容忍错字和尾部多余字符（如“宫保鸡丁饭”只给出需确认的候选）。
- **MediaPipe**：Apache 2.0，版本与模型说明见 [NOTICE](public/vendor/mediapipe/NOTICE.txt)。
- **Three.js**：MIT，见 [NOTICE](public/vendor/three/NOTICE.txt)。

## 测试与验收

当前本机结果（详见 [验收记录](docs/verification.md)）：

- Vitest 75 项通过（12 个文件，含 Function 路由 14 项、能量估算与连续燃烧状态机）
- Playwright 30 通过 / 12 刻意跳过 / 0 失败（含桌面与手机视口、断网重开、跨日封存、同步冲突、键盘与读屏结构）
- Chromium 实测红色球切换、两次深蹲仅消耗约 0.1 g、跨次运动累计、取消启动恢复与 390 px 无溢出
- `npm run build` 通过，PWA 预缓存 40 项（约 36.6 MiB）；首屏 JS 1,008.42 kB（gzip 281.34 kB）

## 部署说明

- 线上站点：https://zerosphere-z7x8y574swz.qoder.zone（Qoder Sites 公开站点，无需登录即可使用本地核心功能；账号同步需 Qoder 登录）。当前 Release 已验证 `published: true`，包含静态 SPA、单个 `app` Edge Function 与 `function_backend` 数据库。
- 数据库包含 `profiles`、`events`、`snapshots`、`food_barcode_cache` 四张表；Function 以 Qoder 身份隔离用户数据，浏览器不直连数据库。
- 前端为静态单页应用：`npm run build` 后将 `dist/` 发布到任意静态托管即可获得本地优先版本。
- 条码代理、Qoder 账号登录、跨设备同步与云端删除依赖 Functions 与 Database；纯静态部署下这些能力不可用，本机档案、进食、饮水、运动与历史仍可用。
- 部署包只包含 `dist/` 与 `functions/` 的 `index.ts`、`routes.mjs`；Function 测试位于 `tests/functions/`，不进入部署包。MediaPipe 的 `_module` WASM 变体不会被 `forVisionTasks` 加载，已从 `public/vendor` 移除。
- 摄像头功能在线上必须通过 HTTPS 访问。

## 已知限制

- 运动燃烧是游戏化反馈，不是精确的热量抵消。
- 本地食物库以台湾官方成分数据、Scientific Data 川粤菜和 USDA 精编条目为主，仍不等于某所大陆高校食堂的实测值；查不到时需手动录入。
- 云端能力需要站点具备 Functions 与 Database；纯静态免费部署不提供同步。
- 真实手机摄像头计数、低端机 3D 帧率、线上登录、同步、条码与 Service Worker 行为仍待已登录浏览器/真机验收。
- 首屏 JS 约 1 MB，包含 Three.js 与球体特效，构建会提示主 chunk 超过 500 kB。

## License

[MIT](LICENSE) © 2026 chuzong886