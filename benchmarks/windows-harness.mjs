import vm from 'node:vm'
import { pathToFileURL } from 'node:url'
export async function makeHarness({ srcDir, cua }) {
  const plugin = await import(pathToFileURL(srcDir + '/src/plugin.js').href)
  const entries = new Map(), programs = [], callLog = []
  entries.set('cua_run_code', { name: 'cua_run_code' })
  const ctx = {
    on() {}, effect() {}, inject(_, fn) { fn({ skills: { register() {} } }) }, get() {},
    tools: {
      register(tool) { entries.set(tool.name, tool) },
      get(key) { return entries.get(key) },
      async execute({ agent, toolStep, calls: [call], signal }) {
        const args = JSON.parse(call.arguments)
        const logs = [], content = [], inspect = x => typeof x === 'string' ? logs.push(x + '\n') : content.push(x)
        programs.push(args.code.length)
        await vm.runInNewContext('(async()=>{' + args.code + '})()', { tools: { cua: async req => { callLog.push(req.method); return await cua(req) } }, inspect }, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER })
        return { results: [{ result: { value: { logs }, content, isError: false } }], additionalContexts: [] }
      },
    },
  }
  const toolStep = { declares: tool => entries.get(tool.name) === tool }
  const agent = { session: { id: 'bench' }, model: { current: () => undefined } }
  const exec = { agent, toolStep, signal: new AbortController().signal }
  plugin.apply(ctx, {})
  return {
    programs, callLog,
    async call(args) { const t = performance.now(); const r = await entries.get('cua_flow').execute(args, exec); return { r, wall: performance.now() - t } },
  }
}
