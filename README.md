# 子弹倒卖分析台 · 三角洲行动

moligod.com 交易行行情的倒卖分析看板，托管在 GitHub Pages。

## 为什么不能直接抓数据

moligod.com 的接口**没有返回 `Access-Control-Allow-Origin`**，浏览器从
`aurumple.github.io` 发 `fetch` 会被同源策略拦下（实测 `TypeError: Failed to fetch`，
`mode: 'no-cors'` 拿到的也是读不出内容的 opaque 响应）。原来的 HTA 版本靠
`MSXML2.XMLHTTP` 绕过了这个限制，浏览器里没有等价物。

所以改成**构建期抓取**：

```
GitHub Actions（每 20 分钟）
  → 请求 moligod.com 的 catalog + 67 只子弹的 history
  → 解压 gzip、把 "12-06 16:00" 转成小时时间戳
  → 写成 data/snapshot.json
  → 和 index.html 一起作为 Pages artifact 发布
浏览器打开页面
  → 读同源的 data/snapshot.json（没有跨域问题）
```

抓取在 Node 里跑，不受浏览器限制；页面端只做分析和渲染。

## 目录

| 路径 | 作用 |
| --- | --- |
| `index.html` | 单文件看板，分析逻辑与原 HTA 版一致 |
| `scripts/build-snapshot.mjs` | 抓取行情，生成 `data/snapshot.json` |
| `scripts/write-status.mjs` | 每天写一次 `data/status.json`，兼作仓库心跳 |
| `.github/workflows/deploy.yml` | 定时抓取 + 部署 Pages |

## 本地预览

```bash
node scripts/build-snapshot.mjs   # 生成 data/snapshot.json
python -m http.server 8080        # 浏览器打开 http://localhost:8080
```

必须用 HTTP 服务器打开，`file://` 下 `fetch` 读不到同目录的 JSON。

## 部署

推送到 `main` 后工作流会自动跑。如果第一次部署失败并提示 Pages 未启用，
到 **Settings → Pages → Source** 选 **GitHub Actions** 再重跑一次。

站点地址：<https://aurumple.github.io/>

## 已知取舍

- **数据有延迟**：页面顶部徽标显示数据距今多久，正常在 20 分钟内。
  GitHub 的定时任务不保证准点，高峰期可能延后几分钟。
- **每天一次空提交**：`data/status.json` 用来避免仓库 60 天无提交导致
  定时工作流被 GitHub 自动停用。不想要的话删掉工作流里的「每日心跳提交」步骤。
- **快照不进 Git**：`data/snapshot.json` 约 600 KB，每 20 分钟提交一次会撑爆仓库，
  所以只放在 Pages artifact 里。
