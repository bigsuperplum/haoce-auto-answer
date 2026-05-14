# 好策自动答题脚本

这是一个运行在 AutoJs6 / AutoX.js 上的手机端脚本，用于自动操作“好策”App，进入指定书籍的“学期计划与检测题”，逐题读取题目、调用大模型接口生成答案，并填写提交。

脚本目标是手机端独立运行。电脑和 ADB 只用于调试、推送脚本、查看日志。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `haoce_auto.js` | 主脚本，部署到 AutoJs6 后运行 |
| `README.md` | 本说明文档 |
| `prompt.md` | 原始提示词 |
| `prompt_optimized.md` | AI 优化后的提示词 |

脚本运行后会在手机上生成：

| 手机路径 | 用途 |
| --- | --- |
| `/sdcard/haoce_config.json` | 用户配置，保存 API、模型、书名等 |
| `/sdcard/haoce_run.log` | 运行日志，脚本每次启动会重建 |

## 运行环境

手机端需要：

1. Android / HarmonyOS 手机。
2. 已安装并登录“好策”App。
3. 已安装 AutoJs6 或兼容 AutoX.js 的脚本运行器。
4. AutoJs6 已开启无障碍服务、悬浮窗权限、文件权限、联网权限。
5. 好策账号已具备对应学校、学院和书籍权限。

建议在手机设置中允许 AutoJs6 后台运行，并把屏幕休眠时间调长，避免答题过程中被系统中断。

## 快速使用

1. 将 `haoce_auto.js` 放到手机的 AutoJs6 脚本目录，或用 ADB 推送到 `/sdcard/haoce_auto.js`。
2. 打开 AutoJs6，运行 `haoce_auto.js`。
3. 启动时脚本会弹出配置界面，可修改 API URL、API Key、模型名称、目标书籍名称和补充提示。
4. 确认配置后，脚本会打开好策并导航到目标书籍。
5. 如果目标书籍已经加入，脚本会展开“学期计划与检测题”，依次完成所有可见检测题。
6. 运行中按音量上键可强制停止脚本。

调试时建议先把 `DRY_RUN` 设为 `true`，确认脚本能正确进入题目、生成答案并填入文本框后，再改回 `false` 正式提交。

## ADB 调试命令

如果电脑上已安装 Android Platform Tools，可以用下面的 PowerShell 命令推送脚本：

```powershell
$adb = "C:\Users\pig15\AppData\Local\Microsoft\WinGet\Packages\Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe\platform-tools\adb.exe"
& $adb push .\haoce_auto.js /sdcard/haoce_auto.js
```

查看运行日志：

```powershell
& $adb shell "tail -n 120 /sdcard/haoce_run.log"
```

如果 AutoJs6 支持通过文件 Intent 运行脚本，可尝试：

```powershell
& $adb shell am start -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity -d file:///sdcard/haoce_auto.js
```

不同 AutoJs6 版本的 Activity 名称可能不同。如果命令无法启动，请直接在 AutoJs6 App 内运行脚本。

## 配置方式

脚本会先读取代码中的 `CONFIG` 默认值，再读取 `/sdcard/haoce_config.json` 覆盖默认值，最后显示配置界面供你临时修改。

常用配置项：

| 字段 | 说明 |
| --- | --- |
| `API_URL` | 大模型接口地址，当前脚本按 OpenAI Responses API 格式请求 |
| `API_KEY` | Bearer Token |
| `MODEL` | 模型名称 |
| `SYSTEM_PROMPT` | 额外系统提示，可为空 |
| `BOOK_CONTEXT` | 书籍背景补充，可为空 |
| `TARGET_COLLEGE` | 学院名称，默认是“外国语学院” |
| `TARGET_BOOK` | 目标书籍名称，支持部分匹配 |
| `SKIP_IF_ANSWERED` | 答题框已有内容时是否跳过 |
| `MIN_ANSWERED_LEN` | 已有内容达到多少字符视作已答 |
| `DRY_RUN` | `true` 表示只填答案不提交，`false` 表示正式提交。默认值为 `false` |
| `SHOW_CONFIG_UI` | 启动时是否显示配置界面 |

示例 `/sdcard/haoce_config.json`：

```json
{
  "API_URL": "https://api.example.com/v1/responses",
  "API_KEY": "sk-your-key",
  "MODEL": "gpt-5.5",
  "SYSTEM_PROMPT": "",
  "BOOK_CONTEXT": "",
  "TARGET_COLLEGE": "外国语学院",
  "TARGET_BOOK": "无声告白",
  "SKIP_IF_ANSWERED": true,
  "MIN_ANSWERED_LEN": 20,
  "DRY_RUN": true,
  "SHOW_CONFIG_UI": true
}
```

## 重要行为

脚本适用于不同书籍，但前提是目标书籍已经在好策中加入。若脚本识别到目标书籍详情页上仍有“+加入”按钮，会直接退出，不会自动点击加入。

脚本支持从以下页面直接重跑：

1. 好策首页或学院列表。
2. 目标书籍详情页。
3. 非目标书籍详情页，脚本会尝试返回列表并重新进入目标书籍。
4. 检测题列表页或答题编辑页，脚本会先返回到书籍详情页再继续。

“学期计划与检测题”表格如果处于隐藏状态，脚本会尝试点击栏目标题展开后再查找检测按钮。

## 常见问题

找不到目标书籍：

确认 `TARGET_BOOK` 写的是好策页面上可见的书名关键字，并确认这本书已经在当前账号权限内。

脚本直接提示目标图书尚未加入：

这是预期保护行为。请先手动在好策中加入目标书籍，再运行脚本。

API 调用失败：

检查 `API_URL` 是否为 Responses API 兼容地址，`API_KEY` 是否有效，手机网络是否可访问该接口。

点不到按钮或页面没有反应：

先确认 AutoJs6 无障碍服务仍在开启状态。华为系统可能在后台清理后关闭无障碍，需要重新打开。

运行中断或锁屏：

调长屏幕休眠时间，并允许 AutoJs6 后台运行。必要时先用 `DRY_RUN: true` 缩短调试风险。

## 备注

本脚本绝大部分内容为 AI 生成，该仓库含有初版提示词和 AI 润色版提示词，仅供参考。

欢迎提出 issue 或 pr。
