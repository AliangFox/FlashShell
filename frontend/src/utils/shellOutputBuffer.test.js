import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getShellOutputBufferStats,
  pushShellOutput,
  registerShellWriter,
  removeShellOutput,
  setShellOutputSessionActive,
} from './shellOutputBuffer.js'

test('setShellOutputSessionActive does not create phantom empty buffers for unknown sessions', () => {
  const id = 'phantom-session-test'
  removeShellOutput(id)
  setShellOutputSessionActive(id, false)
  setShellOutputSessionActive(id, true)
  setShellOutputSessionActive(id, false)
  assert.deepEqual(getShellOutputBufferStats(id), {
    exists: false,
    bytes: 0,
    items: 0,
    replayedCount: 0,
  })
})

test('pushShellOutput compacts many small chunks while preserving byte content and replay boundary', async () => {
  const id = 'compact-session-test'
  removeShellOutput(id)
  setShellOutputSessionActive(id, true)

  // 写入 300 个零散小块（超过 256 压缩阈值），模拟高频日志输出
  const encoder = new TextEncoder()
  for (let i = 0; i < 300; i++) {
    pushShellOutput(id, 'data', encoder.encode(`line-${i}\n`))
  }

  const stats = getShellOutputBufferStats(id)
  assert.equal(stats.exists, true)
  // 第 257 条触发压缩将前 257 条合并为 1 块，剩余 43 条追加在后，共 44 块（远低于 300）
  assert.equal(stats.items, 44)
  assert.equal(stats.replayedCount, 0)

  // 验证回放内容完整无丢失
  const chunks = []
  let resolveDone
  const done = new Promise((r) => { resolveDone = r })
  const unregister = registerShellWriter(
    id,
    {
      writeData: (u8) => chunks.push(new TextDecoder().decode(u8)),
      writeLine: (s) => chunks.push(s),
      clear: () => {},
    },
    {
      replay: true,
      aroundReplay: (phase) => {
        if (phase === 'end') resolveDone()
      },
    },
  )
  await done
  unregister()

  const text = chunks.join('')
  assert.ok(text.startsWith('line-0\n'))
  assert.ok(text.endsWith('line-299\n'))
  assert.equal(text.split('\n').length - 1, 300)

  removeShellOutput(id)
})
