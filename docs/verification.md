# 清零球验收记录（本机，未上线）

记录时间：2026-11-27。所有结果来自本机生产构建与本地 fake Function，未连接 Qoder 云端，未发布站点。

## 1. 实现环境

- Windows 10.0.26200（x64），Git Bash
- Node.js v24.18.0，npm 11.16.0（另一会话曾用 Node 24.22.1，均高于 Vite 7 最低要求）
- TypeScript 5.9.3，Vite 7，React 19，Vitest 3
- Playwright 1.65.1，Chromium build 1255（Desktop Chrome 与 Pixel 7 模拟）
- MediaPipe Tasks Vision 0.10.22，Pose Landmarker Lite float16 bundle v1（随应用分发）
- Three.js r180：今日玻璃球（自建三维刚体模拟 + WebGL 渲染）与历史 3D 库共用；Matter.js 与 Canvas 2D 球已移除
- 本地运行：`npm run dev:api`（127.0.0.1:8000 fake Function）、`npm run dev`（5173）；生产预览当前使用 4174，因为本机 4173 被系统拒绝绑定（EACCES）
- 摄像头需要安全上下文：桌面用 `http://localhost:5173`；同一局域网手机预览需要自签 HTTPS 或隧道，仓库未内置证书，本次未在手机真机执行

## 2. 自动化校验结果

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test` | 9 个文件、61 个测试通过（新增运动状态机 7 项） |
| `npm run test:function` | 14 个 Function 测试通过 |
| `npm run validate:foods` | 67 项，3 个未知营养字段，通过 |
| `npm run validate:migration` | 6 条语句、4 张表、2 个索引，通过 |
| `npm run build` | 通过；PWA 预缓存 34 项，约 40 MB |
| `npx playwright test` | 28 通过、12 跳过（跳过均为“仅桌面验证一次”的刻意门控），0 失败；首页换成 Three.js 3D 球后全量复跑仍为 28/12/0；键盘查询用例显式断言“查找”按钮获得焦点 |
| 首页 3D 交互 | 无头 Chromium 实测：拖动成分可移动并释放，点击成分打开详情 Sheet；减少动效下静态渲染且点击可查看；禁用 WebGL 时显示回退说明，文本列表仍完整 |

Playwright 覆盖：建档、饮水、刷新、断网重开、手动食物、本地库查询、条码 fixture、辅助运动、跨日封存、历史不可变、导出与本机清空、404；本地 fake Function 的登录、合并、手动同步、云端导出、云端删除、停用、冲突确认、断网重试；390 px / 平板 / 横屏 / 桌面布局；跳过导航、Sheet 焦点陷阱与恢复、读屏结构、键盘操作、减少动效。

## 3. 性能记录

生产预览在 390×844、4 倍 CPU 降速、200 KB/s 下行与 150 ms 延迟下的三次冒烟结果（每次全新浏览器上下文）：

- 首屏到“建立身体基准”可见：2014–2028 ms（Three.js 进入首屏后比 Canvas 版本增加约 500 ms）
- 点击建档到今日页出现：774–785 ms
- 点击 +250 ml 到进度条更新：436–776 ms
- 打开历史页到标题可见：1037–1091 ms
- 今日球帧率：空球 62 fps；注入 80 个成分物体（展示上限）后 42–51 fps
- 说明：无头 Chromium 使用 SwiftShader 软件 WebGL，且同时叠加 4 倍 CPU 降速，以上帧率是下限；真实 GPU 手机尚未实测

分包与限制：

- 首屏 JS `index-*.js` 815.95 kB（gzip 228.30 kB），包含 React、路由、Three.js 与今日 3D 物理球；这是“首页真 Web 3D”的直接代价（此前 Canvas 2D 版本为 398.78 kB / gzip 128.28 kB）。
- 历史页 `ArchivePage-*.js` 20.17 kB（gzip 8.19 kB），Three.js 与首页共享同一份入口代码，不再重复下载。
- MediaPipe loader `vision_bundle-*.js` 125.42 kB 与 ZXing `esm-*.js`（415.98 kB）均在交互时动态导入；设置页、运动页、进食页、历史页各自独立 chunk。
- 球内物体每类上限 40、总量 80；今日球像素比上限 1.8，历史库上限 1.8。
- 物理固定步长 1/60 s，成分在球壁与彼此碰撞后进入睡眠；减少动效时同步预演到静止并只渲染单帧。
- IndexedDB 按日期与 outbox 状态建索引，历史按月读取，不做全表循环。

## 4. 安全与隐私检查

- 生产构建无 source map，无 `.env`、证书或测试夹具；`dist` 只含静态资源。
- Service Worker 的导航回退排除 `/functions/`、`/api/`、`/__qoder_auth/`、`/__local/`，私人响应不进入缓存；`sw.js` 中检索不到上述路径。
- 前端无 `dangerouslySetInnerHTML`/`innerHTML`，无 `console` 输出；饮食、摄像头与账号信息不写日志。
- 条码 Function 固定上游主机 `world.openfoodfacts.org`，只接受 8–14 位数字，限制方法与响应体大小。
- 本地食物 `sourceUrl` 强制 https，USDA 条目校验 `fdc.nal.usda.gov`；无来源条目不进入正式库。
- 摄像头画面只在浏览器内交给 MediaPipe，不上传；条码只上传数字。
- 前端不包含第三方 API key、数据库凭据或服务端 secret。

## 5. 来源与许可

- 本地食物库：`public/foods/SOURCES.txt`，USDA FoodData Central SR Legacy，CC0，逐项 FDC 记录；没有估算值。
- Open Food Facts：ODbL 1.0 / DbCL 1.0，来源链接与许可在界面显示；仅按条码查询。
- MediaPipe：`public/vendor/mediapipe/NOTICE.txt`，Apache 2.0，版本与模型 URL 已记录。
- Three.js r180：`public/vendor/three/NOTICE.txt`，MIT，随构建分发。
- 测试夹具：`dev/fake-off.ts` 的两个条码为合成数据，只在本地 fake Function 使用，不进入 `dist`。

## 6. 手动验收范围与未覆盖项

已完成（本机自动化/模拟）：

- Chromium 桌面与 Pixel 7 视口的布局、触摸、键盘、焦点、断网重开、跨日与 3D 历史。
- 生产构建与本地 fake Function 的完整同步链路与冲突恢复。

仍需真实设备确认（无法在 headless 环境代验）：

- 真实摄像头下的三种动作计数、权限拒绝文案、退出后视频轨道释放。
- 真实低端手机上的 3D 球体帧率与发热。
- 部署到 Qoder Sites 后的 HTTPS 摄像头、真实 Qoder 登录、云端数据库与 Service Worker 行为；对应任务组 14 保持未开始。

在这些项获得用户现场确认前，不发布、不公开、不分享站点。