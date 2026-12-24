#!/usr/bin/env node
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { NebulaClient } from './client.js'
import { parseCliArgs, printHelp, runDoctorCommand, runSetupCommand } from './setup.js'

const DEFAULT_BASE_URL = 'https://image.yunserver.cv'
const PACKAGE_VERSION = '1.1.0'

let cliOpts
try {
  cliOpts = parseCliArgs(process.argv.slice(2))
} catch (err) {
  console.error(`参数错误：${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}

if (cliOpts.command === 'help') {
  printHelp(PACKAGE_VERSION)
  process.exit(0)
}
if (cliOpts.command === 'version') {
  console.log(PACKAGE_VERSION)
  process.exit(0)
}
if (cliOpts.command === 'setup') {
  const code = await runSetupCommand(cliOpts, DEFAULT_BASE_URL)
  process.exit(code)
}
if (cliOpts.command === 'doctor') {
  const code = await runDoctorCommand(cliOpts, DEFAULT_BASE_URL)
  process.exit(code)
}

const baseUrl = (cliOpts.baseUrl || process.env.NEBULA_API_BASE || DEFAULT_BASE_URL).trim()
const apiKey = (cliOpts.apiKey || process.env.NEBULA_API_KEY || '').trim()

const client = new NebulaClient({ baseUrl, apiKey })

const server = new McpServer({
  name: 'nebula-ai-studio',
  version: PACKAGE_VERSION,
})

function okJson(data: unknown, markdownPrefix?: string) {
  const json = JSON.stringify(data, null, 2)
  const text = markdownPrefix ? `${markdownPrefix}\n\n\`\`\`json\n${json}\n\`\`\`` : json
  return {
    content: [{ type: 'text' as const, text }],
  }
}

function errJson(err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  }
}

function formatTaskMarkdown(task: any): string {
  if (!task) return ''
  const lines = [
    `任务 \`${task.task_no}\`（模型: ${task.model_code}）状态: **${task.status}**（进度 ${task.progress ?? 0}%，消耗 ${task.cost_points ?? 0} 积分）`,
  ]
  if (task.status === 'failed' && task.error_message) {
    lines.push(`失败原因: ${task.error_message}`)
  }
  if (Array.isArray(task.outputs)) {
    task.outputs.forEach((out: any, idx: number) => {
      if (out.media_type === 'video') {
        lines.push(`- 视频产物 ${idx + 1}: ${out.public_url}`)
      } else {
        lines.push(`- 图像产物 ${idx + 1}: ![output_${idx + 1}](${out.public_url})`)
      }
    })
  }
  return lines.join('\n')
}

