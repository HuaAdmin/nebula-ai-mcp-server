import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { NebulaClient } from './client.js'

const execFileAsync = promisify(execFile)

export type SetupClientTarget = 'claude-desktop' | 'claude-code' | 'antigravity' | 'codex' | 'cursor' | 'windsurf'

export interface CliOptions {
  command: 'serve' | 'setup' | 'doctor' | 'help' | 'version'
  client?: SetupClientTarget
  apiKey?: string
  baseUrl?: string
  scope?: 'user' | 'project' | 'local'
  serverName?: string
  configPath?: string
  noVerify?: boolean
  dryRun?: boolean
}

const VALID_CLIENTS: SetupClientTarget[] = [
  'claude-desktop',
  'claude-code',
  'antigravity',
  'codex',
  'cursor',
  'windsurf',
]

export function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = { command: 'serve' }
  const args = [...argv]

  if (args.length > 0 && !args[0].startsWith('-')) {
    const cmd = args.shift()!.toLowerCase()
    if (cmd === 'setup' || cmd === 'install' || cmd === 'init' || cmd === 'configure') {
      opts.command = 'setup'
    } else if (cmd === 'doctor' || cmd === 'check' || cmd === 'test') {
      opts.command = 'doctor'
    } else if (cmd === 'help') {
      opts.command = 'help'
    } else if (cmd === 'version') {
      opts.command = 'version'
    } else if (cmd === 'serve' || cmd === 'start') {
      opts.command = 'serve'
    } else {
      throw new Error(`未知子命令: ${cmd}。可使用 setup / doctor / --help`)
    }
  }

  for (let i = 0; i < args.length; i++) {
    const raw = args[i]
    if (raw === '-h' || raw === '--help') {
      opts.command = 'help'
      continue
    }
    if (raw === '-v' || raw === '--version') {
      opts.command = 'version'
      continue
    }
    if (raw === '--no-verify' || raw === '--skip-verify') {
      opts.noVerify = true
      continue
    }
    if (raw === '--dry-run') {
      opts.dryRun = true
      continue
    }

    let flag = raw
    let value: string | undefined
    const eqIdx = raw.indexOf('=')
    if (eqIdx > 0) {
      flag = raw.slice(0, eqIdx)
      value = raw.slice(eqIdx + 1)
    }

    const nextValue = (): string => {
      if (value !== undefined) return value
      const next = args[++i]
      if (next === undefined || next.startsWith('-')) {
        throw new Error(`参数 ${flag} 缺少取值`)
      }
      return next
    }

    switch (flag) {
      case '--api-key':
      case '--key':
      case '-k':
        opts.apiKey = nextValue().trim()
        break
      case '--base-url':
      case '--url':
      case '-u':
        opts.baseUrl = nextValue().trim().replace(/\/+$/, '')
        break
      case '--client':
      case '-c': {
        const normalized = normalizeClientAlias(nextValue())
        if (!normalized) {
          throw new Error(`不支持的客户端: ${value ?? args[i]}。可选: ${VALID_CLIENTS.join(', ')}`)
        }
        opts.client = normalized
        break
      }
      case '--scope':
      case '-s': {
        const s = nextValue().trim().toLowerCase()
        if (s !== 'user' && s !== 'project' && s !== 'local') {
          throw new Error(`不支持的 scope: ${s}。可选: user, project, local`)
        }
        opts.scope = s
        break
      }
      case '--name':
        opts.serverName = nextValue().trim()
        break
      case '--config-path':
        opts.configPath = nextValue().trim()
        break
      default:
        throw new Error(`无法识别的参数: ${raw}。运行 --help 查看用法`)
    }
  }

  return opts
}

