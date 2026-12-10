# SkinGen 首次原样发布：目标与约束

发布源码固定为 `ade6dba5293d524ca2d4029d1c35fb5c6c32dbc1`。本报告只记录仓库配置及后续门槛，不是生产授权，也不记录任何已完成的检查或部署。

## 预览与生产目标

`README.md` 将当前实现定义为预览，明确它不是生产部署、域名绑定或上线许可；预览 Worker 为 `skingen-preview`，`SITE_URL` 留空，支付关闭。`wrangler.toml` 的默认环境符合这一说明，同时另有显式的 `[env.production]`，因此不需要改仓库就能选择独立生产目标，但不能仅凭配置认定生产资源已就绪或已获上线授权。

| 配置（`wrangler.toml`） | 默认预览 | 显式生产 `--env production` |
| --- | --- | --- |
| Worker | `skingen-preview` | `skingen` |
| Worker 运行时 `SITE_URL` | 空；配置注释要求预览保持全站 noindex、不生成正式 canonical | `https://skingenerator.site`；该变量不负责绑定域名 |
| D1 `DB` | `skingen-preview` / `70d643fb-e6d7-4058-bf7b-c202967b6f39` | `skingen` / `99cbe5ba-fcba-416b-90cf-5c57ac7494a1` |
| R2 `BUCKET` | `skingen-preview` | `skingen` |
| Google OAuth 回调 | `https://skingen-preview.yanweijie2781.workers.dev/api/auth/google/callback` | `https://skingenerator.site/api/auth/google/callback` |
| `PAYMENTS_CLOSED` | `true` | `true` |

两个目标均配置了 Cloudflare 账号 `08580c63d6ce3edd2f923ee05aa43eff`、Worker 入口 `worker/index.ts`、静态资源绑定 `ASSETS`（`./dist`，Worker 优先处理）、Workers AI 绑定 `AI` 和 D1 迁移目录 `migrations`。不得借用 Writey 的 D1 或 R2，不得把预览专用的 `PREVIEW_UNLIMITED_GEN_EMAILS` 带入生产。本次保持两端支付关闭，不启用预览测试结账或生产收款。

## 构建与发布入口

- `package.json`：`npm run build` 执行 TypeScript 检查、Vite 构建和预渲染；`npm run typecheck` 覆盖应用和 Worker 的 TypeScript 配置。`npm run preview` 只启动本地 Vite 静态预览；`npm run dev:worker` 构建后只对本地预览 D1 应用迁移并启动开发 Worker。两者都不是可访问的托管预览或生产发布。
- `package.json`：`npm run build:production` 为类型检查、Vite 构建和预渲染设置 `SITE_URL` 与 `VITE_SITE_URL` 为 `https://skingenerator.site`，但不会上传部署。`vite.config.ts` 使用 `public` 作为公共资源目录，输出到 `dist`，与 Wrangler 的静态资源配置一致。
- `wrangler.toml`：生产段注释指定 fat-PUT 或显式选择 Wrangler 生产环境（`wrangler deploy --env production`）。不得把不带环境参数的默认部署当作生产发布。仓库明确不在该文件中绑定自定义域名。

## 待提供或确认的外部条件

- **待提供：** 对账号及 `skingen` 目标的明确生产授权、具备所需权限的部署身份，以及负责确认上线的人员。预览可用或自动上线请求不替代这项授权。
- **待确认：** `skingenerator.site` 的正式地址、域名控制权、Cloudflare 路由或自定义域绑定、DNS 与 TLS 已就绪，并且流量指向 `skingen` 而非 `skingen-preview`。预览地址也须以运行时实际分配和验证的地址为准，不能只凭 OAuth 回调推定它可访问。
- **待确认：** 两环境各自的 D1、R2 与 Workers AI 绑定在目标账号内存在且可用；生产 D1 的迁移状态满足该提交要求。如需迁移，须另行授权；本规划不执行迁移或调整绑定。
- **待确认：** 两环境各自的凭据与第三方配置已按所需功能就绪，包括 Google OAuth 回调登记、`DEEPSEEK_API_KEY`、图像网关所用的 `OPENAI_API_KEY`（配置注释允许 `IMAGE_GEN_API_KEY` 作为别名）。按 Wrangler 注释确认 Waffo 相关配置不会使 Prompt Sift 因缺少凭据而阻断全部文本生成；这不构成开启支付的授权。仓库只说明配置要求，不能证明任何凭据已配置。

## 下一轮发布门槛与核验

1. 将本报告作为独立规划产物保存；即使单独提交报告，也不得用该报告提交替代固定 SHA。预览和生产均从固定 SHA 的干净检出构建，不叠加报告或其他补丁；由运行时确认报告未进入构建输入。
2. 从固定 SHA 生成预览，只使用预览目标及其绑定。由运行时确认托管预览地址可访问并记录预览部署版本、源码 SHA 和全部必需检查结果。预览不可访问、任一必需检查未通过或缺少结果、或生产授权和外部条件未落实时，停止发布。
3. 门槛全部满足后，从相同 SHA 使用 `npm run build:production` 构建并由运行时验证该生产构建，再显式发布到 `skingen`，保持支付关闭。两种构建的站点变量不同，不应直接提升预览产物或假定两者字节相同；分别记录构建入口、产物标识及对应的检查结果。
4. 上线后核对 Cloudflare 部署记录，确认 `skingen` 的活动版本对应同一受检 SHA 和已验证的生产产物；再从外部访问正式 HTTPS 地址，确认它可访问且路由指向该活动版本。记录正式地址、生产部署版本和核对结果；无法建立对应关系时不得标记上线完成。
