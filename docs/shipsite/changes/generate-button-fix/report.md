# 生成按钮修复 — 蜘蛛侠类审核误拦截审计（task_b0484605323e497b99f8）

## 复现路径

1. **本地词表（worker/content-safety/lexicon.ts）**：`spiderman` / `spider-man` / `spider man` 在 copyright 类词表中。命中后由 `worker/content-safety/index.ts` 的 `copyrightOnly()` 判定：copyright-only 命中**不阻断**，只返回 `softNotice`（灰色版权提示），生成继续。通用风格词（spider、superhero、red-blue suit 等）**不在词表中**，从不触发任何匹配。
2. **Waffo Prompt Sift（waffo-prompt-sift.ts）**：外部服务返回 `block` 且 `matchedCategories` 全为 `copyright` 时，同样被 `copyrightOnly` 降级为放行 + 软提示；含其他安全类别才真正拒绝。
3. **输出审核（output-moderation.ts）**：DeepSeek vision 判 `block` 时，`isCopyrightOnlyReason()` 若识别为版权/角色原因则降级为 `allow`（原因保留在审计列）。系统提示词已明确 Spider-Man/Batman/Pikachu 等第三方角色**必须放行**。

## 本次改动

- `worker/content-safety/output-moderation.ts`：扩展 `isCopyrightOnlyReason()` 正则，额外识别不含 "copyright" 字样的角色/IP 误判理由（recognizable third-party character、character likeness、copyrighted character 等），确保蜘蛛侠类成品不被这类措辞整单拦截。真实违规（gore、hate、NSFW 等）不受影响——`scripts/test-content-safety.ts` 既有测试语义全部保留。
- 词表未改动：测试要求 `spiderman` 等明确品牌名保留在 `listCopyrightLexiconPatterns()` 中用于审计/软提示；限制行为已是"软提示 + 继续"而非整单失败，符合"降级为安全替代而非失败"的要求。
- 未改动支付与配额逻辑（worker/api.ts、session、guest-quota 均未触碰）。

## 验证语义

- 蜘蛛侠风格提示词：词表命中 copyright → 放行 + soft notice（既有测试覆盖）。
- 成品审核返回 "clear third-party copyrighted character (spiderman)" → 降级 allow（既有测试覆盖）。
- 其他角色类措辞（如 "recognizable character likeness"）→ 本次起同样降级 allow。
- "extreme gore beheading imagery" → 仍 block（既有测试覆盖）。
- 通用风格词 spider / superhero / red-blue suit → 无任何匹配，直接放行。

云浏览器端到端（上传→生成出图、吸顶提示、桌面/移动端）由运行时在本 Change 的预览/验证环节执行，本任务只负责后端审核链路改动与本报告。