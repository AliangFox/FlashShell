const DEDUP_WINDOW_MS = 5000
const MAX_REPORTS_PER_SESSION = 30
const MAX_STACK_FRAMES = 24
const OMITTED_STACK_MARKER = '[framework stack omitted]'

// 只去掉明确的框架内部帧，保留 src / assets / wails 入口等业务定位信息。
// 不用“包含 node_modules 就删”的粗粒度规则，避免误删打进依赖里的应用帧。
const FRAMEWORK_STACK_PATTERNS = [
  /node_modules\/\.vite\/deps\//i,
  /\/@vite\/client(?::\d|\/|$)/i,
  /\/wails\/runtime\.js(?::\d|$)/i,
]

const IGNORED_PATTERNS = [
  /ResizeObserver loop completed with undelivered notifications/i,
  /ResizeObserver loop limit exceeded/i,
]

const MONACO_STACK_RE = /(?:editor\.main|monaco-editor)/i
const WAILS_UNREGISTERED_CALLBACK_RE = /^Callback '[^']+' not registered!!!$/i
const WAILS_DEV_HOST_RE = /wails\.localhost/i

export function shouldIgnoreErrorMessage(message) {
  const text = String(message || '')
  if (!text) return false
  return IGNORED_PATTERNS.some((re) => re.test(text))
}

export function shouldIgnoreError({ source = '', err = null, message = '', stack = '', extra = '' } = {}) {
  const msg = String(message || '')
  if (shouldIgnoreErrorMessage(msg)) return true

  // Monaco Editor 在 dispose/切换模型时会取消内部异步任务并抛出 CancellationError("Canceled")，
  // 属于已知的良性取消，不应记为崩溃。
  if (source === 'unhandledrejection' && msg === 'Canceled') {
    if (err?.name === 'Canceled' || MONACO_STACK_RE.test(String(stack || ''))) {
      return true
    }
  }

  // Wails dev 模式 HMR/页面刷新后，旧的 Go 异步回调返回时前端回调表已清空，仅忽略 dev 环境噪音。
  if (
    source === 'window.error' &&
    WAILS_UNREGISTERED_CALLBACK_RE.test(msg) &&
    WAILS_DEV_HOST_RE.test(`${extra || ''}\n${stack || ''}`)
  ) {
    return true
  }

  return false
}

export function normalizeErrorPayload(err, fallbackMessage = '') {
  if (err instanceof Error) {
    return {
      message: err.message || err.name || fallbackMessage || 'Error',
      stack: typeof err.stack === 'string' ? err.stack : '',
    }
  }
  if (err && typeof err === 'object') {
    const msg =
      typeof err.message === 'string' && err.message
        ? err.message
        : safeStringify(err) || fallbackMessage || 'Unknown object error'
    const stack = typeof err.stack === 'string' ? err.stack : ''
    return { message: msg, stack }
  }
  const text = err != null && String(err) ? String(err) : fallbackMessage
  return { message: text || 'Unknown error', stack: '' }
}

function safeStringify(value) {
  try {
    return JSON.stringify(value)
  } catch (_) {
    return String(value)
  }
}

/** 保留 Error 首行、来源位置和应用栈；框架依赖帧只记一次省略标记，不丢弃完整错误。 */
export function filterErrorStack(stack, maxFrames = MAX_STACK_FRAMES) {
  const lines = String(stack || '').split(/\r?\n/)
  const kept = []
  let omitted = 0
  for (const line of lines) {
    const text = line.trim()
    if (!text) continue
    if (FRAMEWORK_STACK_PATTERNS.some((re) => re.test(text))) {
      omitted += 1
      continue
    }
    kept.push(line.trimEnd())
  }
  if (omitted > 0) kept.push(`${OMITTED_STACK_MARKER} (${omitted} frames)`)
  if (kept.length > maxFrames) {
    kept.splice(maxFrames, kept.length - maxFrames, '[additional stack omitted]')
  }
  return kept.join('\n')
}

export function createCrashReporter({ send, now = () => Date.now() } = {}) {
  const recent = new Map()
  let sentCount = 0

  return function report(source, err, extra = '') {
    if (sentCount >= MAX_REPORTS_PER_SESSION) return false
    const { message, stack: rawStack } = normalizeErrorPayload(err)
    const src = String(source || 'frontend')
    if (shouldIgnoreError({ source: src, err, message, stack: rawStack, extra })) return false

    const key = `${src}|${message}`
    const ts = now()
    const lastTs = recent.get(key)
    if (lastTs !== undefined && ts - lastTs >= 0 && ts - lastTs < DEDUP_WINDOW_MS) {
      return false
    }

    const appStack = filterErrorStack(rawStack)
    const context = String(extra || '').trim()
    const fullStack = [context, appStack].filter(Boolean).join('\n')
    try {
      const fn =
        send ||
        (typeof window !== 'undefined' &&
          window?.go?.app?.App?.ReportFrontendError)
      if (typeof fn !== 'function') return false
      // 只有进入发送路径才占用限额并刷新去重窗口；失败不吞掉后续重试。
      sentCount += 1
      recent.set(key, ts)
      if (recent.size > 100) {
        const oldestKey = recent.keys().next().value
        recent.delete(oldestKey)
      }
      const res = fn(src, message, fullStack)
      if (res && typeof res.catch === 'function') {
        res.catch(() => {})
      }
      return true
    } catch (_) {
      // 同步失败时回滚本次状态，让下一个窗口仍可尝试上报。
      sentCount = Math.max(0, sentCount - 1)
      if (lastTs === undefined) recent.delete(key)
      else recent.set(key, lastTs)
      return false
    }
  }
}

export function installCrashReporter(app) {
  const report = createCrashReporter()

  if (app?.config) {
    const prevHandler = app.config.errorHandler
    app.config.errorHandler = (err, instance, info) => {
      const compName =
        instance?.$options?.name || instance?.$options?.__name || ''
      const source = info ? `vue:${info}` : 'vue'
      const extra = compName ? `component=${compName}` : ''
      report(source, err, extra)
      if (typeof prevHandler === 'function') {
        prevHandler(err, instance, info)
      } else {
        console.error('[FlashShell Vue Error]', info, err)
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('error', (event) => {
      const loc = event?.filename
        ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
        : ''
      report('window.error', event?.error || event?.message || 'Script error', loc)
    })

    window.addEventListener('unhandledrejection', (event) => {
      report('unhandledrejection', event?.reason || 'Unhandled promise rejection')
    })
  }

  return report
}
