/**
 * Shell 切 tab 时监控 / SFTP 画面保留策略。
 * 组件只负责存取；是否清零、是否拆树由这里决定，便于回归。
 */

export function hasUsefulMonitorSnapshot(snap) {
  if (!snap) return false
  const memTotal = String(snap.memTotal || '').trim()
  if (memTotal && memTotal !== '0') return true
  if ((Number(snap.cpuPercent) || 0) > 0) return true
  if ((Number(snap.memPercent) || 0) > 0) return true
  const up = String(snap.uptimeText || '').trim()
  if (up && up !== '0') return true
  return (snap.topMem || []).length > 0
}

/**
 * 过期轮询必须丢弃，且不得把当前画面清零。
 */
export function shouldDiscardMonitorResult({ idle, activeMachine, machineAtStart }) {
  return !!(idle || activeMachine !== machineAtStart)
}

/**
 * 空快照 / 辅助通道缺失时，只保住「当前这台机器」的上次有效画面。
 * 上一台机器残留的数字不能继续显示在新 tab 上。
 */
export function shouldKeepCurrentMonitorSnapshot({
  current,
  activeMachine,
  incoming,
  auxMissing = false,
}) {
  const incomingEmpty = auxMissing || !hasUsefulMonitorSnapshot(incoming)
  if (!incomingEmpty) return false
  return hasUsefulMonitorSnapshot(current)
    && String(current.machineName || '') === String(activeMachine || '')
}

/**
 * 断开或空画面不要覆盖该会话已有的有效缓存。
 */
export function shouldReplaceMonitorCache({ current, hasExisting }) {
  if (hasUsefulMonitorSnapshot(current)) return true
  return !hasExisting
}

export function canRestoreSftpBrowseView(cached) {
  return !!(cached && cached.cwd)
}

/**
 * 切回已逛过的会话且目录未变时，只刷新文件列表，不从 / 重建左侧树。
 */
export function shouldSilentSftpRefresh({ restored, cwd, target, treeHasNodes }) {
  return !!(restored && treeHasNodes && cwd && target && cwd === target)
}

/** 写入 LRU Map 并在超出 maxSize 时淘汰最久未使用的条目 */
export function setLruMapEntry(map, key, value, maxSize = 6) {
  if (!map || !key) return
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  const limit = Math.max(1, Number(maxSize) || 1)
  while (map.size > limit) {
    const oldestKey = map.keys().next().value
    map.delete(oldestKey)
  }
}

/** 命中 LRU Map 时刷新该 key 的活跃顺序 */
export function touchLruMapEntry(map, key) {
  if (!map || !key || !map.has(key)) return undefined
  const value = map.get(key)
  map.delete(key)
  map.set(key, value)
  return value
}

/** 按当前存活会话集合清理已关闭会话的缓存 */
export function pruneMapByAliveKeys(map, aliveKeys) {
  if (!map || !map.size) return 0
  const alive = aliveKeys instanceof Set ? aliveKeys : new Set(aliveKeys || [])
  let removed = 0
  for (const key of [...map.keys()]) {
    if (!alive.has(key)) {
      map.delete(key)
      removed += 1
    }
  }
  return removed
}

const ACTIVE_TRANSFER_STATUSES = new Set(['running', 'pending', 'queued', 'paused'])

/**
 * 裁剪前端传输记录列表：保留全部进行中/等待/暂停任务，
 * 终态（done/error/canceled 等）最多保留最近 maxFinished 条，防止大批量传输后长期占用内存与 DOM。
 */
export function trimTransferRecords(records, maxFinished = 100) {
  if (!Array.isArray(records) || records.length === 0) return []
  const limit = Math.max(0, Number(maxFinished) || 0)
  let finishedCount = 0
  const out = []
  for (const rec of records) {
    if (!rec) continue
    if (ACTIVE_TRANSFER_STATUSES.has(rec.status)) {
      out.push(rec)
      continue
    }
    if (finishedCount < limit) {
      out.push(rec)
      finishedCount += 1
    }
  }
  return out
}