function normalizeClientAlias(input: string): SetupClientTarget | null {
  const s = input.trim().toLowerCase().replace(/[_\s]+/g, '-')
  switch (s) {
    case 'claude-desktop':
    case 'claude':
    case 'desktop':
      return 'claude-desktop'
    case 'claude-code':
    case 'claudecode':
      return 'claude-code'
    case 'antigravity':
    case 'agy':
      return 'antigravity'
    case 'codex':
    case 'openai-codex':
      return 'codex'
    case 'cursor':
      return 'cursor'
    case 'windsurf':
      return 'windsurf'
    default:
      return null
  }
}

export function resolveClientConfigPath(
  client: Exclude<SetupClientTarget, 'claude-code'>,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  switch (client) {
    case 'claude-desktop':
      if (platform === 'win32') {
        const appData = env.APPDATA || join(home, 'AppData', 'Roaming')
        return join(appData, 'Claude', 'claude_desktop_config.json')
      }
      if (platform === 'darwin') {
        return join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
      }
      return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude', 'claude_desktop_config.json')
    case 'antigravity':
      return join(home, '.gemini', 'config', 'mcp_config.json')
    case 'codex':
      return join(home, '.codex', 'config.toml')
    case 'cursor':
      return join(home, '.cursor', 'mcp.json')
    case 'windsurf':
      return join(home, '.codeium', 'windsurf', 'mcp_config.json')
  }
}

export function buildStdioServerEntry(baseUrl: string, apiKey: string) {
  return {
    command: 'npx',
    args: ['-y', 'nebula-ai-mcp-server'],
    env: {
      NEBULA_API_BASE: baseUrl,
      NEBULA_API_KEY: apiKey,
    },
  }
}

export function mergeJsonMcpConfig(
  existingText: string,
  serverName: string,
  entry: ReturnType<typeof buildStdioServerEntry>
): string {
  let root: Record<string, any> = {}
  const trimmed = existingText.trim()
  if (trimmed) {
    const parsed = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('现有配置文件不是合法 JSON 对象，请先检查文件格式')
    }
    root = parsed
  }
  const servers =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? { ...root.mcpServers }
      : {}
  servers[serverName] = entry
  root.mcpServers = servers
  return JSON.stringify(root, null, 2) + '\n'
}

export function mergeCodexTomlConfig(
  existingText: string,
  tomlServerKey: string,
  baseUrl: string,
  apiKey: string
): string {
  const sectionHeader = `[mcp_servers.${tomlServerKey}]`
  const envHeader = `[mcp_servers.${tomlServerKey}.env]`
  const block = [
    sectionHeader,
    'command = "npx"',
    'args = ["-y", "nebula-ai-mcp-server"]',
    '',
    envHeader,
    `NEBULA_API_BASE = ${JSON.stringify(baseUrl)}`,
    `NEBULA_API_KEY = ${JSON.stringify(apiKey)}`,
  ].join('\n')

  if (!existingText.trim()) {
    return block + '\n'
  }

  const lines = existingText.replace(/\r\n/g, '\n').split('\n')
  const kept: string[] = []
  let skipping = false
  for (const line of lines) {
    const t = line.trim()
    if (t.startsWith('[') && t.endsWith(']')) {
      if (t === sectionHeader || t === envHeader) {
        skipping = true
        continue
      }
      skipping = false
    }
    if (!skipping) {
      kept.push(line)
    }
  }

  const prefix = kept.join('\n').trimEnd()
  return prefix ? `${prefix}\n\n${block}\n` : `${block}\n`
}

