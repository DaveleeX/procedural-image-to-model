# Procedural Image to Model

从参考图片程序化重建可编辑的 CAD 模型。照片只作为证据，几何由可参数化的体素、草图、拉伸、扫描和布尔运算写成，而不是由生成网格、NeRF 或摄影测量得到。

## 目的

把一张或多张参考图还原成可读、可改、可导出的程序化模型：先分解可见结构，再按模块搭建，对着锁定相机反复渲染对比，直到轮廓、构件数量和可识别特征过关，最后交付源码与 STL/GLB。

## 做什么

1. 把原图像素当作最高权威，不把增强图或推断网格写进模型。
2. 用模块化、可参数的 CAD 源码表达形体，而不是一次性网格。
3. 固定参考相机，按轮廓 → 透视 → 主体 → 计数节奏 → 身份特征的顺序迭代。
4. 导出并独立检查交换格式，把推断区域和限制写进就绪报告。

## 仓库结构

```
SKILL.md                  Agent 指令
agents/openai.yaml        显示名与默认提示
assets/cover.png          工作流封面
assets/templates/         证据与就绪文档模板
references/               工作流、保真度与部署约定
scripts/bootstrap.sh      macOS / Linux 引导
scripts/bootstrap.ps1     Windows 引导
scripts/readiness_gate.py 交付完整性门禁
```

## 引导

需要 Node.js / npm，以便在目标目录下安装本地 CAD 工具链。

```bash
chmod +x scripts/bootstrap.sh
./scripts/bootstrap.sh --target ./procedural-cad --skip-run
```

若目标里还没有主场景源文件，必须加 `--skip-run`。可用 `--agent codex|claude|opencode` 为对应 Agent 安装公开技能库。

Windows：

```powershell
./scripts/bootstrap.ps1 -Target ./procedural-cad -SkipRun
```

## 作为技能使用

把本目录拷进 Agent 的 skills 路径，或直接指向 `SKILL.md`。默认提示在 `agents/openai.yaml`。

## 质量门禁

`scripts/readiness_gate.py` 检查证据文档、模块化源码、对比图和导出文件是否齐全。视觉是否像原图，仍需按 `references/fidelity-rubric.md` 查看对比图。
