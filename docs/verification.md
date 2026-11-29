# 清零球验收记录（本机 + Qoder Sites）

记录时间：2026-11-28。本机结果来自生产构建与本地 fake Function；同日已将完整版本发布到 Qoder Sites 并设为公开站点，云端登录、同步与摄像头仍待在已登录浏览器/真机验收。

## 1. 实现环境

- Windows 10.0.26200（x64），Git Bash
- Node.js v24.22.1，npm 11.16.0
- TypeScript 5.9.3，Vite 7，React 19，Vitest 3
- Playwright 1.65.1，Chromium build 1255（Desktop Chrome 与 Pixel 7 模拟）
- MediaPipe Tasks Vision 0.10.22，Pose Landmarker Lite float16 bundle v1（随应用分发）
- Three.js r180：今日玻璃球（自建三维刚体模拟 + WebGL 渲染）、红色燃烧球与历史 3D 库共用；Matter.js 与 Canvas 2D 球已移除
- 本地运行：`npm run dev:api`（127.0.0.1:8000 fake Function）、`npm run dev`（5173）；生产预览当前使用 4174，因为本机 4173 被系统拒绝绑定（EACCES）
- 摄像头需要安全上下文：桌面用 `http://localhost:5173`；同一局域网手机预览需要自签 HTTPS 或隧道，仓库未内置证书，本次未在手机真机执行