// 1. list_models
server.tool(
  'list_models',
  '列出 Nebula AI Studio 已启用的生图/生视频模型及能力约束与积分定价。',
  {
    media_type: z.enum(['image', 'video']).optional().describe('按媒体类型过滤：image 或 video'),
    series: z.string().optional().describe('按模型系列关键字筛选'),
    mode: z.string().optional().describe('按创作模式筛选，如 t2i, i2i, inpaint, layer_split, cutout, svg, t2v, flf2v, multi_ref'),
  },
  async (args) => {
    try {
      const data = await client.request('GET', '/api/open/v1/models', { query: args })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 2. get_model_detail
server.tool(
  'get_model_detail',
  '查询单个模型的完整能力约束（支持画幅、分辨率、参考图数量上限、自定义尺寸、视频时长）与积分定价规则。',
  {
    model_code: z.string().min(1).describe('模型代码'),
  },
  async ({ model_code }) => {
    try {
      const data = await client.request('GET', `/api/open/v1/models/${encodeURIComponent(model_code)}`)
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 3. estimate_cost
server.tool(
  'estimate_cost',
  '在不扣费的前提下，预检生图/生视频参数合法性并精确试算所需积分、余额是否充足及剩余并发槽位。',
  {
    model_code: z.string().min(1).describe('模型代码'),
    count: z.number().int().min(1).max(8).optional().default(1).describe('批量生图张数'),
    params: z.record(z.any()).optional().default({}).describe('生成参数对象（resolution, seconds, task_mode, images 等）'),
  },
  async (args) => {
    try {
      const data = await client.request('POST', '/api/open/v1/tasks/estimate', { body: args })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 4. get_account_status
server.tool(
  'get_account_status',
  '查询当前账号的可用积分、冻结积分、有效并发槽位、活跃任务数与媒体保留天数。',
  {},
  async () => {
    try {
      const data = await client.request('GET', '/api/open/v1/account')
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 5. optimize_prompt
server.tool(
  'optimize_prompt',
  '调用平台配置的商业视觉总监/电影导演模型优化提示词（支持附带参考图 URL 进行多模态分析）。',
  {
    studio_type: z.enum(['image', 'video']).optional().default('image'),
    prompt: z.string().min(1).describe('用户原始想法或草稿提示词'),
    model_code: z.string().optional(),
    task_mode: z.string().optional(),
    aspect_ratio: z.string().optional(),
    resolution: z.string().optional(),
    seconds: z.number().int().optional(),
    images: z.array(z.string()).optional().describe('参考图公网 URL（最多 4 张）'),
  },
  async (args) => {
    try {
      const data = await client.request<any>('POST', '/api/open/v1/prompt/optimize', { body: args })
      return okJson(data, data?.optimized_prompt)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 6. import_reference_asset
server.tool(
  'import_reference_asset',
  '通过远程 HTTP(S) URL 或 Base64 Data URI 导入参考图片/蒙版/视频/音频/PDF，返回可复用的 public_url。',
  {
    source: z.string().min(1).describe('远程 URL 或 data:...;base64,...'),
    asset_type: z.enum(['image', 'mask', 'video', 'audio', 'pdf']).optional().default('image'),
    filename: z.string().optional(),
    duration_sec: z.number().optional(),
  },
  async (args) => {
    try {
      const data = await client.request('POST', '/api/open/v1/assets/import', { body: args })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 7. upload_local_file (Local Stdio Exclusive)
server.tool(
  'upload_local_file',
  '【本地独占增强】直接读取用户本机磁盘中的图片、蒙版、视频、音频或 PDF 文件上传至 Nebula 并返回 public_url，可直接传入 generate_image / generate_video 作为参考素材。',
  {
    file_path: z.string().min(1).describe('本地文件绝对或相对路径，例如 C:\\Users\\me\\photo.png'),
    asset_type: z.enum(['image', 'mask', 'video', 'audio', 'pdf']).optional().default('image'),
    duration_sec: z.number().optional().describe('参考视频或音频时长（秒）'),
  },
  async ({ file_path, asset_type, duration_sec }) => {
    try {
      const data = await client.uploadLocalFile(file_path, asset_type, duration_sec)
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 8. list_reference_assets
server.tool(
  'list_reference_assets',
  '列出当前账号已上传且未过期的参考素材。',
  {
    asset_type: z.string().optional().default('image'),
    page: z.number().int().min(1).optional().default(1),
    page_size: z.number().int().min(1).max(50).optional().default(20),
  },
  async (args) => {
    try {
      const data = await client.request('GET', '/api/open/v1/assets', { query: args })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 9. generate_image
server.tool(
  'generate_image',
  '提交生图/图生图/局部重绘/抠图/四图层拆解/SVG/GIF 任务。默认 wait=true 阻塞等待完成并返回图片直链。',
  {
    model_code: z.string().optional().describe('模型代码，留空自动选用首个可用生图模型'),
    prompt: z.string().min(1).describe('详细生图提示词'),
    count: z.number().int().min(1).max(8).optional().default(1),
    task_mode: z.string().optional().default('t2i').describe('t2i | i2i | inpaint | layer_split | cutout | svg'),
    aspect_ratio: z.string().optional().describe('如 1:1, 16:9, 9:16, 3:4, 4:3'),
    resolution: z.string().optional().describe('如 1K, 2K, 4K, 8K'),
    custom_size: z.string().optional().describe('自定义尺寸，如 1920x1080'),
    output_format: z.string().optional().describe('png | jpeg | webp | svg | gif'),
    images: z.array(z.string()).optional().describe('参考图 public_url 列表'),
    mask_url: z.string().optional().describe('黑白蒙版 URL'),
    pdfs: z.array(z.string()).optional(),
    extra: z.record(z.any()).optional(),
    wait: z.boolean().optional().default(true),
    wait_timeout_sec: z.number().int().min(10).max(300).optional().default(120),
    idempotency_key: z.string().optional(),
  },
  async (args) => {
    try {
      let modelCode = args.model_code?.trim()
      if (!modelCode) {
        const list = await client.request<{ models: any[] }>('GET', '/api/open/v1/models', { query: { media_type: 'image' } })
        modelCode = list.models?.[0]?.model_code
      }
      if (!modelCode) {
        throw new Error('站点暂无可用生图模型')
      }
      const data = await client.request<any>('POST', '/api/open/v1/tasks', {
        body: {
          model_code: modelCode,
          prompt: args.prompt,
          count: args.count,
          wait: args.wait,
          wait_timeout_sec: args.wait_timeout_sec,
          idempotency_key: args.idempotency_key,
          params: {
            task_mode: args.task_mode,
            aspect_ratio: args.aspect_ratio,
            resolution: args.resolution,
            custom_size: args.custom_size,
            output_format: args.output_format,
            images: args.images,
            mask_url: args.mask_url,
            pdfs: args.pdfs,
            extra: args.extra,
          },
        },
        timeoutMs: (args.wait_timeout_sec + 30) * 1000,
      })
      const md = Array.isArray(data.tasks) ? data.tasks.map(formatTaskMarkdown).join('\n') : formatTaskMarkdown(data.task)
      return okJson(data, md)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 10. generate_video
server.tool(
  'generate_video',
  '提交文生视频/图生视频/首尾帧过渡/多模态参考视频任务。默认 wait=false 立即返回 task_no，之后调用 get_task_status 跟踪进度。',
  {
    model_code: z.string().optional().describe('视频模型代码，留空自动选用首个可用视频模型'),
    prompt: z.string().min(1).describe('导演级视频运镜或时间轴分镜提示词'),
    task_mode: z.string().optional().default('t2v').describe('t2v | i2v | flf2v | multi_ref'),
    aspect_ratio: z.string().optional(),
    resolution: z.string().optional(),
    seconds: z.number().int().optional(),
    first_last_frame: z.boolean().optional(),
    images: z.array(z.string()).optional(),
    videos: z.array(z.string()).optional(),
    audios: z.array(z.string()).optional(),
    extra: z.record(z.any()).optional(),
    wait: z.boolean().optional().default(false),
    wait_timeout_sec: z.number().int().min(10).max(300).optional().default(180),
    idempotency_key: z.string().optional(),
  },
  async (args) => {
    try {
      let modelCode = args.model_code?.trim()
      if (!modelCode) {
        const list = await client.request<{ models: any[] }>('GET', '/api/open/v1/models', { query: { media_type: 'video' } })
        modelCode = list.models?.[0]?.model_code
      }
      if (!modelCode) {
        throw new Error('站点暂无可用视频模型')
      }
      const data = await client.request<any>('POST', '/api/open/v1/tasks', {
        body: {
          model_code: modelCode,
          prompt: args.prompt,
          count: 1,
          wait: args.wait,
          wait_timeout_sec: args.wait_timeout_sec,
          idempotency_key: args.idempotency_key,
          params: {
            task_mode: args.task_mode,
            aspect_ratio: args.aspect_ratio,
            resolution: args.resolution,
            seconds: args.seconds,
            first_last_frame: args.first_last_frame,
            images: args.images,
            videos: args.videos,
            audios: args.audios,
            extra: args.extra,
          },
        },
        timeoutMs: (args.wait_timeout_sec + 30) * 1000,
      })
      return okJson(data, formatTaskMarkdown(data.task))
    } catch (err) {
      return errJson(err)
    }
  }
)

// 11. get_task_status
server.tool(
  'get_task_status',
  '查询指定 task_no 的实时进度、产物直链与失败原因；支持 wait=true 阻塞等待终态。',
  {
    task_no: z.string().min(1),
    wait: z.boolean().optional().default(false),
    wait_timeout_sec: z.number().int().min(10).max(300).optional().default(120),
  },
  async ({ task_no, wait, wait_timeout_sec }) => {
    try {
      const path = wait
        ? `/api/open/v1/tasks/${encodeURIComponent(task_no)}/wait`
        : `/api/open/v1/tasks/${encodeURIComponent(task_no)}`
      const data = await client.request<any>('GET', path, {
        query: wait ? { timeout_sec: wait_timeout_sec } : undefined,
        timeoutMs: (wait_timeout_sec + 30) * 1000,
      })
      return okJson(data, formatTaskMarkdown(data.task))
    } catch (err) {
      return errJson(err)
    }
  }
)

// 12. download_task_outputs (Local Stdio Exclusive)
server.tool(
  'download_task_outputs',
  '【本地独占增强】将已完成任务的全部产物（高清图片、四图层 PNG、SVG 或 MP4 视频）直接下载保存到本机指定目录。',
  {
    task_no: z.string().min(1).describe('任务编号'),
    output_dir: z.string().min(1).describe('本地保存目录，例如 ./outputs'),
  },
  async ({ task_no, output_dir }) => {
    try {
      const data = await client.downloadTaskOutputs(task_no, output_dir)
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 13. list_my_tasks
server.tool(
  'list_my_tasks',
  '分页查看当前用户的创作任务历史与产物链接。',
  {
    media_type: z.enum(['image', 'video']).optional(),
    status: z.enum(['queued', 'processing', 'completed', 'failed']).optional(),
    page: z.number().int().min(1).optional().default(1),
    page_size: z.number().int().min(1).max(50).optional().default(12),
  },
  async (args) => {
    try {
      const data = await client.request('GET', '/api/open/v1/tasks', { query: args })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// 14. browse_gallery
server.tool(
  'browse_gallery',
  '搜索浏览灵感广场精选公开作品，获取风格、模型参数与提示词灵感。',
  {
    query: z.string().optional(),
    media_type: z.enum(['image', 'video']).optional(),
    model_code: z.string().optional(),
    page: z.number().int().min(1).optional().default(1),
    page_size: z.number().int().min(1).max(30).optional().default(12),
  },
  async (args) => {
    try {
      const data = await client.request('GET', '/api/open/v1/gallery', {
        query: {
          q: args.query,
          media_type: args.media_type,
          model_code: args.model_code,
          page: args.page,
          page_size: args.page_size,
        },
      })
      return okJson(data)
    } catch (err) {
      return errJson(err)
    }
  }
)

// MCP Resources
server.resource('nebula-models', 'nebula://models', { mimeType: 'application/json' }, async (uri) => {
  const data = await client.request('GET', '/api/open/v1/models')
  return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] }
})

server.resource(
  'nebula-model-detail',
  new ResourceTemplate('nebula://models/{model_code}', { list: undefined }),
  { mimeType: 'application/json' },
  async (uri, { model_code }) => {
    const code = Array.isArray(model_code) ? model_code[0] : String(model_code)
    const data = await client.request('GET', `/api/open/v1/models/${encodeURIComponent(code)}`)
    return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] }
  }
)

server.resource('nebula-account', 'nebula://account', { mimeType: 'application/json' }, async (uri) => {
  const data = await client.request('GET', '/api/open/v1/account')
  return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] }
})

server.resource('nebula-recent-tasks', 'nebula://tasks/recent', { mimeType: 'application/json' }, async (uri) => {
  const data = await client.request('GET', '/api/open/v1/tasks', { query: { page: 1, page_size: 10 } })
  return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] }
})

// MCP Prompts
server.prompt(
  'creative_image_workflow',
  '端到端商业视觉生图流程：选模型 → 优化提示词 → 试算积分 → 生成出图',
  { idea: z.string().describe('用户的创意想法') },
  ({ idea }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `请使用 Nebula AI Studio 完成以下图像创作需求：「${idea}」。\n1) 调用 list_models(media_type='image') 选择最匹配的模型；\n2) 调用 optimize_prompt 将想法升级为商业级提示词；\n3) 调用 estimate_cost 预检参数与积分；\n4) 调用 generate_image(wait=true) 出图并展示成品链接（如需落盘可再调用 download_task_outputs）。`,
        },
      },
    ],
  })
)

server.prompt(
  'cinematic_video_storyboard',
  '电影级 AI 视频分镜规划与生成工作流',
  {
    idea: z.string().describe('视频创意主题'),
    seconds: z.string().optional().describe('视频时长（秒），默认 8'),
  },
  ({ idea, seconds }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `请为创意「${idea}」制作一段 ${seconds || '8'} 秒电影级视频：\n1) 调用 list_models(media_type='video') 选定支持该时长的视频模型；\n2) 调用 optimize_prompt(studio_type='video', seconds=${seconds || '8'}) 生成专业运镜或时间轴分镜提示词；\n3) 调用 estimate_cost 试算积分；\n4) 调用 generate_video(wait=false) 提交，随后用 get_task_status 追踪至完成。`,
        },
      },
    ],
  })
)

server.prompt(
  'product_poster_design',
  '商业产品海报与精准文字排版创作工作流',
  {
    idea: z.string().describe('产品与画面风格描述'),
    headline: z.string().optional().describe('海报主标题文案'),
  },
  ({ idea, headline }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `请设计一张可直接商用的产品宣传海报：主题「${idea}」，核心文案「${headline || ''}」。\n1) 调用 list_models(media_type='image') 选择擅长中文/中英文精准排版或图层拆解的图像模型；\n2) 若用户提供了本机产品图，先调用 upload_local_file 上传获取 public_url；\n3) 调用 optimize_prompt 强化版式层次、光影与材质；\n4) 调用 generate_image(aspect_ratio='3:4', resolution='2K', wait=true) 出图（如需保存可调用 download_task_outputs）。`,
        },
      },
    ],
  })
)

const transport = new StdioServerTransport()
await server.connect(transport)
