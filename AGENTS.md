# AGENTS.md — Agent 接入指南

> 面向 AI agent（WorkBuddy / Claude Code / 其他编码 agent）的机器可读约定。
> 人类读者请看 [README.md](README.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 这个仓库是什么

中小学教材知识库（knowledge-as-code）：`content/` 教材正文 + `graph/` 概念与关系，本地 md/YAML 是唯一真源。不装数据库，构建与查询由 `tools/kg` 工具链在内存完成。

## 三层边界（写错会挂 lint）

| 目录 | 角色 | 规则 |
|---|---|---|
| `content/` | L1 真源「学什么」 | 只放 md（章节正文 + 文末区块：`## 汉字/单词/短语/句子/插图/解题模型/笔记/总结`）；**禁止任何 yaml** |
| `graph/` | L2 真源「知识如何连接」 | 只放节点身份（`entities/concepts/<学科>.yaml`）+ 5 类边（`relations/`）；零正文载荷 |
| `dist/` | L3 派生（gitignore） | **永不手改、永不当查询源**（本地 agent 查询禁止读它；它仅供在线/外部 agent 消费） |

- structure（Textbook/Chapter/Section）与词书四类学习项**不落盘**：由 `loadGraph()` 从 content 派生物化。

## 查询图谱（Approach A：LLM 前置 + 脚本切片）

1. 先读 `graph/index.md`（问句→路径映射 + ID 前缀速查）。
2. 完整流程走 skill：`tools/skills/kg-query/SKILL.md`（总览见 `tools/skills/INDEX.md`）。
3. 脚本原语（仓库根目录运行）：

```bash
pnpm kg:ask tree     <textbookId>   # 章/节树
pnpm kg:ask concepts <sectionId>    # 某节概念
pnpm kg:ask covered  <conceptId>    # 概念被哪些节覆盖
pnpm kg:ask prereq   <conceptId>    # 先修传递闭包（DAG，必用脚本勿手写 BFS）
pnpm kg:ask demo     <conceptId>    # 例证学习项
pnpm kg:ask related  <conceptId>    # 相关概念
pnpm kg:ask partof   <conceptId>    # 整体-部分下游
pnpm kg:ask mindmap  <sectionId>    # 脑图聚合 JSON
```

4. 预算约束：关系边推理 ≤3 跳；单轮最多直读 5 个数据文件；大文件（concepts 聚合、related.yaml 等）严禁全量读入上下文，用上面切片命令。

## 修改图谱 / 内容

- 走 skill，不要绕过管线手改 YAML：写入用 `kg-edit`，摄入用 `kg-ingest`，巡检用 `kg-review`，缺口补齐用 `kg-delta`（路由入口 `kg-help`）。
- 交付门禁：每 Concept ≥1 条 covered_by；lint 0 error；`kg:build` 后三类关系计数 > 0。
- 决策落盘：改动后追加 `tools/kg/state/log.md`。

## 新增字段必须改四处（漏一处就静默丢失）

给概念加字段时，下面四处都要改。**只有第一处会报错，其余三处是静默丢弃**：

| 位置 | 作用 | 漏了会怎样 |
|---|---|---|
| `tools/kg/src/schema/types.ts` | TS 类型 | 编译报错（唯一会响的） |
| `tools/kg/src/schema/entities.ts` | zod schema | 校验时 strip 掉该字段 |
| `graph/ontology.yaml` | 本体声明，lint 依据 | lint 报「未知属性」 |
| `tools/kg/src/runtime_view.ts` | dist 字段白名单 | `dist/graph.json` 里没有该字段 |

`standards`、`conceptType`、`masteryCriteria`、`strength` 都因此丢过一次。

**派生字段的特殊处理**：`standards` 与 `gradeRange` 由 build 计算，YAML 源里不存在。
任何从源码读数据的脚本（导出、评测、demo 生成）都必须从 `dist/graph.json` 合并，
否则读到的永远是空——写 tool 时最容易忽略。

## 不要做的事

- **不要给数据编造依据**。课标条目级对齐尚未做（现有 80 条是领域/主题群级），
  没有原文时不要补条目号——那属于伪造权威，比留空危害大得多。
- **不要手改 `dist/` 或 `demo/data/`**，它们由 `kg:build` / `kg:demo` 生成。
- **不要用行号冒充页码**。`pageRange` 只表示教材页号，扩展知识没有页码就留空。
- **公开仓库零内部信息**：任何内部代号、内部系统或知识库名称、内网地址、仓库外绝对路径、
  密钥与个人信息都不得进入本仓库——包括源码、注释、文档、提交信息和可访问历史。
  从内部仓库同步时只搬 `git ls-files` 的跟踪文件，先跑 `bash tools/kg/scripts/check_open_source.sh`（含历史扫描）；
  命中即清除，必要时改写历史并强推，不得因「已有先例」保留，也不要在清理提交信息里描述代号含义。
  检查用的具体禁串清单只放本机 `.git/info/open-source-denylist`（git 不跟踪），**绝不能写进脚本、
  文档或任何被跟踪文件**——拼接、拆字、编码后写进去同样属于泄露。

## 提交前必跑

```bash
pnpm kg:lint    # 0 error 才可提交
pnpm kg:test    # node --test，全部通过
pnpm kg:build   # 重建 dist；若 graph/ 有变更，dist 必须同步重建（在线消费方依赖它）
bash tools/kg/scripts/check_open_source.sh   # 开源门禁：跟踪文件 + 提交信息 + 历史，必须 PASS
```

内容完整性诊断（输出缺失章节清单）：`python3 tools/kg/diag_gap.py`（仅标准库）。

## 环境注意

- pnpm workspace，包在 `tools/kg`。
- **内容修复/校准统一走 skill `kg-repair`（执行入口 `pnpm kg:repair -- <BookId>`，含 --gate 红旗基线非回归门禁）**。其中 S2 内容校准**由当前 agent 在上下文中直接执行**（遵守 kg-repair 的块级硬规则：忠实转写、不改题意、uncertain 旁路），**严格不通过外部 API**——外部 API 校准脚本（llm_repair_ocr/llm_polish_prose/llm_format_refine）已删除（2026-10-15），备选路径不复存在。确定性清洗/忠实验证/图引用仍走对应工具，agent 手术仅 S0 结构裁定等少数场景且必须遵守写盘/断言铁律。
- `graph/suspended-prerequisites.json`：被挂起的候选先修边（验证未通过暂不启用），不在常规 build 语义内，勿当作生效边引用。
- 许可：代码 MIT；自建数据 CC BY-NC-SA 4.0；教材转录版权归出版社（见 NOTICE），仅限个人学习研究。
