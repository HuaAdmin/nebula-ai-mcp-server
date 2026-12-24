import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildStdioServerEntry,
  mergeCodexTomlConfig,
  mergeJsonMcpConfig,
  parseCliArgs,
  resolveClientConfigPath,
  runSetupCommand,
} from '../dist/setup.js'

test('parseCliArgs parses setup command and flags', () => {
  const opts = parseCliArgs([
    'setup',
    '--client',
    'claude-desktop',
    '--api-key=nb_sk_live_test123',
    '--base-url',
    'https://example.com/',
    '--no-verify',
  ])
  assert.equal(opts.command, 'setup')
  assert.equal(opts.client, 'claude-desktop')
  assert.equal(opts.apiKey, 'nb_sk_live_test123')
  assert.equal(opts.baseUrl, 'https://example.com')
  assert.equal(opts.noVerify, true)
})

test('parseCliArgs parses serve mode with CLI api-key', () => {
  const opts = parseCliArgs(['--api-key', 'nb_sk_live_abc', '-u', 'https://studio.test'])
  assert.equal(opts.command, 'serve')
  assert.equal(opts.apiKey, 'nb_sk_live_abc')
  assert.equal(opts.baseUrl, 'https://studio.test')
})

test('mergeJsonMcpConfig preserves existing servers and keys', () => {
  const existing = JSON.stringify(
    {
      theme: 'dark',
      mcpServers: {
        other: { command: 'node', args: ['other.js'] },
      },
    },
    null,
    2
  )
  const merged = JSON.parse(
    mergeJsonMcpConfig(existing, 'nebula-ai-studio', buildStdioServerEntry('https://image.yunserver.cv', 'nb_sk_live_key'))
  )
  assert.equal(merged.theme, 'dark')
  assert.deepEqual(merged.mcpServers.other, { command: 'node', args: ['other.js'] })
  assert.equal(merged.mcpServers['nebula-ai-studio'].env.NEBULA_API_KEY, 'nb_sk_live_key')
  assert.equal(merged.mcpServers['nebula-ai-studio'].env.NEBULA_API_BASE, 'https://image.yunserver.cv')
})

test('mergeCodexTomlConfig replaces existing nebula section without dropping other sections', () => {
  const existing = `[model]
provider = "openai"

[mcp_servers.other]
url = "https://other.example/mcp"

[mcp_servers.nebula_ai_studio]
command = "npx"
args = ["-y", "nebula-ai-mcp-server"]

[mcp_servers.nebula_ai_studio.env]
NEBULA_API_KEY = "old_key"
`
  const merged = mergeCodexTomlConfig(existing, 'nebula_ai_studio', 'https://image.yunserver.cv', 'nb_sk_live_new')
  assert.match(merged, /provider = "openai"/)
  assert.match(merged, /\[mcp_servers\.other\]/)
  assert.match(merged, /NEBULA_API_KEY = "nb_sk_live_new"/)
  assert.doesNotMatch(merged, /old_key/)
})

test('resolveClientConfigPath handles win32 and darwin paths', () => {
  const winPath = resolveClientConfigPath('claude-desktop', 'win32', { APPDATA: 'C:\\Users\\Demo\\AppData\\Roaming' }, 'C:\\Users\\Demo')
  assert.match(winPath, /Claude[\\/]claude_desktop_config\.json$/)

  const macPath = resolveClientConfigPath('claude-desktop', 'darwin', {}, '/Users/demo')
  assert.equal(macPath, join('/Users/demo', 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'))
})

test('runSetupCommand writes JSON config to custom path with --no-verify', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nebula-mcp-test-'))
  try {
    const cfgPath = join(dir, 'mcp_config.json')
    const code = await runSetupCommand(
      {
        command: 'setup',
        client: 'cursor',
        apiKey: 'nb_sk_live_unit_test_key',
        baseUrl: 'https://image.yunserver.cv',
        configPath: cfgPath,
        noVerify: true,
      },
      'https://image.yunserver.cv'
    )
    assert.equal(code, 0)
    const written = JSON.parse(await readFile(cfgPath, 'utf8'))
    assert.equal(written.mcpServers['nebula-ai-studio'].env.NEBULA_API_KEY, 'nb_sk_live_unit_test_key')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