export function printHelp(version: string) {
  console.log(`Nebula AI Studio MCP Server v${version}

用法：
  1) 一键自动配置到 AI 客户端（推荐，Windows / macOS / Linux 通用）：
     npx -y nebula-ai-mcp-server@latest setup --client <客户端> --api-key <你的密钥> [--base-url <站点地址>]

     支持的客户端 (--client):
       claude-desktop   Claude Desktop 桌面端
       claude-code      Claude Code CLI
       antigravity      Antigravity
       codex            OpenAI Codex (Desktop / CLI)
       cursor           Cursor IDE
       windsurf         Windsurf IDE

  2) 检查 API 密钥与站点连通性：
     npx -y nebula-ai-mcp-server@latest doctor --api-key <你的密钥> [--base-url <站点地址>]

  3) 作为 MCP Stdio 服务直接启动（供 AI 客户端调用）：
     npx -y nebula-ai-mcp-server --api-key <你的密钥> [--base-url <站点地址>]
     （或通过环境变量 NEBULA_API_KEY / NEBULA_API_BASE 传入）

常用参数：
  -c, --client <name>     目标 AI 客户端
  -k, --api-key <key>     Nebula API 密钥 (nb_sk_live_...)
  -u, --base-url <url>    站点根地址（默认 https://image.yunserver.cv）
  -s, --scope <scope>     仅 claude-code 生效：user(默认) | project | local
  --name <serverName>     写入配置的 MCP 服务名（默认 nebula-ai-studio）
  --config-path <path>    自定义配置文件路径（覆盖默认路径）
  --no-verify             跳过安装前的在线密钥验证
  --dry-run               仅打印将要写入的配置，不修改磁盘文件
  -v, --version           查看版本号
  -h, --help              显示此帮助信息
`)
}

export async function verifyConnection(baseUrl: string, apiKey: string): Promise<{ ok: boolean; summary: string }> {
  const client = new NebulaClient({ baseUrl, apiKey, timeoutMs: 20_000 })
  try {
    const account = await client.request<any>('GET', '/api/open/v1/account')
    const balance = account?.account?.points_balance ?? account?.points_balance ?? account?.user?.points_balance
    const concurrency = account?.account?.effective_concurrency ?? account?.effective_concurrency
    const parts: string[] = ['连接与鉴权验证通过']
    if (balance !== undefined) parts.push(`当前可用积分: ${balance}`)
    if (concurrency !== undefined) parts.push(`并发上限: ${concurrency} 路`)
    return { ok: true, summary: parts.join(' · ') }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, summary: msg }
  }
}

export async function runDoctorCommand(opts: CliOptions, defaultBaseUrl: string): Promise<number> {
  const baseUrl = (opts.baseUrl || process.env.NEBULA_API_BASE || defaultBaseUrl).trim().replace(/\/+$/, '')
  const apiKey = (opts.apiKey || process.env.NEBULA_API_KEY || '').trim()

  if (!apiKey) {
    console.error('✗ 缺少 API 密钥，请通过 --api-key nb_sk_live_... 或环境变量 NEBULA_API_KEY 传入。')
    return 1
  }

  console.log(`正在检测站点连通性：${baseUrl} ...`)
  const check = await verifyConnection(baseUrl, apiKey)
  if (!check.ok) {
    console.error(`✗ 连通性检测失败：${check.summary}`)
    return 1
  }
  console.log(`✓ ${check.summary}`)
  return 0
}

