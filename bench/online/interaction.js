import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
export const tools = { builtin: 'cua_run_code', flow: 'cua_flow', elements: 'desk_elements' }
export const tasks = ['form', 'lookup', 'review']

export function groupOrder(pair, taskIndex) {
  const names = Object.keys(tools)
  const n = (pair + taskIndex) % names.length
  return [...names.slice(n), ...names.slice(0, n)]
}

export function interactionPrompt(spec, app, group) {
  return '在 Desk Tasks 测试窗口完成任务。应用选择器 ' + app + '。' + spec.goal +
    '只用 ' + tools[group] + ' 在后台操作这一个窗口。只通过可访问控件操作，不用截图、系统输入、其他应用、文件、网络或外部命令。' +
    '不要重复提交。确认界面出现「' + spec.until + '」后只回答 DONE，遇阻回答 BLOCKED。'
}

// The local operator selects the executable. The model can only name a fixture
// element and submit a short alphanumeric value, never an app, shell or option.
export function elementLines(lines) {
  if (!Array.isArray(lines) || lines.length > 6 || !lines.every(line =>
    typeof line === 'string' && /^(?:press #[1-9]\d{0,2}|type #[1-9]\d{0,2} "[A-Za-z0-9 -]{1,64}")$/.test(line))) {
    throw new Error('Use press #N or type #N "value" on visible fixture elements only')
  }
  return lines
}

export function registerElements(ctx, work, getTrial) {
  const cli = process.env.FLOW_ELEMENT_CLI
  const id = process.env.FLOW_FIXTURE_ID
  if (!cli || !isAbsolute(cli) || !/^local\.dsh\.flow\.desk\.[a-f0-9]{32}$/.test(id)) {
    throw new Error('Set FLOW_ELEMENT_CLI to an absolute path to the trusted native client')
  }
  ctx.tools.register({
    name: tools.elements,
    description: 'Read the current Desk Tasks controls with lines=[]. Run ordered background commands with lines such as press #3 or type #1 "Name". Use visible element numbers. Read again after a screen change.',
    parameters: { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' }, maxItems: 6 } },
      required: ['lines'], additionalProperties: false },
    output: { schema: {}, render: (_, result) => [{ type: 'text', text: result.output }] },
    async execute({ lines }, { agent, signal }) {
      const t = getTrial()
      if (t?.agent !== agent || t.row.group !== 'elements') throw new Error('No active element trial')
      const { stdout } = await exec(cli, ['elements', '--app', id, '--mode', 'background', ...elementLines(lines)], {
        cwd: work, env: { HOME: work, PATH: '/usr/bin:/bin' }, timeout: 8000, signal, maxBuffer: 32000,
      })
      return { output: stdout }
    },
  })
}
