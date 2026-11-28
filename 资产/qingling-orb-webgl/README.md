# 清零球场景 · Three.js

## 本地启动

在解压后的项目根目录运行 `npm start`，打开 **http://127.0.0.1:4173**。需要 Node.js 18+、支持 WebGL 2 的浏览器，以及能访问 jsDelivr 的网络。项目固定使用 Three.js **0.180.0**，依赖由浏览器加载。也可以用 `python -m http.server 4173 --bind 127.0.0.1` 启动。静态部署时上传整个项目目录，保留相对路径。

## 文件用途

| 文件 | 用途 |
| --- | --- |
| `index.html` | 启动页面与 Three.js import map |
| `src/main.js` | 模型加载、场景切换、相机交互、循环播放 |
| `assets/manifest.json` | 模型唯一清单，记录文件名、主体节点和动画片段 |
| `assets/01-planet-ring-animated.glb` | 玻璃球、纱质砂带、星空、相机与灯光 |
| `assets/02-glass-bottle-static.glb` | 透明玻璃瓶、星空、相机与灯光 |
| `scripts/check-assets.mjs` | 核对文件、主体节点、玻璃透射和动画时长 |

## 给接手的智能体

1. 从 `index.html` 启动，资源入口固定为 `assets/manifest.json`。预览一次只加载一个完整 GLB，切换时释放上一个模型。
2. 清零球主体叫 `Planet_Sphere_Glass`，砂带叫 `Planet_Ring_Gauze`。把 `Ring Spin` 交给 `AnimationMixer` 无限循环，片段为 **7.5 秒一圈**，目标节点是 `Planet_Ring_Spin_Pivot`。
3. 玻璃瓶主体叫 `Bottle_Clear_Glass`，是静态模型。星空在两份 GLB 内都叫 `Starfield_Dome`，相机用各自的第一台。
4. 加新模型时，文件名用 ASCII 小写和连字符，放进 `assets/`，在清单中加一条记录。动画素材填写片段名称和秒数，静态素材填 `null`。相机焦点 `focus` 使用 glTF 的 Y 轴朝上坐标。
5. 改完运行 `npm run check`，然后在浏览器里检查切换模型、环带循环与玻璃透射。

本交付收录了当前可读取的两份已导出模型。