export async function runSetupCommand(opts: CliOptions, defaultBaseUrl: string): Promise<number> {
  const client = opts.client
  if (!client) {
    console.error(`✗ 请指定目标客户端，例如：--client claude-desktop\n  可选值：${VALID_CLIENTS.join(', ')}`)
    return 1
  }

  const baseUrl = (opts.baseUrl || process.env.NEBULA_API_BASE || defaultBaseUrl).trim().replace(/\/+$/, '')
  const apiKey = (opts.apiKey || process.env.NEBULA_API_KEY || '').trim()
  if (!apiKey) {
    console.error('✗ 缺少 API 密钥！请附带 --api-key nb_sk_live_... 参数后再执行。')
    return 1
  }
  if (apiKey.includes('YOUR_API_KEY')) {
    console.error('✗ 检测到占位符密钥 nb_sk_live_YOUR_API_KEY，请替换为你在开发者中心创建的真实 API Key。')
    return 1
  }

  const serverName = opts.serverName || 'nebula-ai-studio'

  if (!opts.noVerify) {
    console.log(`[1/2] 正在验证 API 密钥与站点连通性 (${baseUrl}) ...`)
    const check = await verifyConnection(baseUrl, apiKey)
    if (check.ok) {
      console.log(`  ✓ ${check.summary}`)
    } else {
      console.warn(`  ! 在线验证未通过：${check.summary}`)
      console.warn('    将继续写入本地配置（若密钥有误，请重新生成密钥后再运行一次即可覆盖更新）。')
    }
  }

  console.log(`[2/2] 正在为 ${client} 写入 Nebula MCP 配置 ...`)

  if (client === 'claude-code') {
    const scope = opts.scope || 'user'
    const claudeArgs = [
      'mcp',
      'add',
      '--transport',
      'stdio',
      '--scope',
      scope,
      '-e',
      `NEBULA_API_BASE=${baseUrl}`,
      '-e',
      `NEBULA_API_KEY=${apiKey}`,
      serverName,
      '--',
      'npx',
      '-y',
      'nebula-ai-mcp-server',
    ]
    if (opts.dryRun) {
      console.log(`[dry-run] claude ${claudeArgs.join(' ')}`)
      return 0
    }
    try {
      const cmdName = process.platform === 'win32' ? 'claude.cmd' : 'claude'
      await execFileAsync(cmdName, claudeArgs, { shell: process.platform === 'win32' })
      console.log(`✓ 已成功注册到 Claude Code（scope: ${scope}，服务名: ${serverName}）！`)
      console.log('下一步：在 Claude Code 中输入 /mcp 确认已连接，即可直接说“帮我查一下 Nebula 积分并画一张海报”。')
      return 0
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`✗ 调用 claude CLI 失败：${msg}`)
      console.error('请确认已安装 Claude Code，或手动执行以下命令：')
      console.error(`  claude ${claudeArgs.join(' ')}`)
      return 1
    }
  }

  const targetPath = opts.configPath || resolveClientConfigPath(client)
  let existing = ''
  try {
    existing = await readFile(targetPath, 'utf8')
  } catch (err: any) {
    if (err?.code !== 'ENOENT') {
      console.error(`✗ 读取配置文件失败 (${targetPath})：${err?.message || err}`)
      return 1
    }
  }

  let nextContent: string
  if (client === 'codex') {
    const tomlKey = serverName.replace(/[^a-zA-Z0-9_]/g, '_')
    nextContent = mergeCodexTomlConfig(existing, tomlKey, baseUrl, apiKey)
  } else {
    nextContent = mergeJsonMcpConfig(existing, serverName, buildStdioServerEntry(baseUrl, apiKey))
  }

  if (opts.dryRun) {
    console.log(`[dry-run] 目标文件: ${targetPath}\n---\n${nextContent}`)
    return 0
  }

  await mkdir(dirname(targetPath), { recursive: true })
  await writeFile(targetPath, nextContent, 'utf8')

  console.log(`✓ 配置已安全写入：${targetPath}`)
  console.log(`  （原有其他 MCP 配置已保留，仅新增/更新 "${serverName}" 项）`)
  console.log('')
  console.log('下一步：')
  console.log(`  1. 完全退出并重启 ${formatClientDisplayName(client)}。`)
  console.log('  2. 在对话框中直接发送：“帮我查一下 Nebula 账号还剩多少积分，并列出可用的生图模型”。')
  return 0
}

function formatClientDisplayName(client: SetupClientTarget): string {
  switch (client) {
    case 'claude-desktop':
      return 'Claude Desktop'
    case 'claude-code':
      return 'Claude Code'
    case 'antigravity':
      return 'Antigravity'
    case 'codex':
      return 'OpenAI Codex'
    case 'cursor':
      return 'Cursor'
    case 'windsurf':
      return 'Windsurf'
  }
}
