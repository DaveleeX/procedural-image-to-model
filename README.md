# Procedural Image to Model

## 工具介绍

这是一套 **程序化基于图片建模** 的 Agent 技能：把参考照片当成证据，用可编辑的几何体（拉伸、扫描、布尔等）还原对象，而不是生成不可改的网格。

一次完整流程会：

1. 读图、列出可见构件
2. 先搭轮廓和相机，再按模块细化
3. 对着同一视角反复渲染对比
4. 导出 STL / GLB，并写明哪些部分是推断的

适合建筑、产品、车辆等需要「看起来像原图、还能改参数」的重建。不适合直接当摄影测量或 image-to-mesh 来用。

## 使用说明

**需要：** Git、Node.js（LTS）、以及能读文件、跑命令的 Agent（Cursor / Codex / Claude Code 等）。准备好一张或多张原图。

### 1. 克隆仓库

```bash
git clone https://github.com/DaveleeX/procedural-image-to-model.git
cd procedural-image-to-model
```

### 2. 安装为技能

把本目录放到 Agent 的 skills 文件夹，或在对话里指向 `SKILL.md`。

然后给出参考图，用一句话启动，例如：

> 根据这些参考图，程序化重建可编辑的 CAD 模型；内部迭代到质量门通过后再交付源码、对比图和导出文件。

不要把第一版粗模当成完成件。Agent 应自己分析、建模、对比、修正，直到过关。

### 3. （可选）安装本地 CAD 工具链

若本机还没有建模/渲染 CLI：

```bash
chmod +x scripts/bootstrap.sh
./scripts/bootstrap.sh --target ./procedural-cad --skip-run
```

Windows：

```powershell
./scripts/bootstrap.ps1 -Target ./procedural-cad -SkipRun
```

没有主场景文件时必须加 `--skip-run`。需要给指定 Agent 装技能库时，可再加 `--agent codex`（或 `claude` / `opencode`）。

### 4. 看结果是否合格

交付里应有模块化源码、参考视角对比、以及 STL 或 GLB。也可用：

```bash
python3 scripts/readiness_gate.py <项目目录>
```

脚本只检查材料齐不齐；像不像原图，仍要对照片和渲染图。

### 5. （可选）要拿去 3D 打印

想把模型打出来，先读 `references/figure-print-workflow.md`：从官方立绘或多视角生成图出发，怎么量测、怎么定壁厚与配合间隙、怎么分件。导出后过一遍制造门：

```bash
python3 scripts/print_gate.py exports/*.stl --process resin --build-volume 143,89,175
```

它检查水密、流形、法线朝向、实体壳数、壁厚代理、成型体积和密闭空腔。自相交、支撑和实际配合仍要在切片器里看，脚本会明说这几项不在范围内。

## 仓库结构

| 路径 | 作用 |
| --- | --- |
| `SKILL.md` | Agent 主指令 |
| `references/` | 工作流与质量标准 |
| `references/figure-print-workflow.md` | 立绘转可打印手办的执行手册 |
| `assets/templates/` | 证据、迭代、就绪报告模板 |
| `scripts/bootstrap.sh` / `.ps1` | 环境引导 |
| `scripts/readiness_gate.py` | 交付完整性检查 |
| `scripts/print_gate.py` | STL 可制造性检查 |
