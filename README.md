# Nebula AI Studio MCP Server (`nebula-ai-mcp-server`)

[![npm version](https://img.shields.io/npm/v/nebula-ai-mcp-server.svg)](https://www.npmjs.com/package/nebula-ai-mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](./LICENSE)
[![MCP 2025-11-25](https://img.shields.io/badge/MCP-2025--11--25-0d9488.svg)](https://modelcontextprotocol.io)

> **Give Claude Code, OpenAI Codex, ChatGPT, Antigravity, Claude Desktop, and Cursor full multimodal AI creation superpowers**: Text-to-Image, Image-to-Image, Inpainting, Transparent Cutout, 4-Layer Split, Vector SVG, and Cinematic AI Video (T2V / I2V / First-Last-Frame) — with **local file upload** and **automatic local output download**.
>
> **为 Claude Code、OpenAI Codex、ChatGPT、Antigravity、Claude Desktop、Cursor 一键接入全模态视觉与视频创作能力**：文生图、图生图、蒙版局部重绘、透明抠图、四图层拆解、矢量 SVG、电影级视频（文生视频 / 图生视频 / 首尾帧过渡），支持**本机文件直传**与**作品自动落盘保存**。

- **Official Platform / 获取 API Key 与体验积分**：[https://image.yunserver.cv/developer](https://image.yunserver.cv/developer)
- **Remote Streamable HTTP Endpoint（零安装远程端点）**：`https://image.yunserver.cv/mcp`
- **OpenAPI 3.1 Schema**：`https://image.yunserver.cv/api/open/v1/openapi.json` · `/llms.txt`

---

## Two Ways to Connect / 两种接入形态

| Mode | Best For | Tools | Auth |
| :--- | :--- | :---: | :--- |
| **Local Stdio (`npx -y nebula-ai-mcp-server`)** | **Claude Desktop, Claude Code, Antigravity, Cursor, Windsurf** — unlocks direct local disk upload & auto-downloading generated images/videos into your workspace | **14 Tools** *(+2 local-only)* | `NEBULA_API_KEY` |
| **Remote Streamable HTTP (`https://image.yunserver.cv/mcp`)** | **OpenAI Codex, ChatGPT, Claude Code, Antigravity** — zero local install, MCP `2025-11-25` | **12 Tools** | `Authorization: Bearer nb_sk_live_...` or OAuth 2.1 |

---

## Quick Start / 快速上手

### Step 1: Get Your API Key
1. Sign up at **[https://image.yunserver.cv](https://image.yunserver.cv)** and open **[Developer & MCP Center (`/developer`)](https://image.yunserver.cv/developer)**.
2. Create an API key (`nb_sk_live_...`).

---

### Step 2: One-Command Auto Setup / 一条命令自动写入配置（v1.1.0+ 推荐）

Works identically on **Windows (PowerShell / CMD), macOS, and Linux** — automatically merges Nebula MCP into your AI client config without overwriting existing MCP servers, and verifies your API key:

```bash
# Claude Desktop
npx -y nebula-ai-mcp-server@latest setup --client claude-desktop --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv

# Antigravity
npx -y nebula-ai-mcp-server@latest setup --client antigravity --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv

# OpenAI Codex (Desktop / CLI)
npx -y nebula-ai-mcp-server@latest setup --client codex --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv

# Claude Code CLI
npx -y nebula-ai-mcp-server@latest setup --client claude-code --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv

# Cursor / Windsurf
npx -y nebula-ai-mcp-server@latest setup --client cursor --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv
npx -y nebula-ai-mcp-server@latest setup --client windsurf --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv

# Verify API key & connection anytime
npx -y nebula-ai-mcp-server@latest doctor --api-key nb_sk_live_YOUR_API_KEY --base-url https://image.yunserver.cv
```

> You can also pass `--api-key` and `--base-url` directly when starting the stdio server (`npx -y nebula-ai-mcp-server --api-key ... --base-url ...`).

---

### Manual Client Configuration / 手动配置方式

#### 1. Claude Code CLI
```bash
# Option A: Remote Streamable HTTP (zero install, recommended)
claude mcp add --transport http --scope user \
  --header "Authorization: Bearer nb_sk_live_YOUR_API_KEY" \
  nebula-ai-studio https://image.yunserver.cv/mcp

# Option B: Local Stdio via npx (adds upload_local_file & download_task_outputs)
claude mcp add --transport stdio --scope user \
  --env NEBULA_API_BASE=https://image.yunserver.cv \
  --env NEBULA_API_KEY=nb_sk_live_YOUR_API_KEY \
  nebula-ai-studio -- npx -y nebula-ai-mcp-server
```

#### 2. OpenAI Codex (Desktop App / CLI)
In **Codex Desktop → Plugins → Add → MCP**:
- **URL**: `https://image.yunserver.cv/mcp`
- **Bearer Token Env Var**: *(leave blank)*
- **Headers**: Key = `Authorization`, Value = `Bearer nb_sk_live_YOUR_API_KEY`

Or add to `~/.codex/config.toml`:
```toml
[mcp_servers.nebula_ai_studio]
url = "https://image.yunserver.cv/mcp"
http_headers = { Authorization = "Bearer nb_sk_live_YOUR_API_KEY" }
```

#### 3. Antigravity (`~/.gemini/config/mcp_config.json`)
```json
{
  "mcpServers": {
    "nebula-ai-studio": {
      "command": "npx",
      "args": ["-y", "nebula-ai-mcp-server"],
      "env": {
        "NEBULA_API_BASE": "https://image.yunserver.cv",
        "NEBULA_API_KEY": "nb_sk_live_YOUR_API_KEY"
      }
    }
  }
}
```
*(Or use remote Streamable HTTP with `"url": "https://image.yunserver.cv/mcp"` and `"headers": { "Authorization": "Bearer nb_sk_live_YOUR_API_KEY" }`.)*

#### 4. Claude Desktop / Cursor / Windsurf
Add to `claude_desktop_config.json` (or `.cursor/mcp.json`):
```json
{
  "mcpServers": {
    "nebula-ai-studio": {
      "command": "npx",
      "args": ["-y", "nebula-ai-mcp-server"],
      "env": {
        "NEBULA_API_BASE": "https://image.yunserver.cv",
        "NEBULA_API_KEY": "nb_sk_live_YOUR_API_KEY"
      }
    }
  }
}
```

#### 5. ChatGPT (Web Apps & Connectors / Custom GPT Actions)
- **Apps & Connectors (Developer Mode)**: Settings → Apps & Connectors → Advanced settings → enable Developer mode → Create → URL `https://image.yunserver.cv/mcp` → Authentication: **OAuth** (full RFC 9728 / 8414 / 7591 / 8707 + PKCE `S256`).
- **Custom GPT Actions**: Import OpenAPI schema from `https://image.yunserver.cv/api/open/v1/openapi.json` with Bearer API Key.

---

## Complete Toolset / 全量 MCP 能力清单

### 14 Tools
| Tool | Scope | Mode | Description |
| :--- | :--- | :---: | :--- |
| `list_models` | `models:read` | Read | List enabled image/video models, supported modes, ratios, resolutions, durations, and credit pricing |
| `get_model_detail` | `models:read` | Read | Inspect exact capability constraints & billing rules for a `model_code` |
| `estimate_cost` | `models:read` | Read | Preflight parameter validation, credit cost calculation, balance & concurrency slot check (zero charge) |
| `get_account_status` | `account:read` | Read | Check available credits, frozen credits, concurrency quota, and media retention policy |
| `optimize_prompt` | `prompt:optimize` | Write | Upgrade draft ideas into commercial photography / cinematic video storyboard prompts (supports reference images) |
| `import_reference_asset` | `assets:write` | Write | Import remote HTTPS URL or Base64 Data URI (image/mask/video/audio/PDF) into persistent reference storage |
| `upload_local_file` | `assets:write` | **Local Only** | Read a local file from disk (up to 128 MB) and upload via multipart form to get a reusable `public_url` |
| `list_reference_assets` | `assets:write` | Read | List non-expired uploaded reference assets for reuse |
| `generate_image` | `tasks:write` | Write | Generate/edit images (`t2i`, `i2i`, `inpaint`, `cutout`, `layer_split`, `svg`, `gif`); defaults to `wait=true` |
| `generate_video` | `tasks:write` | Write | Generate AI videos (`t2v`, `i2v`, `flf2v`, `multi_ref`); defaults to async `wait=false` |
| `get_task_status` | `tasks:read` | Read | Poll or block-wait (`wait=true`) for task completion and output URLs |
| `download_task_outputs` | `tasks:read` | **Local Only** | Download all generated HD images, 4-layer PNGs, SVGs, or MP4 videos directly to a local directory |
| `list_my_tasks` | `tasks:read` | Read | Paginated history of recent generation tasks and output links |
| `browse_gallery` | `gallery:read` | Read | Search public featured artworks and prompts for inspiration |

### 4 Resources & 3 Prompts
- **Resources**: `nebula://models`, `nebula://models/{model_code}`, `nebula://account`, `nebula://tasks/recent`
- **Prompts**: `creative_image_workflow`, `cinematic_video_storyboard`, `product_poster_design`

---

## Environment Variables / 环境变量

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NEBULA_API_KEY` | Yes | — | Your Nebula API Key (`nb_sk_live_...`) from `/developer` |
| `NEBULA_API_BASE` | No | `https://image.yunserver.cv` | Nebula AI Studio instance base URL (supports self-hosted instances) |

---

## Local Development / 本地开发

```bash
git clone https://github.com/HuaAdmin/nebula-ai-mcp-server.git
cd nebula-ai-mcp-server
npm install
npm run build
```

## License

[MIT](./LICENSE)