## 2. 自动化校验结果

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test` | 12 个文件、75 个测试通过（含运动状态机 8 项、条码扫描组件 4 项、Function 路由 14 项、形态切换与连续燃烧） |
| `npm run test:function` | 14 个 Function 测试通过（已含在上一行的 75 项中） |
| `npm run validate:foods` | 2,883 项，1,808 个未知营养字段，通过 |
| `npm run validate:migration` | 6 条语句、4 张表、2 个索引，通过 |
| `npm run build` | 通过；PWA 预缓存 40 项，37,435.05 KiB（约 36.6 MiB）；首屏 JS 1,008.42 kB（gzip 281.34 kB） |
| `npx playwright test` | 30 通过、12 跳过（跳过均为“仅桌面验证一次”的刻意门控），0 失败 |
| 首页 3D 交互 | 无头 Chromium 实测：拖动成分可移动并释放，点击成分打开详情 Sheet；减少动效下静态渲染且点击可查看；禁用 WebGL 时显示回退说明，文本列表仍完整 |
| 燃烧球专项 | Chromium + SwiftShader 实测：普通球进入运动后切换红色燃烧球；两次深蹲只消耗约 0.1 g；跨次运动继续累计；结束或取消后恢复普通球；390×844 视口无横向或纵向溢出 |

Playwright 覆盖：建档、饮水、刷新、断网重开、手动食物、本地库查询、条码 fixture、辅助运动、跨日封存、历史不可变、导出与本机清空、404；本地 fake Function 的登录、合并、手动同步、云端导出、云端删除、停用、冲突确认、断网重试；390 px / 平板 / 横屏 / 桌面布局；跳过导航、Sheet 焦点陷阱与恢复、读屏结构、键盘操作、减少动效。

条码组件测试覆盖：后置摄像头约束与轨道释放、`getSupportedFormats()` 无可用格式时切换 ZXing、权限拒绝的可操作提示、本地图片解码且不上传。10 秒无进展提示与真机前后摄像头选择仍需真机验收。

本地搜索在 2,883 条数据上的脚本抽查：`宫保鸡丁饭` 约 7 ms 返回需确认的“宫保鸡丁”候选；`豆腐`、`mapodoufu`、`mpdf`、`川菜 豆腐` 均能命中；`豆腐 咖啡` 为空。

### 连续燃烧验收

- 普通球与燃烧球共用同一 GLB 和同一 `Experiment`，液面、成分、刚体状态在 1.35 秒切换中连续。
- 每次动作按 MET、体重、身高和动作节奏估算能量；65 kg、175 cm 用户深蹲约 0.293 kcal/次。
- 糖、脂肪、蛋白质分别按 4、9、4 kcal/g 换算；添加剂不供能。
- 视觉以 1.5 kcal/s 连续缩小，5 g 糖/蛋白球约 13.3 秒缩完，5 g 脂肪约 30 秒；多颗成分按顺序分配。
- 浏览器两次深蹲后显示已燃烧约 0.1 g，IndexedDB 中同一成分保留小于 5 g 的部分克数；再次运动后累计值增加，成分不会整颗消失。
- 结束运动等待视觉缩小追上实际扣除；启动后立即取消不会在切换动画结束后意外变红。
- 单元测试覆盖：非燃烧形态拒绝燃烧、跨成分能量分配、添加剂不燃烧、部分燃烧跨会话累计。
- 桌面 1280×800 与手机 390×844 均完成实测；手机文档尺寸等于视口尺寸，无滚动溢出。

![红色燃烧球](screenshots/11-exercise-burning.png)

## 3. 性能记录

以下为连续燃烧接入前的 Three.js 版本既有记录；接入后的功能与构建数据见上一节。

生产预览在 390×844、4 倍 CPU 降速、200 KB/s 下行与 150 ms 延迟下的三次冒烟结果（每次全新浏览器上下文）：

- 首屏到“建立身体基准”可见：2014–2028 ms（Three.js 进入首屏后比 Canvas 版本增加约 500 ms）
- 点击建档到今日页出现：774–785 ms
- 点击 +250 ml 到进度条更新：436–776 ms
- 打开历史页到标题可见：1037–1091 ms
- 今日球帧率：空球 62 fps；注入 80 个成分物体（展示上限）后 42–51 fps
- 说明：无头 Chromium 使用 SwiftShader 软件 WebGL，且同时叠加 4 倍 CPU 降速，以上帧率是下限；真实 GPU 手机尚未实测

分包与限制：

- 首屏 JS `index-*.js` 1,008.42 kB（gzip 281.34 kB），包含 React、路由、Three.js、今日 3D 物理球与燃烧特效；构建提示主 chunk 超过 500 kB。
- 历史页 `ArchivePage-*.js` 13.37 kB（gzip 5.27 kB），Three.js 与首页共享同一份入口代码，不再重复下载。
- MediaPipe loader `vision_bundle-*.js` 125.42 kB 与 ZXing `esm-*.js`（416.47 kB）均在交互时动态导入；设置页、运动页、进食页、历史页各自独立 chunk。
- 球内物体每类上限 40、总量 80；球体像素比上限 1.65。
- 物理固定步长 1/60 s，成分在球壁与彼此碰撞后进入睡眠；减少动效时同步预演到静止并只渲染单帧。
- IndexedDB 按日期与 outbox 状态建索引，历史按月读取，不做全表循环。

## 4. 安全与隐私检查

- 生产构建无 source map，无 `.env`、证书或测试夹具；`dist` 只含静态资源。
- Service Worker 的导航回退排除 `/functions/`、`/api/`、`/__qoder_auth/`、`/__local/`，私人响应不进入缓存；`sw.js` 中检索不到上述路径。
- 前端无 `dangerouslySetInnerHTML`/`innerHTML`；饮食、摄像头与账号信息不写日志，3D 资源加载失败只输出错误信息。
- 条码 Function 固定上游主机 `world.openfoodfacts.org`，只接受 8–14 位数字，限制方法与响应体大小。
- 本地食物 `sourceUrl` 强制 https，USDA 条目校验 `fdc.nal.usda.gov`；无来源条目不进入正式库。
- 摄像头画面只在浏览器内交给 MediaPipe，不上传；条码只上传数字。
- 前端不包含第三方 API key、数据库凭据或服务端 secret。

## 5. 来源与许可

- 本地食物库：`public/foods/SOURCES.txt`，USDA FoodData Central SR Legacy（CC0）、台湾卫福部食药署开放资料（政府资料开放授权条款第 1 版）与 Scientific Data 川粤菜数据集（CC BY 4.0，DOI `10.6084/m9.figshare.28457018`），逐项保留来源；川粤菜按人份换算，缺失糖与每 100 g 值保持未知，没有估算值。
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
- 已登录浏览器中的 Qoder 登录、云端同步/条码与 HTTPS 摄像头；对应 14.7、14.8 尚未完成。

站点已按大赛要求设为公开；如需改回私有或重新发布，先取得用户确认。

## 7. Qoder Sites 发布记录

- 2026-11-28：创建站点 `https://zerosphere-z7x8y574swz.qoder.zone`；静态 bootstrap 草稿 ready 且未发布。2026-11-29 按大赛要求设为公开，`access_mode: public`。
- 申请 `function_backend` 的 Functions 与 Database，应用四表迁移并刷新 schema；`profiles`、`events`、`snapshots`、`food_barcode_cache` 与两个索引均存在。
- 完整草稿包含 `dist/`、`functions/`、`databaseAccess: read_write`、`spa: true`；发布后 `published: true`，`app` Function 为 published/active。
- 首次完整包约 20.5 MB，上传在 45 秒超时；移除 `forVisionTasks` 不会加载的 `vision_wasm_module_internal.*` 后重建并发布成功。
- 公开后线上抽查：首页与 `/food` 深层路由返回 200；`/functions/v1/app/api/health` 返回数据库 `ok`；真实条码 `3017620422003` 命中 Nutella；未登录访问 `/api/me`、`/api/sync/pull` 返回 `login_required`，属账号接口的预期登录门禁。
- 已登录浏览器内的同步、账号导出/删除与 HTTPS 摄像头验收尚未执行。
- 部署包不包含 `.qoder.site` 本地绑定、`_qoder/`、测试夹具或 `.env`；`functions/` 仅保留 `index.ts` 与 `routes.mjs`，测试位于 `tests/functions/`。